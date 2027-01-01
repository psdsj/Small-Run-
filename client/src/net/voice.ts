// 近距离语音。声音经 WebRTC 在玩家之间直接传输，游戏服务器只转交协商消息；
// 距离衰减、变闷、左右声道和对讲机音效都在听的一方计算。
import { roomAt, sightBlocked } from '../../../shared/world/map.ts';
import { log, logWarning } from '../log.ts';
import { keyOf, usualLoudness, volumeOf } from '../world/volumes.ts';

export type MicState = 'on' | 'muted' | 'denied' | 'insecure' | 'pending';
type Signal = { nonce: number; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit | null };
interface Pos { x: number; y: number; z: number; yaw: number }
/** sealed：与听者不在同一个隔音空间，完全听不到 */
type Speaker = Pos & { sealed: boolean };

/** 音效的采样率 */
export const SOUND_RATE = 44100;
const LOSS_WINDOW = 5; // 丢包率取最近几次采样的合计；一秒只有约 50 个包，单次采样跳动太大

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** [原版] 音量随距离的衰减：0m 为 1，30m 为 0，前段下降得快。 */
export function attenuation(d: number) {
  const t = clamp01(d / 30), t2 = t * t, t3 = t2 * t;
  return clamp01(2 * t3 - 3 * t2 + 1 + (t3 - 2 * t2 + t) * -2.9955 + (t3 - t2) * -0.0167);
}
/** [原版] 声音变闷的程度：10m 为 0.5，20m 为 1；说话的人背对听者时再加 0.6。隔着障碍物是另加的。 */
export function muffle(d: number, facingAway: number, blocked: boolean) {
  return clamp01(clamp01(d / 20) + 0.6 * facingAway + (blocked ? 0.45 : 0));
}

/** 声音在听者的左边还是右边，-0.8–0.8 */
function side(ears: Pos, x: number, z: number) {
  const dx = x - ears.x, dz = z - ears.z, d = Math.hypot(dx, dz);
  return d < 0.3 ? 0 : (dx * Math.cos(ears.yaw) - dz * Math.sin(ears.yaw)) / d * 0.8;
}

interface Peer {
  pc: RTCPeerConnection; nonce: number; offerer: boolean;
  sender: RTCRtpSender | null;
  waiting: RTCIceCandidateInit[];
  audio?: { element: HTMLAudioElement; meter: AnalyserNode; lowpass: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; radio: GainNode; radioPan: StereoPannerNode };
  level: number;
  packets: { lost: number; received: number }; // 上次采样时的累计数
}

export interface VoiceScene {
  ears: Pos;
  speakers: Map<number, Speaker>;
  /** 正在发话的对讲机频道：谁在说（-1 = 自己），以及会出声、我又听得到的那些对讲机的位置 */
  channels: { net: string; speaker: number; outlets: { x: number; y: number; z: number; mine: boolean }[] }[];
}

export class Voice {
  mic: MicState = 'pending';
  myLevel = 0;
  private ctx: AudioContext | null = null;
  private track: MediaStreamTrack | null = null;
  private myMeter: AnalyserNode | null = null;
  private master!: GainNode;
  private crackle!: WaveShaperNode;
  private peers = new Map<number, Peer>();
  private ice: RTCIceServer[] = [];
  private buffer = new Float32Array(512);
  private onAir = new Map<string, number>(); // 上一帧正在发话的频道 → 我听到的响度
  private ears: Pos | null = null; // 上一帧听者的位置
  private losses: { lost: number; received: number }[] = [];
  private send: (to: number, data: Signal) => void;

  constructor(send: (to: number, data: Signal) => void) { this.send = send; }

  /** 需在用户点击时调用：创建音频输出并申请麦克风。被拒绝也能听别人说话。 */
  async start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      const limiter = this.ctx.createDynamicsCompressor();
      this.master.connect(limiter).connect(this.ctx.destination);
      this.crackle = this.ctx.createWaveShaper();
      this.crackle.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 5) * 0.6);
    }
    void this.ctx.resume();
    if (this.track?.readyState === 'live') return;
    if (!navigator.mediaDevices?.getUserMedia) { this.mic = 'insecure'; logWarning('当前网址不能用麦克风，需要 https'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.track = stream.getAudioTracks()[0];
      this.myMeter = this.ctx.createAnalyser();
      this.myMeter.fftSize = 512;
      this.ctx.createMediaStreamSource(stream).connect(this.myMeter);
      this.mic = 'on';
      this.track.onended = () => { this.mic = 'denied'; logWarning('麦克风已断开'); };
      for (const p of this.peers.values()) void p.sender?.replaceTrack(this.track);
    } catch (e) { this.mic = 'denied'; logWarning('麦克风不可用', e); }
  }

  toggleMute() {
    if (!this.track || (this.mic !== 'on' && this.mic !== 'muted')) return;
    this.mic = this.mic === 'on' ? 'muted' : 'on';
    this.track.enabled = this.mic === 'on';
  }

  /** 刚进入（或重新连上）房间：由新来的一方向所有人发起连接，避免双方同时发起。 */
  joined(others: number[], ice: unknown[]) {
    this.closeAll();
    this.ice = ice as RTCIceServer[];
    for (const id of others) void this.offer(id);
  }

  keepOnly(ids: Set<number>) { for (const id of this.peers.keys()) if (!ids.has(id)) this.close(id); }

  async receive(from: number, signal: Signal) {
    try {
      let p = this.peers.get(from);
      if (signal.sdp?.type === 'offer') {
        p = this.create(from, signal.nonce, false);
        await p.pc.setRemoteDescription(signal.sdp);
        const tx = p.pc.getTransceivers()[0];
        tx.direction = 'sendrecv';
        p.sender = tx.sender;
        if (this.track) await tx.sender.replaceTrack(this.track);
        await p.pc.setLocalDescription();
        this.send(from, { nonce: p.nonce, sdp: p.pc.localDescription!.toJSON() });
      } else if (!p || p.nonce !== signal.nonce) return; // 旧连接的残留消息
      else if (signal.sdp) await p.pc.setRemoteDescription(signal.sdp);
      else if (signal.ice) {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(signal.ice); else p.waiting.push(signal.ice);
      }
      if (signal.sdp) for (const c of p.waiting.splice(0)) await p.pc.addIceCandidate(c);
    } catch (e) { logWarning('语音协商失败', e); }
  }

  /** 每帧调用：按位置调整每个人的声音。 */
  update(scene: VoiceScene) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, ears = this.ears = scene.ears;
    const set = (param: AudioParam, v: number) => param.setTargetAtTime(v, now, 0.06);
    const panTo = (x: number, z: number) => side(ears, x, z);
    this.myLevel = this.mic === 'on' ? this.meter(this.myMeter, this.myLevel) : 0;

    // 各频道取离我最近、能听到的那台对讲机
    const radios = new Map<number, { gain: number; pan: number }>(), ended = new Map(this.onAir);
    for (const { net, speaker, outlets } of scene.channels) {
      let radio = { gain: 0, pan: 0 };
      for (const r of outlets) {
        const gain = r.mine ? 0.9 : attenuation(Math.hypot(r.x - ears.x, r.y - ears.y, r.z - ears.z)) * 0.8;
        if (gain > radio.gain) radio = { gain, pan: r.mine ? 0 : panTo(r.x, r.z) };
      }
      radios.set(speaker, radio);
      const loud = Math.max(radio.gain, speaker === -1 ? 0.6 : 0);
      if (!this.onAir.has(net)) this.click(1250, loud);
      this.onAir.set(net, loud); ended.delete(net);
    }
    for (const [net, loud] of ended) { this.click(820, loud); this.onAir.delete(net); }

    for (const [id, p] of this.peers) {
      const a = p.audio, s = scene.speakers.get(id);
      if (!a) continue;
      p.level = this.meter(a.meter, p.level);
      const radio = radios.get(id);
      set(a.radio.gain, radio?.gain ?? 0); // 隔音只挡直接说话；对讲机通不通已经算在 channels 里
      if (radio) set(a.radioPan.pan, radio.pan);
      if (!s || s.sealed) { set(a.gain.gain, 0); continue; }
      const dx = ears.x - s.x, dz = ears.z - s.z, d = Math.hypot(dx, ears.y - s.y, dz), flat = Math.hypot(dx, dz) || 1;
      const away = flat < 0.5 ? 0 : Math.acos(Math.max(-1, Math.min(1, (-Math.sin(s.yaw) * dx - Math.cos(s.yaw) * dz) / flat))) / Math.PI;
      const blocked = d < 30 && sightBlocked(ears.x, ears.y, ears.z, s.x, s.y, s.z);
      set(a.gain.gain, attenuation(d) * (blocked ? 0.6 : 1));
      set(a.lowpass.frequency, 18000 * (900 / 18000) ** muffle(d, away, blocked));
      set(a.pan.pan, panTo(s.x, s.z));
    }
  }

  level(id: number) { return this.peers.get(id)?.level ?? 0; }

  /** 每秒调用一次：统计这段时间收到和丢失的语音包 */
  async sampleLoss() {
    const sum = { lost: 0, received: 0 };
    await Promise.all([...this.peers.values()].map(async (p) => {
      for (const s of (await p.pc.getStats()).values()) {
        if (s.type !== 'inbound-rtp') continue;
        const { packetsLost: lost = 0, packetsReceived: received = 0 } = s as RTCInboundRtpStreamStats;
        sum.lost += lost - p.packets.lost; sum.received += received - p.packets.received;
        p.packets = { lost, received };
      }
    }));
    this.losses.push(sum);
    if (this.losses.length > LOSS_WINDOW) this.losses.shift();
  }

  /** 最近几秒的丢包率，0–1；没有收到别人的语音数据时为 null。只有语音走 UDP 会丢包，游戏数据走 WebSocket，丢了会重传，表现为延迟升高。 */
  get loss() {
    let lost = 0, received = 0;
    for (const s of this.losses) { lost += s.lost; received += s.received; }
    lost = Math.max(0, lost); // 迟到的包会让累计丢失数回落
    return lost + received > 0 ? lost / (lost + received) : null;
  }

  /** 供调试面板和测试读取 */
  stats(id: number) {
    const p = this.peers.get(id);
    return p && { state: p.pc.connectionState, level: p.level, gain: p.audio?.gain.gain.value ?? 0, radio: p.audio?.radio.gain.value ?? 0, cutoff: p.audio?.lowpass.frequency.value ?? 0, pan: p.audio?.pan.pan.value ?? 0 };
  }

  stop() {
    this.closeAll();
    this.track?.stop(); this.track = null; this.myMeter = null; this.mic = 'pending'; this.onAir.clear(); this.ears = null;
  }

  private async offer(id: number) {
    const p = this.create(id, Math.floor(Math.random() * 1e9), true);
    try {
      p.sender = p.pc.addTransceiver(this.track ?? 'audio', { direction: 'sendrecv' }).sender;
      await p.pc.setLocalDescription();
      this.send(id, { nonce: p.nonce, sdp: p.pc.localDescription!.toJSON() });
    } catch (e) { logWarning('语音协商失败', e); }
  }

  private create(id: number, nonce: number, offerer: boolean) {
    this.close(id);
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const p: Peer = { pc, nonce, offerer, sender: null, waiting: [], level: 0, packets: { lost: 0, received: 0 } };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate) this.send(id, { nonce, ice: e.candidate.toJSON() }); };
    pc.ontrack = (e) => this.play(p, new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') log(`与玩家 ${id} 的语音已接通`);
      if (pc.connectionState === 'failed') logWarning(`与玩家 ${id} 的语音连接失败`);
      if (pc.connectionState === 'failed' && offerer && this.peers.get(id) === p) setTimeout(() => { if (this.peers.get(id) === p) void this.offer(id); }, 2000);
    };
    return p;
  }

  private play(p: Peer, stream: MediaStream) {
    const ctx = this.ctx;
    if (!ctx || p.audio) return;
    // Chrome 只有在流同时接到媒体元素时，才会把远端声音送进 WebAudio
    const element = new Audio();
    element.srcObject = stream; element.muted = true;
    void element.play().catch(() => {});
    const source = ctx.createMediaStreamSource(stream), meter = ctx.createAnalyser();
    meter.fftSize = 512;
    const filter = (type: BiquadFilterType, frequency: number) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; return f; };
    const volume = () => { const g = ctx.createGain(); g.gain.value = 0; return g; };
    const lowpass = filter('lowpass', 18000), gain = volume(), pan = ctx.createStereoPanner(), radio = volume(), radioPan = ctx.createStereoPanner();
    source.connect(meter);
    source.connect(lowpass).connect(gain).connect(pan).connect(this.master);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.crackle.curve;
    source.connect(filter('highpass', 500)).connect(filter('lowpass', 2600)).connect(shaper).connect(radio).connect(radioPan).connect(this.master);
    p.audio = { element, meter, lowpass, gain, pan, radio, radioPan };
  }

  private meter(node: AnalyserNode | null, last: number) {
    if (!node) return 0;
    node.getFloatTimeDomainData(this.buffer);
    let sum = 0;
    for (const v of this.buffer) sum += v * v;
    const now = clamp01((Math.sqrt(sum / this.buffer.length) - 0.008) * 8);
    return last + (now - last) * (now > last ? 0.5 : 0.15);
  }

  /** 在某处播放一段音效，传播规则与说话一样。throughWalls：不受隔音房间限制，给墙上的门用，门里门外都听得到 */
  playAt(samples: Float32Array<ArrayBuffer>, at: { x: number; y: number; z: number }, volume: number, throughWalls = false) {
    const { ctx, ears } = this;
    if (!ctx || !ears || (!throughWalls && roomAt(at.x, at.y, at.z) !== roomAt(ears.x, ears.y, ears.z))) return;
    this.emit(samples, volume * attenuation(Math.hypot(at.x - ears.x, at.y - ears.y, at.z - ears.z)), side(ears, at.x, at.z));
  }

  /** 只有自己听得到、不从哪个位置传来的声音，例如截图的快门 */
  playHere(samples: Float32Array<ArrayBuffer>, volume: number) { this.emit(samples, volume, 0); }

  /** 不管位置和隔音，直接在正前方播放，响度按离 distance 米算。只给 DEV_TOOLS 的音效预览用 */
  preview(samples: Float32Array<ArrayBuffer>, distance: number) { this.emit(samples, usualLoudness(samples) * attenuation(distance), 0); }
  /** 同上，对讲机的提示音，按自己说话时听到的响度 */
  previewClick() { this.click(1250, 0.6); }

  private emit(samples: Float32Array<ArrayBuffer>, loud: number, side: number) {
    const { ctx } = this;
    loud *= volumeOf(keyOf(samples));
    if (!ctx || ctx.state !== 'running' || loud < 0.005) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = ctx.createBuffer(1, samples.length, SOUND_RATE); source.buffer.copyToChannel(samples, 0);
    gain.gain.value = loud; pan.pan.value = side;
    source.connect(gain).connect(pan).connect(this.master); source.start();
  }

  /** 对讲机开始/结束发话时的提示音 */
  private click(frequency: number, volume: number) {
    volume *= volumeOf('radio');
    if (!this.ctx || volume < 0.02) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'square'; o.frequency.value = frequency;
    g.gain.setValueAtTime(volume * 0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1);
  }

  private close(id: number) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    p.pc.onconnectionstatechange = p.pc.onicecandidate = p.pc.ontrack = null;
    p.pc.close();
    if (p.audio) { p.audio.element.srcObject = null; p.audio.pan.disconnect(); p.audio.radioPan.disconnect(); }
  }
  private closeAll() { for (const id of [...this.peers.keys()]) this.close(id); this.losses = []; }
}

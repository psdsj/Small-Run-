// 画面平滑度：在虚拟时钟上跑真实的 Room 和 Session，模拟 Windows 粗糙的定时器和网络抖动，逐帧检查速度是否均匀。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { Session } from '../client/src/net/session.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { TICK } from '../shared/player/sim.ts';

function simulate(hz: number, latency: number, jitterMs: number) {
  const realNow = performance.now;
  let now = 1000, seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  performance.now = () => now;
  try {
    const events: { at: number; run: () => void }[] = [];
    const at = (time: number, run: () => void) => { events.push({ at: time, run }); };
    const room = new Room('TEST');
    const client = (fps: number, mz: number, onFrame: (s: Session, dt: number, yaw: number) => void) => {
      let session!: Session, up = 0, down = 0; // TCP：晚到的会拖住后面的
      const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => {
        const m = JSON.parse(d) as ServerMsg;
        if (m.t === 's') at(down = Math.max(down, now + latency + random() * jitterMs), () => session.onSnapshot(m));
      } } as unknown as WebSocket;
      const id = room.join(ws, 'P', 0, null)!;
      session = new Session(id, (c) => at(up = Math.max(up, now + latency + random() * jitterMs), () => room.receive(id, ws, { t: 'c', c })));
      let last = now, yaw = 0;
      const frame = () => {
        const dt = (now - last) / 1000; last = now; yaw += dt; // 匀速转身
        session.update(dt, () => ({ buttons: 0, mx: 0, mz, yaw, pitch: 0 }), { yaw, pitch: 0 });
        onFrame(session, dt, yaw);
        at(now + 1000 / fps, frame);
      };
      at(now + random() * 10, frame);
      return id;
    };
    const speeds: number[] = [], turns: number[] = [], own: number[] = [];
    let seen: { x: number; z: number; yaw: number } | undefined, aim = 0;
    const walker = client(60, 1, () => {});
    client(hz, 0, (s, dt, yaw) => {
      const v = s.views.get(walker), me = s.views.get(s.id);
      if (now > 4000 && me) own.push(Math.abs(me.yaw - yaw));
      if (now > 4000 && v && seen) { speeds.push(Math.hypot(v.x - seen.x, v.z - seen.z) / dt); turns.push(Math.abs(Math.sin(v.yaw - seen.yaw)) / dt); }
      seen = v && { ...v }; aim = yaw;
    });
    let next = now;
    const timer = () => { // setInterval 在 Windows 上实际约 15.6ms 一次
      for (; next <= now; next += 1000 / TICK) room.tick(next);
      at(now + 15.6, timer);
    };
    at(now, timer);
    while (now < 12_000) {
      let i = 0;
      for (let j = 1; j < events.length; j++) if (events[j].at < events[i].at) i = j;
      const [e] = events.splice(i, 1);
      now = e.at; e.run();
    }
    const stat = (a: number[]) => { const s = [...a].sort((x, y) => x - y), mean = a.reduce((x, y) => x + y) / a.length; return { mean, sd: Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / a.length) / mean, min: s[0], max: s.at(-1)! }; };
    return { move: stat(speeds), turn: stat(turns), aimLag: Math.max(...own), aim };
  } finally { performance.now = realNow; }
}

for (const [hz, latency, jitter] of [[60, 0, 0], [60, 10, 0], [60, 10, 20], [144, 0, 0], [144, 10, 20], [144, 60, 30]]) {
  test(`${hz}Hz 屏幕、${latency}ms 延迟、${jitter}ms 抖动：别人匀速走时画面速度均匀，自己的朝向紧跟镜头`, () => {
    const r = simulate(hz, latency, jitter), info = JSON.stringify(r);
    console.log(info);
    assert.ok(Math.abs(r.move.mean - 2) < 0.1, info);
    assert.ok(r.move.sd < 0.08 && r.turn.sd < 0.08, info);
    assert.ok(r.move.min > 1 && r.move.max < 3, info);
    assert.ok(r.aimLag < 1e-9, info);
  });
}

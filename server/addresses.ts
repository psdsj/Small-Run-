// 本机可以给朋友用的地址。虚拟局域网排在前面：装了它通常就是为了和不在身边的朋友玩。
import { networkInterfaces } from 'node:os';

export type Address = { address: string; label: string; vpn: boolean };

const VPN: [RegExp, string][] = [
  [/tailscale/i, 'Tailscale'], [/zerotier|^zt/i, 'ZeroTier'], [/radmin/i, 'Radmin VPN'], [/easytier|^et_/i, 'EasyTier'],
  [/hamachi/i, 'Hamachi'], [/oray|pgy|蒲公英/i, '蒲公英'], [/wireguard|^wg\d/i, 'WireGuard'],
];
// 只在本机内部有效的虚拟网卡。Hyper-V 的外部交换机（vEthernet）可能就是真正的局域网，不能一概排除
const INTERNAL = /vEthernet \((WSL|Default Switch|nat)|VMware|VMnet|VirtualBox|^docker|^br-|^veth/i;
// 169.254：没有分到地址；198.18/15：代理软件的虚拟网卡
const UNUSABLE = /^(169\.254|198\.1[89])\./;
const TAILSCALE = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;

export function shareAddresses(interfaces = networkInterfaces()): Address[] {
  const found: Address[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || INTERNAL.test(name) || UNUSABLE.test(a.address)) continue;
      const vpn = VPN.find(([re]) => re.test(name))?.[1] ?? (TAILSCALE.test(a.address) ? 'Tailscale' : null);
      found.push({ address: a.address, label: vpn ?? `局域网（${name}）`, vpn: vpn !== null });
    }
  }
  return found.sort((a, b) => Number(b.vpn) - Number(a.vpn));
}

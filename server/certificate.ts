// 局域网用的自签名证书。缓存到磁盘，这样朋友只需在浏览器里信任一次。
import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generate } from 'selfsigned';
import { shareAddresses } from './addresses.ts';

export async function loadCertificate(dir: string) {
  const hosts = shareAddresses().map((a) => a.address), certFile = join(dir, 'cert.pem'), keyFile = join(dir, 'key.pem');
  try {
    const [cert, key] = await Promise.all([readFile(certFile, 'utf8'), readFile(keyFile, 'utf8')]);
    const x = new X509Certificate(cert);
    if (new Date(x.validTo).getTime() > Date.now() + 86_400_000 && hosts.every((h) => x.checkIP(h))) return { cert, key };
  } catch { /* 还没有，或已损坏：重新生成 */ }
  const pems = await generate([{ name: 'commonName', value: 'BigWalk Online' }], {
    keySize: 2048, algorithm: 'sha256', notAfterDate: new Date(Date.now() + 800 * 86_400_000),
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...hosts.map((ip) => ({ type: 7 as const, ip }))] }],
  });
  await mkdir(dir, { recursive: true });
  await Promise.all([writeFile(certFile, pems.cert), writeFile(keyFile, pems.private, { mode: 0o600 })]);
  return { cert: pems.cert, key: pems.private };
}

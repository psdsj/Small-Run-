import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

test('npm run dev 的服务器稳定运行，不会自己反复重启', async () => {
  const p = spawn(process.execPath, ['--watch', 'server/index.ts', '--dev'], { env: { ...process.env, PORT: '3976' } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  try {
    for (let i = 0; i < 100 && !out.includes('localhost:3976'); i++) await sleep(100);
    for (let i = 0; i < 10; i++) {
      assert.equal((await fetch('http://localhost:3976/src/main.ts')).status, 200);
      await sleep(400);
    }
    assert.equal(out.match(/BigWalk Online/g)?.length, 1, out);
  } finally { p.kill(); }
});

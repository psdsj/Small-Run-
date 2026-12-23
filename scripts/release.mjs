// 把 dev 发布到 main：node scripts/release.mjs ["说明"]
// 合并 dev，去掉只属于 dev 的文件和 README 段落，关闭测试功能，测试通过后在 main 上提交。不推送。
// 在单独的目录里进行，不影响当前分支和正在运行的服务器；中途失败时 main 保持原样。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 只留在 dev 的文件和目录。新增设计或约束文档时，放进 docs/ 就不用改这里 */
const DEV_ONLY = ['AGENTS.md', 'CLAUDE.md', 'docs', 'design-draft', 'scripts/release.mjs'];

const root = join(import.meta.dirname, '..');
const work = join(root, '.launcher', 'release'); // 已被 git 忽略；放在项目里才能共用 node_modules
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const node = (...args) => execFileSync(process.execPath, args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const edit = (file, change) => { const path = join(work, file); writeFileSync(path, change(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'))); };

if (git(root, 'status', '--porcelain')) { console.error('还有未提交的改动，请先提交到 dev。'); process.exit(1); }
git(root, 'worktree', 'add', work, 'main');
try {
  try { git(work, 'merge', '--no-ff', '--no-commit', 'dev'); } catch { /* 下面处理 README 和已删文档的冲突，其余的再报错 */ }
  git(work, 'rm', '-rfq', '--ignore-unmatch', ...DEV_ONLY);
  git(work, 'checkout', 'dev', '--', 'README.md', 'shared/flags.ts'); // 这两个文件总是由 dev 的版本生成
  edit('README.md', (s) => {
    const out = s.replace(/<!-- dev -->\n[\s\S]*?<!-- \/dev -->\n/g, '').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
    if (/<!-- \/?dev -->/.test(out)) throw new Error('README.md 里的 <!-- dev --> 标记不成对');
    const bad = DEV_ONLY.find((f) => out.includes(f));
    if (bad) throw new Error(`README.md 在标记之外提到了 ${bad}，它不在 main 分支`);
    return out;
  });
  edit('shared/flags.ts', (s) => {
    if (!s.includes('DEV_TOOLS: boolean = true')) throw new Error('dev 分支的 DEV_TOOLS 应为 true');
    return s.replace('DEV_TOOLS: boolean = true', 'DEV_TOOLS: boolean = false');
  });
  git(work, 'add', 'README.md', 'shared/flags.ts');
  const conflicts = git(work, 'diff', '--name-only', '--diff-filter=U');
  if (conflicts) throw new Error(`这些文件在两个分支上都改过，合并有冲突：\n${conflicts}\nmain 上不应直接改代码；请把那边的修改 cherry-pick 到 dev 再发布。`);

  if (!git(work, 'diff', '--cached', '--name-only')) console.log('main 已经是最新的，没有要发布的内容。');
  else {
    console.log('正在检查类型和运行测试…');
    node(join(root, 'node_modules/typescript/bin/tsc'));
    node('--test', 'test/*.test.ts');
    git(work, 'commit', '-m', process.argv[2] ?? `发布 dev ${git(root, 'rev-parse', '--short', 'dev')}`);
    console.log(`已提交到 main：${git(work, 'log', '-1', '--format=%h %s')}\n确认后推送：git push origin main`);
  }
} catch (e) {
  console.error(`发布失败，main 没有改动。\n${e.stdout ?? ''}${e.message}`);
  process.exitCode = 1;
} finally {
  git(root, 'worktree', 'remove', '--force', work);
}

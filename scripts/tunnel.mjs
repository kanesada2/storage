// Vite開発サーバーと cloudflared クイックトンネルを同時に起動し、公開URLを目立つように表示する。
// 使い方: npm run tunnel   （Ctrl+C で両方停止）
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = 5173;
const children = [];

function run(cmd, args) {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// Vite: 出力はそのまま流す
// npx 経由だとシグナルが vite 本体に届かず残るので、直接起動する
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const vite = run(process.execPath, [viteBin, '--port', String(PORT), '--strictPort']);
vite.stdout.pipe(process.stdout);
vite.stderr.pipe(process.stderr);
vite.on('exit', (code) => {
  console.error(`\n[tunnel] vite が終了しました (code ${code})`);
  shutdown(code ?? 1);
});

// cloudflared: ログは冗長なので、URLとエラーだけ拾う
const cf = run('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`]);
let shown = false;
let buf = '';
const recent = []; // 異常終了時に表示する直近ログ
const onCf = (chunk) => {
  buf += chunk.toString();
  const lines = buf.split('\n');
  buf = lines.pop();
  for (const line of lines) {
    recent.push(line);
    if (recent.length > 15) recent.shift();
    const m = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !shown) {
      shown = true;
      const url = m[0];
      const bar = '='.repeat(url.length + 8);
      console.log(`\n\x1b[1;32m${bar}\n    ${url}\n${bar}\x1b[0m`);
      console.log('  ↑ 外部公開URL（Ctrl+C で停止）');
      console.log('  ※ 開通まで30秒ほどかかることがあります（それまでは 530 エラー）\n');
    } else if (/\bERR\b|provisioning failed/.test(line)) {
      console.error(`[cloudflared] ${line}`);
    }
  }
};
cf.stdout.on('data', onCf);
cf.stderr.on('data', onCf);
cf.on('error', (e) => {
  console.error(`[tunnel] cloudflared を起動できません: ${e.message}`);
  shutdown(1);
});
cf.on('exit', (code) => {
  if (buf) recent.push(buf);
  if (code !== 0 && !shown) console.error(recent.join('\n'));
  console.error(`\n[tunnel] cloudflared が終了しました (code ${code})`);
  shutdown(code ?? 1);
});

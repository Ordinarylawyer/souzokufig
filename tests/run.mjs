// すべてのテストを順に実行する: node tests/run.mjs
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let ok = true;
for (const t of ['engine.mjs', 'privacy.mjs', 'data.mjs']) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(t, import.meta.url))], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) ok = false;
}
// 画面の JS の構文（ブラウザで読み込めること）
for (const f of ['../site/js/app/main.js', '../site/js/engine/souzoku.js']) {
  const r = spawnSync(process.execPath, ['--check', fileURLToPath(new URL(f, import.meta.url))], { stdio: 'inherit' });
  if (r.status !== 0) { ok = false; console.log('FAIL 構文エラー: ' + f); }
}
console.log(ok ? 'ALL PASS' : 'FAILED');
process.exit(ok ? 0 : 1);

// site/index.html が読み込む CSS・JS の URL に、中身のハッシュ（?v=…）を付け直す。
// ブラウザや GitHub Pages のキャッシュに古いファイルが残り、新しい HTML と古い JS が組み合わさるのを防ぐ。
// 使い方：node tools/stamp.mjs（CSS・JS を変えたら実行する。tests/privacy.mjs が付け忘れを検出する）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
export const hashOf = rel => crypto.createHash('sha256').update(fs.readFileSync(path.join(site, rel))).digest('hex').slice(0, 10);
export const ASSET_RE = /((?:src|href)=")((?:css|js)\/[^"?]+\.(?:css|js))(?:\?v=[0-9a-f]*)?(")/g;
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(site, 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  const out = html.replace(ASSET_RE, (m, a, rel, z) => `${a}${rel}?v=${hashOf(rel)}${z}`);
  if (out !== html) { fs.writeFileSync(file, out); console.log('index.html の ?v= を更新しました'); } else console.log('変更なし');
}

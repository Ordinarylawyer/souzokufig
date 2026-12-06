// 日本郵便の郵便番号データ（UTF-8 版 utf_ken_all.csv）から、都道府県別の郵便番号データ（site/data/zip/）を作る
// 使い方：node tools/build-zip.mjs <utf_ken_all.csv のパス> <データの年月（例：2025-11）>
// 郵便番号データは日本郵便株式会社が著作権を主張せず、自由に配布できるとされている
// （郵便番号データダウンロード「使用・再配布・移植・改良について」）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const [src, ver] = process.argv.slice(2);
if (!src || !ver) { console.error('usage: node tools/build-zip.mjs utf_ken_all.csv YYYY-MM'); process.exit(1); }
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site/data/zip');
fs.mkdirSync(out, { recursive: true });
const parse = line => { const r = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { r.push(cur); cur = ''; } else cur += ch; } r.push(cur); return r; };
const rows = fs.readFileSync(src, 'utf8').split(/\r?\n/).filter(Boolean).map(parse);
// 町域が複数行に分かれているもの（「（」で始まり「）」が次の行以降にある）をつなぐ
const recs = [];
for (let i = 0; i < rows.length; i++) {
  const r = rows[i].slice(); let town = r[8];
  if (town.includes('（') && !town.includes('）')) {
    while (i + 1 < rows.length && rows[i + 1][2] === r[2] && !town.includes('）')) { i++; town += rows[i][8]; }
  }
  recs.push({ jis: r[0], zip: r[2], pref: r[6], city: r[7], town });
}
// 町域の整形：住所として使わない記載を除き、括弧書き（番地・ビルの階等）を外す
const cleanTown = t => {
  if (t === '以下に掲載がない場合' || /の次に番地がくる場合$/.test(t) || /一円$/.test(t) && !/^一円$/.test(t)) return '';
  return t.replace(/（.*?）/g, '').replace(/（.*$/, '').trim();
};
const byPref = new Map(), zip3 = new Map();
for (const r of recs) {
  const pc = r.jis.slice(0, 2);
  if (!byPref.has(pc)) byPref.set(pc, { pref: r.pref, cities: [], cidx: new Map(), rows: new Set() });
  const P = byPref.get(pc);
  if (!P.cidx.has(r.city)) { P.cidx.set(r.city, P.cities.length); P.cities.push(r.city); }
  P.rows.add(`${r.zip}\t${P.cidx.get(r.city)}\t${cleanTown(r.town)}`);
  const z3 = r.zip.slice(0, 3); if (!zip3.has(z3)) zip3.set(z3, new Set()); zip3.get(z3).add(pc);
}
let total = 0;
for (const [pc, P] of byPref) {
  const list = [...P.rows].map(s => s.split('\t')).map(([z, c, t]) => [z, +c, t]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[2] < b[2] ? -1 : 1);
  const body = `// 郵便番号データ（日本郵便株式会社「郵便番号データ」${ver}版を加工）\nwindow.__souzokuZip(${JSON.stringify(pc)}, ${JSON.stringify({ p: P.pref, c: P.cities, r: list })});\n`;
  fs.writeFileSync(path.join(out, `${pc}.js`), body); total += body.length;
}
const idx = {}; [...zip3.keys()].sort().forEach(k => { idx[k] = [...zip3.get(k)].sort(); });
const prefs = {}; [...byPref].sort().forEach(([pc, P]) => { prefs[pc] = P.pref; });
fs.writeFileSync(path.join(out, 'index.js'), `// 郵便番号の上3桁→都道府県コード、都道府県コード→都道府県名（日本郵便株式会社「郵便番号データ」${ver}版を加工）\nwindow.__souzokuZipIndex(${JSON.stringify({ v: ver, z: idx, p: prefs })});\n`);
console.log('prefs', byPref.size, 'rows', recs.length, 'bytes', total);

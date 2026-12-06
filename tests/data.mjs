// 同梱データ（郵便番号・管轄の家庭裁判所）の形と、代表的な引き当てを確かめる
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D = { pref: {} };
const ctx = { window: { __souzokuZip: (pc, d) => { D.pref[pc] = d; }, __souzokuZipIndex: d => { D.idx = d; }, __souzokuCourts: d => { D.courts = d; } } };
vm.createContext(ctx);
const zdir = path.join(site, 'data/zip');
fs.readdirSync(zdir).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(zdir, f), 'utf8'), ctx));
vm.runInContext(fs.readFileSync(path.join(site, 'data/court/courts.js'), 'utf8'), ctx);
ok(D.idx && Object.keys(D.idx.p).length === 47, '郵便番号データ：47都道府県');
ok(Object.keys(D.pref).length === 47, '郵便番号データ：都道府県別のファイルが47');
const z2a = z => (D.idx.z[z.slice(0, 3)] || []).flatMap(pc => D.pref[pc].r.filter(r => r[0] === z).map(r => D.pref[pc].p + D.pref[pc].c[r[1]] + r[2]));
ok(z2a('1000013').includes('東京都千代田区霞が関'), '郵便番号 100-0013 → 東京都千代田区霞が関');
ok(z2a('5300047').includes('大阪府大阪市北区西天満'), '郵便番号 530-0047 → 大阪府大阪市北区西天満');
ok(D.courts && Object.keys(D.courts.p).length === 47, '管轄：47都道府県');
// 郵便番号データのすべての市区町村に管轄の候補がある
let miss = [];
for (const d of Object.values(D.pref)) d.c.forEach(c => { if (!((D.courts.p[d.p] || {})[c] || []).length) miss.push(d.p + c); });
ok(miss.length === 0, '管轄：すべての市区町村に候補がある' + (miss.length ? '（' + miss.slice(0, 10).join('、') + '）' : ''));
const cf = (p, c) => ((D.courts.p[p] || {})[c] || []).map(x => x.c);
ok(cf('大阪府', '大阪市北区').join() === '大阪家庭裁判所', '管轄：大阪市北区 → 大阪家庭裁判所');
ok(cf('大阪府', '堺市堺区').join() === '大阪家庭裁判所堺支部', '管轄：堺市堺区 → 大阪家庭裁判所堺支部');
ok(cf('東京都', '立川市').join() === '東京家庭裁判所立川支部', '管轄：立川市 → 東京家庭裁判所立川支部');
ok(cf('兵庫県', '神戸市西区').join() === '神戸家庭裁判所明石支部', '管轄：神戸市西区 → 神戸家庭裁判所明石支部');
ok(cf('青森県', '青森市').length === 2, '管轄：青森市は区域により本庁と弘前支部に分かれる');
// 支部は、地方裁判所及び家庭裁判所支部設置規則の別表にあるものだけ（本庁は「○○家庭裁判所」）
{ const kisoku = JSON.parse(fs.readFileSync(path.join(site, '../tools/shibu-kisoku.json'), 'utf8'));
  const branches = new Set(Object.keys(kisoku.branches));
  ok(branches.size === 203, '設置規則の別表：家庭裁判所の支部は203');
  const bad = new Set();
  Object.values(D.courts.p).forEach(m => Object.values(m).forEach(l => l.forEach(x => { if (/支部$/.test(x.c) ? !branches.has(x.c) : !/^\S+家庭裁判所$/.test(x.c)) bad.add(x.c); })));
  ok(bad.size === 0, '管轄：支部は設置規則の別表にあるもの' + (bad.size ? '（' + [...bad].join('、') + '）' : ''));
}
// 家裁出張所は、家庭裁判所出張所設置規則の別表にあるものだけ
{ const nz = t => t.replace(/ヶ/g, 'ケ').replace(/曾/g, '曽');
  const sho = JSON.parse(fs.readFileSync(path.join(site, '../tools/shutchosho-kisoku.json'), 'utf8'));
  const outposts = new Set(Object.keys(sho.outposts).map(nz));
  ok(outposts.size === 77, '出張所設置規則の別表：家庭裁判所の出張所は77');
  const bad = new Set();
  Object.values(D.courts.p).forEach(m => Object.values(m).forEach(l => l.forEach(x => { if (x.o && !outposts.has(nz(x.o))) bad.add(x.o); })));
  ok(bad.size === 0, '管轄：家裁出張所は出張所設置規則の別表にあるもの' + (bad.size ? '（' + [...bad].join('、') + '）' : ''));
}
console.log(`data: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);

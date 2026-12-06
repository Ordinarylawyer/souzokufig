// 同梱データ（郵便番号・管轄の家庭裁判所・登記所）の形と、代表的な引き当てを確かめる
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D = { pref: {} };
const ctx = { window: { __souzokuZip: (pc, d) => { D.pref[pc] = d; }, __souzokuZipIndex: d => { D.idx = d; }, __souzokuCourts: d => { D.courts = d; }, __souzokuTouki: d => { D.touki = d; } } };
vm.createContext(ctx);
const zdir = path.join(site, 'data/zip');
fs.readdirSync(zdir).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(zdir, f), 'utf8'), ctx));
vm.runInContext(fs.readFileSync(path.join(site, 'data/court/courts.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(site, 'data/touki/touki.js'), 'utf8'), ctx);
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
// 登記所（法務局及び地方法務局の支局及び出張所設置規則の別表第一・登記事務委任規則）
{ const T = D.touki;
  ok(T && Object.keys(T.p).length === 47, '登記所：47都道府県');
  ok(T.o.length === 411, '登記所：別表第一の登記所は411');
  ok(T.o.every(([n, b, sub, k]) => n === b + sub + k && /^\S+(地方)?法務局$/.test(b) && (k ? sub : !sub)), '登記所：名称は「○○法務局」「○○法務局△△支局」「○○法務局△△出張所」');
  const miss = []; for (const d of Object.values(D.pref)) d.c.forEach(c => { if (!((T.p[d.p] || {})[c] || []).length) miss.push(d.p + c); });
  ok(miss.length === 0, '登記所：すべての市区町村に登記所がある' + (miss.length ? '（' + miss.slice(0, 10).join('、') + '）' : ''));
  const many = []; Object.entries(T.p).forEach(([p, m]) => Object.entries(m).forEach(([c, l]) => { if (l.length > 1 && !l.some(e => e.t)) many.push(p + c); }));
  ok(many.length === 0, '登記所：二つ以上あるのは町域で分かれる市町村だけ' + (many.length ? '（' + many.join('、') + '）' : ''));
  const tf = (p, c) => ((T.p[p] || {})[c] || []).map(e => T.o[e.o][0]);
  ok(tf('大阪府', '大阪市北区').join() === '大阪法務局北出張所', '登記所：大阪市北区 → 大阪法務局北出張所');
  ok(tf('大阪府', '大阪市中央区').join() === '大阪法務局', '登記所：大阪市中央区 → 大阪法務局（本局）');
  ok(tf('東京都', '国分寺市').join() === '東京法務局立川出張所', '登記所：国分寺市 → 東京法務局立川出張所（登記事務委任規則1条1項）');
  ok(tf('兵庫県', '神戸市西区').join() === '神戸地方法務局明石支局', '登記所：神戸市西区 → 神戸地方法務局明石支局（登記事務委任規則13条2項）');
  ok(tf('北海道', '雨竜郡雨竜町').join() === '札幌法務局滝川支局', '登記所：雨竜郡雨竜町 → 札幌法務局滝川支局（他の法務局への委任）');
  ok(tf('愛媛県', '松山市').join() === '松山地方法務局,松山地方法務局砥部出張所', '登記所：松山市は町域により本局と砥部出張所に分かれる');
  ok(tf('東京都', '八丈島八丈町').join() === '東京法務局', '登記所：八丈支庁の所管区域 → 東京法務局');
}
console.log(`data: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);

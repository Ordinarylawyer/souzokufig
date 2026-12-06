// 法務局及び地方法務局の支局及び出張所設置規則（平成13年法務省令第12号）の別表第一と、登記事務委任規則（昭和24年法務府令第13号）から、
// 市区町村→登記の事務を取り扱う登記所（法務局・地方法務局の本局・支局・出張所）の対応表（site/data/touki/touki.js）を作る。
// 使い方：node tools/build-touki.mjs <設置規則の XML> <登記事務委任規則の XML> <取得日（例：2026-12-06）>
//   XML は e-Gov 法令 API（https://laws.e-gov.go.jp/api/2/law_data/<法令ID>?response_format=xml&law_full_text_format=xml）で取得したもの。
//   設置規則：413M60000010012、登記事務委任規則：324M50000001013
// 登記の事務の管轄区域は、別表第一の出張所欄（括弧のものは本庁又は支局）と管轄区域欄による（設置規則4条）。
// 登記事務委任規則のうち、一定の地域内の登記事務（又は商業登記の事務を除く登記事務）を他の登記所に取り扱わせるもの（不動産登記法7条）を反映する。
// 商業登記の事務・夫婦財産契約登記の事務だけの委任は、法定相続情報（不動産登記規則247条）に関係しないので反映しない。
// 市区町村名は、郵便番号データ（site/data/zip/）の市区町村名に当てはめ、町域の名称も郵便番号データの町域名に当てはめる。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const [settei, inin, got] = process.argv.slice(2);
if (!settei || !inin || !got) { console.error('usage: node tools/build-touki.mjs <settei.xml> <inin.xml> YYYY-MM-DD'); process.exit(1); }
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// 郵便番号データ：都道府県名→{ c: 市区町村名の一覧, towns: 市区町村名→町域名の集合 }
const zip = {};
{ const ctx = { window: { __souzokuZip: (pc, d) => { const towns = {}; d.c.forEach(c => { towns[c] = new Set(); }); d.r.forEach(r => { if (r[2]) towns[d.c[r[1]]].add(r[2]); }); zip[d.p] = { c: d.c, towns }; }, __souzokuZipIndex: () => {} } }; vm.createContext(ctx);
  const zd = path.join(root, 'site/data/zip'); fs.readdirSync(zd).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(zd, f), 'utf8'), ctx)); }
const PREFS = Object.keys(zip);
// 表記のゆれ（ヶ・ケ、曾・曽）をそろえて比べる
const norm = s => String(s).replace(/ヶ/g, 'ケ').replace(/曾/g, '曽').replace(/\s+/g, '');
const zipCity = (pref, name) => zip[pref].c.find(c => norm(c) === norm(name));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const unesc = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ENT[k]);
// タグは変化がなくなるまで取り除き、残った < > も取り除く（入れ子の形でタグの断片が残らないように）。法令の本文に < > は出てこない
const stripTags = h => { let s = h, prev; do { prev = s; s = s.replace(/<[^<>]*>/g, ''); } while (s !== prev); return s.replace(/[<>]/g, ''); };
const sentences = xml => [...xml.matchAll(/<Sentence\b[^>]*>([\s\S]*?)<\/Sentence>/g)].map(m => unesc(stripTags(m[1])).replace(/[<>]/g, ''));
const tag = (xml, k) => (xml.match(new RegExp(`<${k}>([^<]*)</${k}>`)) || [])[1] || '';
// 反映した改正：改正法令の番号と施行日（e-Gov 法令 API の revision_info）
const revId = xml => ({ id: tag(xml, 'law_revision_id'), by: tag(xml, 'amendment_law_num'), date: tag(xml, 'amendment_enforcement_date') });
const KAN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const kan = s => { if (/^\d+$/.test(s)) return +s; let n = 0, cur = 0; for (const ch of s) { if (ch === '十') { n += (cur || 1) * 10; cur = 0; } else cur = KAN[ch] || 0; } return n + cur; };

// ===== 設置規則の別表第一 =====
const sx = fs.readFileSync(settei, 'utf8');
const t1 = sx.slice(sx.indexOf('<AppdxTable>'), sx.indexOf('</AppdxTable>'));
if (!/別表第一/.test(t1)) throw new Error('別表第一が見つかりません');
const offices = []; // { name, b, shi, kind, pref, area: [行] }
{
  let bureau = null, shi = null;
  for (const row of t1.match(/<TableRow>[\s\S]*?<\/TableRow>/g)) {
    const cols = (row.match(/<TableColumn\b[\s\S]*?<\/TableColumn>/g) || []).map(sentences);
    if (cols.length === 1) { bureau = cols[0][0]; continue; }
    if (cols.length !== 4) throw new Error('列の数が4でない行: ' + cols.join('|'));
    if (cols[0][0] === '支局') continue;
    if (cols[0][0] && cols[0][0].trim()) shi = cols[0][0].trim();
    const o = cols[1].join('').trim(), paren = s => /^（.+）$/.test(s), strip = s => s.replace(/^（|）$/g, '');
    // 名称：設置規則2条（「札幌法務局小樽支局」「札幌法務局北出張所」）。括弧のものは本庁又は支局（4条）
    let name, sub, kind;
    if (!paren(o)) { name = bureau + o + '出張所'; sub = o; kind = '出張所'; }
    else if (paren(shi)) { name = bureau; sub = ''; kind = ''; }
    else { name = bureau + strip(shi) + '支局'; sub = strip(shi); kind = '支局'; }
    const area = cols[3].map(s => s.trim()).filter(Boolean);
    const pm = area[0].match(/^(.+?[都道府県])(の内)?$/); if (!pm || !zip[pm[1]]) throw new Error('都道府県が分からない: ' + name + ' ' + area[0]);
    offices.push({ name, b: bureau, sub, kind, pref: pm[1], area: area.slice(1) });
  }
}
// 北海道の郡のうち、国名で区別されるもの（上川郡・中川郡）の町村（郵便番号データの名称）
const GUN_KUNI = {
  '上川郡（石狩国）': ['鷹栖町', '東神楽町', '当麻町', '比布町', '愛別町', '上川町', '東川町', '美瑛町'],
  '上川郡（天塩国）': ['和寒町', '剣淵町', '下川町'],
  '上川郡（十勝国）': ['新得町', '清水町'],
  '中川郡（天塩国）': ['美深町', '音威子府村', '中川町'],
  '中川郡（十勝国）': ['幕別町', '池田町', '豊頃町', '本別町'],
};
// 支庁の所管区域（東京都）
const SHICHO = { '八丈支庁の所管区域': ['八丈町', '青ヶ島村'] };
const report = { unknown: [], unmatched: [], dup: [], inin: [], info: [] };
// assign[pref][city] = [{ o: 登記所の番号, t?: 町域（郵便番号データの名称）→ 丁目の一覧（null は全部）, x?: 除く区域の説明 }]
const assign = {};
const add = (pref, city, e) => { (assign[pref] ||= {}); (assign[pref][city] ||= []).push(e); };
// 町域：規則の表記の名称→丁目の一覧（null は全部）。郵便番号データに同じ名称の町域（「○○町」なら「○○町△△」も）がないものは報告だけする
// （郵便番号データでは別の町域にまとめられている小さな大字等。画面では住所の文字で判定し、確実でない扱いにする）
function townsOf(pref, city, list) {
  const zt = [...zip[pref].towns[city]], out = {};
  for (const { n, ch } of list) {
    if (!zt.some(t => norm(t) === norm(n) || /[町村]$/.test(n) && norm(t).startsWith(norm(n)))) report.info.push(`郵便番号データにない町域 ${pref}${city} ${n}`);
    const cur = out[n]; out[n] = (cur === null || (cur === undefined ? false : !ch)) ? null : (cur === undefined ? ch : [...new Set([...cur, ...ch])]);
  }
  return out;
}
// 「朝日町／自一丁目／至四丁目」「石動／一丁目／二丁目」「すみれ野四丁目」を { n, ch } に
function parseTown(s) {
  const p = s.split('／');
  if (p.length > 1) {
    const ch = []; if (/^自/.test(p[1])) { const a = kan(p[1].replace(/^自|丁目$/g, '')), b = kan(p[2].replace(/^至|丁目$/g, '')); for (let i = a; i <= b; i++) ch.push(i); } else p.slice(1).forEach(x => ch.push(kan(x.replace(/丁目$/, ''))));
    return { n: p[0], ch };
  }
  const m = s.match(/^(.+?)([一二三四五六七八九十]+)丁目$/);
  return m ? { n: m[1], ch: [kan(m[2])] } : { n: s, ch: null };
}
offices.forEach((of, oi) => {
  const { pref } = of; const cities = zip[pref].c;
  // 「○○市の内」「○○郡の内」：続く行のうち、その市の区・町域、その郡の町村である行にかかる（市・郡等が出てきたら終わる）
  let scope = null;
  for (const line of of.area) {
    const m = line.match(/^(.+?)の内$/); if (m) { scope = m[1]; continue; }
    const units = line.split(/[\s　]+/).filter(Boolean);
    if (scope && /郡$/.test(scope) && !units.every(u => /[町村]$/.test(u) && zipCity(pref, scope + u))) scope = null;
    if (scope && /市$/.test(scope) && units.some(u => /[市郡]$/.test(u) || /（/.test(u) || zipCity(pref, u))) scope = null;
    const sc = scope;
    if (sc && /市$/.test(sc) && units.every(u => /区$/.test(u))) { units.forEach(u => { const c = zipCity(pref, sc + u); c ? add(pref, c, { o: oi }) : report.unknown.push(`${of.name} ${sc}${u}`); }); continue; }
    if (sc && /市$/.test(sc)) { const c = zipCity(pref, sc); if (!c) { report.unknown.push(`${of.name} ${sc}`); continue; } add(pref, c, { o: oi, t: townsOf(pref, c, units.map(parseTown)) }); continue; }
    if (sc && /郡$/.test(sc)) { units.forEach(u => { const c = zipCity(pref, sc + u); c ? add(pref, c, { o: oi }) : report.unknown.push(`${of.name} ${sc}${u}`); }); continue; }
    if (sc) { report.unknown.push(`${of.name} ${sc}の内 ${line}`); continue; }
    for (const u of units) {
      const ex = u.match(/^(.+?)（(.+を除く)）$/);
      if (ex) { const c = zipCity(pref, ex[1]); c ? add(pref, c, { o: oi, x: `${ex[1]}（${ex[2]}）` }) : report.unknown.push(`${of.name} ${u}`); continue; }
      if (GUN_KUNI[u]) { const g = u.replace(/（.+）$/, ''); GUN_KUNI[u].forEach(t => { const c = zipCity(pref, g + t); c ? add(pref, c, { o: oi }) : report.unknown.push(`${of.name} ${g}${t}`); }); continue; }
      if (SHICHO[u]) { SHICHO[u].forEach(t => { const c = cities.find(x => norm(x).endsWith(norm(t))); c ? add(pref, c, { o: oi }) : report.unknown.push(`${of.name} ${t}`); }); continue; }
      if (/郡$/.test(u)) { const cs = cities.filter(c => norm(c).startsWith(norm(u))); cs.length ? cs.forEach(c => add(pref, c, { o: oi })) : report.unknown.push(`${of.name} ${u}`); continue; }
      if (/市$/.test(u) && !zipCity(pref, u)) { const cs = cities.filter(c => norm(c).startsWith(norm(u)) && /区$/.test(c)); if (cs.length) { cs.forEach(c => add(pref, c, { o: oi })); continue; } }
      const c = zipCity(pref, u) || (/[町村]$/.test(u) ? cities.find(x => !/郡/.test(x) && norm(x).endsWith(norm(u))) : null);
      c ? add(pref, c, { o: oi }) : report.unknown.push(`${of.name} ${u}`);
    }
  }
});

// ===== 登記事務委任規則：地域内の登記事務を他の登記所に取り扱わせるもの =====
const ix = fs.readFileSync(inin, 'utf8');
// 括弧内の句点（「（商業登記の事務を除く。）」）は文の区切りでないので取り除く
const mainText = sentences(ix.slice(ix.indexOf('<MainProvision'), ix.indexOf('</MainProvision>'))).join('').replace(/。）/g, '）');
const byName = new Map(offices.map((o, i) => [o.name, i]));
const delegs = [...mainText.matchAll(/([^。]*?地域内の登記事務[^。]*?)は、([^、。]+?)で取り扱わせる。/g)].filter(m => !/夫婦財産契約/.test(m[1]));
for (const [, body, toName] of delegs) {
  const to = byName.get(toName); if (to === undefined) { report.inin.push('取扱庁が別表第一にない: ' + toName); continue; }
  // 「…管内○○に属する地域内の登記事務（商業登記の事務を除く。）並びに同地方法務局…管内△△に属する地域内の登記事務…」
  for (const seg of body.split(/並びに/)) {
    const m = seg.match(/^(.*?)管内(.+?)に属する地域内の登記事務/); if (!m) { report.inin.push('読めない: ' + seg); continue; }
    let from = m[1].replace(/^同(地方)?法務局/, mm => toName.match(/^.+?法務局/)[0]), y = m[2];
    const fromIdx = byName.get(from); if (fromIdx === undefined) { report.inin.push('委任する登記所が別表第一にない: ' + from); continue; }
    const pref = PREFS.find(p => y.startsWith(p)) || offices[fromIdx].pref; if (y.startsWith(pref)) y = y.slice(pref.length);
    const items = y.split(/、|及び/);
    // 先頭は市区町村（最も長く一致するもの）。続く項目が市区町村（郡は前の項目の郡を補う）ならその全部、そうでなければ先頭の市区町村の町域
    const longest = s => zip[pref].c.filter(c => norm(s).startsWith(norm(c))).sort((a, b) => b.length - a.length)[0];
    const first = longest(items[0]); if (!first) { report.inin.push(`市区町村が分からない: ${pref}${items[0]}`); continue; }
    const whole = [], towns = []; let gun = (first.match(/^(.+?郡)/) || [])[1] || '';
    const rest0 = items[0].slice(first.length); if (rest0) towns.push(rest0); else whole.push(first);
    for (const it of items.slice(1)) {
      const c = zipCity(pref, it) || (gun ? zipCity(pref, gun + it) : null) || (/郡$/.test(it) ? null : null);
      if (/郡$/.test(it)) { zip[pref].c.filter(x => norm(x).startsWith(norm(it))).forEach(x => whole.push(x)); continue; }
      if (c && !towns.length) whole.push(c); else towns.push(it);
    }
    const apply = (city, e, label) => {
      const list = assign[pref]?.[city]; if (!list) { report.inin.push(`委任の対象が対応表にない: ${pref}${city}`); return; }
      const fromE = list.filter(x => x.o === fromIdx); if (!fromE.length) report.inin.push(`委任する登記所の管轄でない: ${pref}${city} ${from}`);
      if (!e.t) { assign[pref][city] = list.map(x => x.o === fromIdx ? Object.assign({}, x, { o: to, via: fromIdx }) : x); }
      else { assign[pref][city] = list.map(x => x.o === fromIdx && !x.t ? Object.assign({}, x, { x: x.x || `${city}（${label}を除く）` }) : x).concat([{ o: to, t: e.t, via: fromIdx }]); }
    };
    whole.forEach(c => apply(c, {}));
    if (towns.length) apply(first, { t: townsOf(pref, first, towns.map(parseTown)) }, (tn => tn.length > 3 ? `${tn[0]}、${tn[1]}等の町域` : tn.join('、'))(towns.map(x => parseTown(x).n)));
  }
}
if (!delegs.length) report.inin.push('地域内の登記事務の委任が一つも見つかりません');

// ===== 検算：全ての市区町村に登記所があるか。複数あるのは町域で分かれる場合に限る =====
const data = {};
for (const pref of PREFS) {
  const map = {};
  for (const c of zip[pref].c) {
    const list = (assign[pref] || {})[c];
    if (!list || !list.length) { report.unmatched.push(`市区町村 ${pref}${c}`); continue; }
    const uniq = []; list.forEach(e => { if (!uniq.some(u => u.o === e.o && !e.t && !u.t)) uniq.push(e); });
    if (uniq.length > 1 && !uniq.some(e => e.t)) report.dup.push(`${pref}${c}: ${uniq.map(e => offices[e.o].name).join('・')}`);
    map[c] = uniq.map(e => Object.assign({ o: e.o }, e.t ? { t: e.t } : {}, e.x && uniq.length > 1 ? { x: e.x } : {}, e.via !== undefined ? { v: e.via } : {}));
  }
  data[pref] = map;
}
const outDir = path.join(root, 'site/data/touki'); fs.mkdirSync(outDir, { recursive: true });
const out = { got, src: { settei: revId(sx), inin: revId(ix) }, o: offices.map(o => [o.name, o.b, o.sub, o.kind]), p: data };
fs.writeFileSync(path.join(outDir, 'touki.js'), `// 市区町村→登記の事務を取り扱う登記所（法務局及び地方法務局の支局及び出張所設置規則の別表第一・登記事務委任規則（e-Gov 法令 API で ${got} 取得）をもとに作成）\n// o：登記所の一覧［名称, 法務局・地方法務局, 支局・出張所の名, 支局・出張所の別］。p：都道府県→市区町村→［{ o: 登記所の番号, t: 町域（規則の表記）→丁目（null は全部）, x: 除く区域の説明, v: 委任した登記所の番号 }］\nwindow.__souzokuTouki(${JSON.stringify(out)});\n`);
console.log('offices', offices.length, 'delegations', delegs.length, 'unknown', report.unknown.length, 'unmatched', report.unmatched.length, 'dup', report.dup.length, 'inin', report.inin.length, 'info', report.info.length);
[...report.unknown, ...report.unmatched, ...report.dup, ...report.inin, ...report.info].forEach(x => console.log('  ' + x));

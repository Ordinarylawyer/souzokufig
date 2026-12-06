// 裁判所ウェブサイト「裁判所の管轄区域」の都道府県別の管轄区域表（HTML を保存したもの）から、
// 市区町村→家庭裁判所（本庁・支部）・家裁出張所の対応表（site/data/court/courts.js）を作る。
// 使い方：node tools/build-courts.mjs <管轄区域表の HTML を保存したディレクトリ> <取得日（例：2026-12-06）>
//   HTML は https://www.courts.go.jp/about/sosiki/kankatu/<都道府県>/index.html を <都道府県>.html として保存したもの。
// 市区町村名は、郵便番号データ（site/data/zip/、先に node tools/build-zip.mjs で作る）の市区町村名に当てはめる。
// 一部の区域だけが別の裁判所の管轄になる市町村（「○○市の内 旧○○町」「（○○支所の所管区域を除く。）」等）は、候補を複数持たせ、区域の説明（n）を付ける。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const [dir, got] = process.argv.slice(2);
if (!dir || !got) { console.error('usage: node tools/build-courts.mjs <dir> YYYY-MM-DD'); process.exit(1); }
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// 郵便番号データの市区町村名（都道府県名→市区町村名の一覧）
const zipDir = path.join(root, 'site/data/zip');
const ken = {}; let prefNames = {};
{ const ctx = { window: { __souzokuZip: (pc, d) => { ken[d.p] = d.c; }, __souzokuZipIndex: d => { prefNames = d.p; } } }; vm.createContext(ctx);
  fs.readdirSync(zipDir).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(zipDir, f), 'utf8'), ctx)); }
// 文字参照は1回の置換でまとめて戻す（&amp;lt; を < まで二重に戻さない）
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const unesc = s => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m, k) => ENT[k]);
// タグは変化がなくなるまで取り除き、残った < > も取り除く（入れ子の形でタグの断片が残らないように）
const stripTags = h => { let s = h.replace(/<br\s*\/?>/gi, '\n'), prev; do { prev = s; s = s.replace(/<[^<>]*>/g, ''); } while (s !== prev); return s.replace(/[<>]/g, ''); };
// 表記のゆれ（ケ・ヶ、曾・曽、全角括弧）をそろえる。「球麿村」は管轄区域表の誤記（球磨村）
const norm = s => s.replace(/ヶ/g, 'ケ').replace(/曾/g, '曽').replace(/球麿/g, '球磨').replace(/瀦/g, '潴').replace(/（/g, '(').replace(/）/g, ')').replace(/[ \t\u3000]+/g, ' ');
// 地方裁判所及び家庭裁判所支部設置規則の別表（支部→管轄区域を構成する簡易裁判所）。簡易裁判所→家庭裁判所支部の対応で、管轄区域表の支部欄を検算する
const kisoku = JSON.parse(fs.readFileSync(path.join(root, 'tools/shibu-kisoku.json'), 'utf8'));
// 家庭裁判所出張所設置規則の別表（出張所→管轄区域を構成する簡易裁判所）。家裁出張所欄の検算に使う
const kisokuSho = JSON.parse(fs.readFileSync(path.join(root, 'tools/shutchosho-kisoku.json'), 'utf8'));
const kanToSho = {}; Object.entries(kisokuSho.outposts).forEach(([o, ks]) => ks.forEach(k => { kanToSho[norm(k)] = o; }));
const kanToShibu = {}; Object.entries(kisoku.branches).forEach(([b, ks]) => ks.forEach(k => { kanToShibu[norm(k)] = b; }));
const text = h => norm(unesc(stripTags(h))).split('\n').map(s => s.trim()).filter(Boolean);
const famName = s => { const t = (s || '').split(/\s/)[0]; return t.replace('地方・家庭裁判所', '家庭裁判所'); };
// 区域の説明を市区町村の単位に分ける
// 返り値：[{ name: 市区町村名（郡名を含む）, part: 一部だけのときの説明 }]
function units(lines) {
  const out = []; let pre = null; // pre：「○○の内」の○○
  const push = (name, part, line) => { name = name.replace(/[〔［\[][^〕］\]]*[〕］\]]/g, '').replace(/\s+/g, ''); if (name) out.push({ name, part: part || '', line: line || '' }); };
  const items = line => { // 「，」「、」区切り。郡(町 村) は展開。（…を除く。）は一部扱い
    const res = []; let s = line.replace(/\s*\(\s*/g, '(').replace(/\s*\)\s*/g, ')');
    // 郡(…) や 特別区の存する区域(…) の括弧の中は空白区切り
    s.replace(/([^，、\s()]+?)\(([^()]*)\)|([^，、\s()]+)/g, (m, head, inner, single) => {
      if (head) {
        if (/を除く。?$/.test(inner)) res.push({ name: head, part: `${head}（${inner}）` });
        else if (/^旧|支所|出張所/.test(inner)) res.push({ name: head, part: `${head}の内 ${inner}` });
        else if (/区域$/.test(head)) inner.split(/[\s，、]+/).filter(Boolean).forEach(x => res.push({ name: x }));
        else inner.split(/[\s，、]+/).filter(Boolean).forEach(x => res.push({ name: head + x, gun: head }));
      } else res.push({ name: single });
      return '';
    });
    return res;
  };
  for (let raw of lines) {
    let line = raw.replace(/\s+/g, ' ').trim();
    // 一行に「○○の内△△」と続けて書かれているもの
    let m;
    while ((m = line.match(/^(.+?)の内(.*)$/))) {
      const head = m[1]; line = m[2].trim();
      if (!line) { pre = head; break; }
      // 「○○郡の内 △町，□町」「○○市の内 旧△町」「○○町の内 ○○支所の所管区域」
      pre = head;
      if (line.match(/の内/)) continue;
      break;
    }
    if (!line) continue;
    if (pre) {
      const p = pre; pre = null;
      if (/区域$/.test(p) || /郡$|郡[〔［\[]/.test(p.replace(/[〔［\[][^〕］\]]*[〕］\]]$/, '')) && !/郡.+[町村]$/.test(p)) {
        // 郡の内の町村（全部）
        items(line).forEach(x => push(/区域$/.test(p) ? x.name : p + x.name, x.part ? (/区域$/.test(p) ? x.part : p + x.part) : ''));
      } else if (/^[^旧]*区(，|$)/.test(line) && /市$/.test(p)) {
        // 政令指定都市の区（区の一部は、その区の一部として扱う）
        items(line).forEach(x => { const m = x.name.match(/^(.+?区)(.+)$/); if (/区$/.test(x.name)) push(p + x.name, x.part ? p + x.part : ''); else if (m) push(p + m[1], `${p}${m[1]}の内 ${m[2]}`); else push(p, `${p}の内 ${line}`); });
      } else {
        // 市町村の一部（旧市町村・支所の所管区域等）。同じ行に続く郡(町 村) 等は、全部が管轄
        const parts = [];
        items(line).forEach(x => { if (x.gun && !/^旧/.test(x.name)) push(x.name, x.part); else parts.push(x.part || x.name); });
        if (parts.length) push(p, `${p}の内 ${parts.join('，')}`);
      }
      continue;
    }
    items(line).forEach(x => push(x.name, x.part, line));
  }
  return out;
}
const files = fs.readdirSync(dir).filter(f => f.endsWith('.html') && f !== 'idx.html' && f !== 'index.html');
const data = {}, asof = {}, report = { unmatched: [], unusedUnits: [], ruleMismatch: [] };
for (const f of files) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8');
  const pref = (s.match(/<span class="c-breadcrumb-label">(.+?)内の管轄区域表<\/span>/) || [])[1];
  if (!pref || !ken[pref]) { console.error('skip', f, pref); continue; }
  asof[pref] = (s.match(/市町村名等の表示については、(.+?)現在/) || [])[1] || '';
  const blocks = [...s.matchAll(/<div class="module-sub-page-parts-(default-1|default-15|table)">([\s\S]*?)<\/div>/g)];
  const areas = []; let cur = [];
  for (const [, kind, body] of blocks) {
    if (kind === 'default-1') cur.push(...text(body));
    else if (kind === 'table') {
      const cells = [...body.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(m => text(m[1]).join(' '));
      const i = cells.indexOf('地方・家庭裁判所');
      const honcho = famName(cells[i + 2]);
      const j = cells.indexOf('支部', i), shibu = j > 0 ? famName(cells[j + 1]) : '';
      const kan = (cells[cells.indexOf('簡易裁判所') + 1] || '').split(/\s/)[0];
      const k = cells.indexOf('家裁出張所'), sho = k > 0 && cells[k + 1] !== '簡易裁判所' ? (cells[k + 1] || '').split(/\s/)[0] : '';
      const court = shibu && /家庭裁判所/.test(shibu) ? shibu : honcho;
      // 規則による検算：簡易裁判所が支部の管轄区域に含まれていればその支部、含まれていなければ本庁
      const byRule = kanToShibu[norm(kan)] || honcho;
      const shoByRule = kanToSho[norm(kan)] || '';
      if (norm(shoByRule) !== norm(sho)) report.ruleMismatch.push(`${pref}：${cur.join(' ').slice(0, 40)}（${kan}）家裁出張所 管轄区域表=${sho || 'なし'}／規則=${shoByRule || 'なし'}`);
      if (byRule !== court) report.ruleMismatch.push(`${pref}：${cur.join(' ').slice(0, 40)}（${kan}）管轄区域表=${court}／規則=${byRule}`);
      areas.push({ court, outpost: sho, units: units(cur), src: cur.join(' ') });
      cur = [];
    }
  }
  // 郵便番号データの市区町村名に当てはめる
  const cities = ken[pref].map(c => [c, norm(c)]), map = {};
  // 「宇土市長浜町，上網田町…」のように市町村名の後に町名等が続くものは、その市町村の一部として扱う（区域の説明はその行全体）
  areas.forEach(a => a.units.forEach(u => {
    if (u.part || cities.some(([, nc]) => nc === u.name)) return;
    const c = cities.filter(([, nc]) => u.name.startsWith(nc) && u.name.length > nc.length).sort((x, y) => y[1].length - x[1].length)[0];
    if (c && !/区$/.test(u.name)) {
      // 区域の説明：行のうちこの項目から、次の市町村（全部が管轄となるもの）の前まで
      const seg = (u.line || u.name).slice(Math.max(0, (u.line || '').indexOf(u.name))).split(/[，、]/);
      const keep = []; for (const x of seg) { if (keep.length && (cities.some(([, nc]) => nc === x.trim()) || /郡\(/.test(x))) break; keep.push(x.trim()); }
      u.part = `${c[1]}の内 ${keep.join('，').slice(c[1].length) || u.name}`; u.name = c[1];
    }
  }));
  const used = new Set();
  for (const [orig, c] of cities) {
    const hits = [];
    areas.forEach((a, ai) => a.units.forEach((u, ui) => {
      const ok = c === u.name || c.startsWith(u.name) && /^.+[市]$/.test(u.name) && /区$/.test(c) || c.endsWith(u.name) && /[町村]$/.test(u.name) && !/郡/.test(u.name) && /^[^市]*$/.test(c);
      if (ok) { hits.push({ c: a.court, o: a.outpost, n: u.part }); used.add(ai + ':' + ui); }
    }));
    // 同じ裁判所の重複はまとめる
    const uniq = []; hits.forEach(h => { if (!uniq.some(x => x.c === h.c && x.o === h.o && x.n === h.n)) uniq.push(h); });
    // 家庭裁判所（本庁・支部）と家裁出張所ごとにまとめる。候補が一つなら一部の区域の説明は要らない（簡易裁判所が違うだけ）
    const groups = [];
    uniq.forEach(h => { let g = groups.find(x => x.c === h.c && x.o === h.o); if (!g) groups.push(g = { c: h.c, o: h.o, n: [] }); if (h.n && !g.n.includes(h.n)) g.n.push(h.n); });
    if (groups.length) map[orig] = groups.map(g => Object.assign({ c: g.c }, g.o ? { o: g.o } : {}, groups.length > 1 && g.n.length ? { n: g.n.join('／') } : {}));
    else report.unmatched.push(pref + orig);
  }
  areas.forEach((a, ai) => a.units.forEach((u, ui) => { if (!used.has(ai + ':' + ui)) report.unusedUnits.push(`${pref} ${u.name} [${a.court}] ← ${a.src.slice(0, 60)}`); }));
  data[pref] = map;
}
const outDir = path.join(root, 'site/data/court'); fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'courts.js'), `// 市区町村→家庭裁判所（本庁・支部）・家裁出張所（裁判所ウェブサイト「裁判所の管轄区域」の管轄区域表（${got}取得）をもとに作成）\n// c：家庭裁判所、o：家裁出張所、n：一部の区域だけが管轄となる場合の区域の説明\nwindow.__souzokuCourts(${JSON.stringify({ got, asof, p: data })});\n`);
fs.writeFileSync('/tmp/kan/report.json', JSON.stringify(report, null, 1));
console.log('prefs', Object.keys(data).length, 'unmatched', report.unmatched.length, 'unused', report.unusedUnits.length, 'rule-mismatch', report.ruleMismatch.length);
report.ruleMismatch.forEach(x => console.log('  ' + x));

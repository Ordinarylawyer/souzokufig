// 計算エンジンのテスト：時期別の相続人・法定相続分、代襲・数次相続・家督相続、具体的事情（入力値）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../site/js/engine/souzoku.js');
let n = 0, fail = 0;
function mk() {
  const st = { persons: [], events: [] }; let id = 0;
  const P = (name, birth, opts = {}) => { const pid = name; st.persons.push({ id: pid, name }); if (birth !== null) st.events.push({ id: 'e' + (++id), type: 'birth', child: pid, date: birth, father: opts.f, mother: opts.m, legit: opts.legit || 'auto', fetal: opts.fetal }); return pid; };
  const ev = (type, date, o) => st.events.push(Object.assign({ id: 'e' + (++id), type, date }, o));
  return { st, P, ev, die: (p, d, o = {}) => ev('death', d, Object.assign({ person: p }, o)), marry: (a, b, d) => ev('marriage', d, { a, b }), divorce: (a, b, d) => ev('divorce', d, { a, b }), adopt: (c, ps, d, sp) => ev('adoption', d, { child: c, parents: ps, special: !!sp }), rien: (c, ps, d) => ev('rien', d, { child: c, parents: ps }), houki: (p, dec, d) => ev('houki', d, { person: p, decedent: dec }), ninchi: (c, p, d) => ev('ninchi', d, { child: c, parent: p }) };
}
function check(label, est, expect) {
  n++;
  const got = Object.fromEntries(est.heirs.map(h => [h.id, h.share.toString()]));
  const ok = JSON.stringify(Object.keys(got).sort().map(k => [k, got[k]])) === JSON.stringify(Object.keys(expect).sort().map(k => [k, expect[k]]));
  if (!ok) { fail++; console.log('  NG  ', label, 'got', got, 'expect', expect, est.warnings, est.notes); } else console.log('  ok  ', label);
}
function checkFinal(label, res, expect) {
  n++;
  const got = Object.fromEntries(res.final.map(f => [f.id, f.share.toString()]));
  const ok = JSON.stringify(Object.keys(got).sort().map(k => [k, got[k]])) === JSON.stringify(Object.keys(expect).sort().map(k => [k, expect[k]]));
  if (!ok) { fail++; console.log('  NG  ', label, 'got', got, 'expect', expect); } else console.log('  ok  ', label);
}

// 1 現行：配偶者＋子2（一方非嫡出）
{ const t = mk(); const D = t.P('D', '1930-01-01'); const W = t.P('W', '1932-01-01'); t.marry(D, W, '1955-01-01');
  const A = t.P('A', '1956-01-01', { f: D, m: W }); const X = t.P('X', '1940-01-01'); const B = t.P('B', '1960-01-01', { f: D, m: X }); t.ninchi(B, D, '1960-02-01');
  t.die(D, '2020-01-01');
  check('現行 配偶者+嫡出子+非嫡出子', E.computeEstate(t.st, D), { W: '1/2', A: '1/4', B: '1/4' });
  t.st.events.find(e => e.type === 'death').date = '2005-01-01';
  check('平成17年 違憲決定の趣旨（同等）', E.computeEstate(t.st, D), { W: '1/2', A: '1/4', B: '1/4' });
  check('平成17年 確定済（1/2）', E.computeEstate(t.st, D, { illegit2001: 'half' }), { W: '1/2', A: '1/3', B: '1/6' });
  t.st.events.find(e => e.type === 'death').date = '1990-01-01';
  check('昭和55年法 非嫡出1/2', E.computeEstate(t.st, D), { W: '1/2', A: '1/3', B: '1/6' });
  t.st.events.find(e => e.type === 'death').date = '1970-01-01';
  check('昭和37年法 配偶者1/3', E.computeEstate(t.st, D), { W: '1/3', A: '4/9', B: '2/9' });
}
// 2 代襲・再代襲
{ const t = mk(); const D = t.P('D', '1930-01-01'); const A = t.P('A', '1955-01-01', { f: D }); const B = t.P('B', '1957-01-01', { f: D });
  const a1 = t.P('a1', '1980-01-01', { f: A }); const a2 = t.P('a2', '1982-01-01', { f: A }); const a2x = t.P('a2x', '2005-01-01', { f: a2 });
  t.die(A, '2000-01-01'); t.die(a2, '2010-01-01'); t.die(D, '2020-01-01');
  check('代襲・再代襲', E.computeEstate(t.st, D), { B: '1/2', a1: '1/4', a2x: '1/4' });
}
// 3 兄弟姉妹（半血・代襲）現行 vs 昭和50年（再代襲）
{ const t = mk(); const F = t.P('F', '1900-01-01'); const M = t.P('M', '1902-01-01'); const M2 = t.P('M2', '1905-01-01');
  t.marry(F, M, '1925-01-01'); const D = t.P('D', '1930-01-01', { f: F, m: M }); const S1 = t.P('S1', '1932-01-01', { f: F, m: M });
  t.divorce(F, M, '1935-01-01'); t.marry(F, M2, '1936-01-01'); const H = t.P('H', '1937-01-01', { f: F, m: M2 });
  const n1 = t.P('n1', '1955-01-01', { f: S1 }); const gn = t.P('gn', '1975-01-01', { f: n1 });
  t.die(F, '1960-01-01'); t.die(M, '1965-01-01'); t.die(M2, '1966-01-01');
  t.die(S1, '1968-01-01'); t.die(n1, '1972-01-01');
  const W = t.P('W', '1931-01-01'); t.marry(D, W, '1955-01-01');
  t.die(D, '2020-01-01');
  check('現行 配偶者+兄弟（甥代襲・再代襲なし）', E.computeEstate(t.st, D), { W: '3/4', H: '1/4' });
  t.st.events.find(e => e.type === 'death' && e.person === 'D').date = '1978-01-01';
  check('昭和37年法 兄弟の再代襲あり・半血1/2', E.computeEstate(t.st, D), { W: '2/3', gn: '2/9', H: '1/9' });
}
{ const t = mk(); const F = t.P('F', '1880-01-01'); const M = t.P('M', '1882-01-01'); t.marry(F, M, '1900-01-01');
  const D = t.P('D', '1905-01-01', { f: F, m: M }); const S1 = t.P('S1', '1907-01-01', { f: F, m: M }); const S2 = t.P('S2', '1909-01-01', { f: F, m: M }); const n0 = t.P('n0', '1930-01-01', { f: S1 });
  const W = t.P('W', '1906-01-01'); t.marry(D, W, '1930-01-01');
  t.die(F, '1940-01-01'); t.die(M, '1941-01-01'); t.die(S1, '1946-01-01'); t.die(D, '1947-08-01');
  check('応急措置法 兄弟の代襲なし', E.computeEstate(t.st, D), { W: '2/3', S2: '1/3' });
  t.st.events.find(e => e.type === 'death' && e.person === 'D').date = '1950-08-01';
  check('昭和22年法 兄弟の代襲あり', E.computeEstate(t.st, D), { W: '2/3', S2: '1/6', n0: '1/6' });
}
// 4 放棄 昭和37年前後（最判昭42.5.30）
{ const t = mk(); const D = t.P('D', '1900-01-01'); const W = t.P('W', '1905-01-01'); t.marry(D, W, '1925-01-01');
  const A = t.P('A', '1926-01-01', { f: D, m: W }); const B = t.P('B', '1928-01-01', { f: D, m: W }); const P = t.P('P', '1870-01-01');
  t.ev('birth', '1900-01-01', {}); // dummy
  t.st.events.find(e => e.child === 'D').mother = 'P';
  t.die(D, '1955-01-01'); t.houki(A, D, '1955-03-01');
  check('昭和22年法 子1人放棄→配偶者と他の子に按分', E.computeEstate(t.st, D), { W: '1/2', B: '1/2' });
  t.houki(B, D, '1955-03-01');
  check('昭和22年法 子全員放棄→配偶者単独', E.computeEstate(t.st, D), { W: '1' });
  t.st.events.find(e => e.type === 'death' && e.person === 'D').date = '1965-01-01';
  check('昭和37年法 子全員放棄→配偶者と直系尊属', E.computeEstate(t.st, D), { W: '1/2', P: '1/2' });
}
// 5 数次相続
{ const t = mk(); const D = t.P('D', '1940-01-01'); const W = t.P('W', '1942-01-01'); t.marry(D, W, '1965-01-01');
  const A = t.P('A', '1966-01-01', { f: D, m: W }); const B = t.P('B', '1968-01-01', { f: D, m: W });
  const Aw = t.P('Aw', '1968-01-01'); t.marry(A, Aw, '1995-01-01'); const ac = t.P('ac', '1996-01-01', { f: A, m: Aw });
  t.die(D, '2015-01-01'); t.die(A, '2018-01-01');
  const r = E.computeAll(t.st, D);
  checkFinal('数次相続', r, { W: '1/2', B: '1/4', Aw: '1/8', ac: '1/8' });
}
// 6 養子：縁組前の子は代襲しない（昭和37年以降）、離縁、特別養子
{ const t = mk(); const D = t.P('D', '1930-01-01'); const A = t.P('A', '1950-01-01'); const a0 = t.P('a0', '1972-01-01', { f: A });
  t.adopt(A, [D], '1975-01-01'); const a1 = t.P('a1', '1978-01-01', { f: A }); const C = t.P('C', '1955-01-01', { f: D });
  t.die(A, '2000-01-01'); t.die(D, '2020-01-01');
  check('養子の縁組前の子は代襲しない', E.computeEstate(t.st, D), { C: '1/2', a1: '1/2' });
  t.rien(A, [D], '1990-01-01');
  check('離縁後は相続人でない', E.computeEstate(t.st, D), { C: '1' });
  t.adopt(A, [D], '1995-01-01');
  check('再縁組（出戻り）：前縁組中の子は再縁組前の子なので代襲しない', E.computeEstate(t.st, D), { C: '1' });
}
{ const t = mk(); const BF = t.P('BF', '1950-01-01'); const K = t.P('K', '1990-01-01', { f: BF, legit: 'L' }); const AP = t.P('AP', '1960-01-01');
  t.adopt(K, [AP], '1993-01-01', true); t.die(BF, '2020-01-01');
  check('特別養子→実父の相続人でない', E.computeEstate(t.st, BF), {});
}
// 7 再婚（同一人との出戻り婚）
{ const t = mk(); const D = t.P('D', '1950-01-01'); const W = t.P('W', '1952-01-01');
  t.marry(D, W, '1975-01-01'); t.divorce(D, W, '1985-01-01'); t.marry(D, W, '1995-01-01'); const M = t.P('M', '1920-01-01'); t.st.events.find(e => e.child === 'D').mother = 'M';
  t.die(D, '2020-01-01');
  check('同一人と再婚→配偶者', E.computeEstate(t.st, D), { W: '2/3', M: '1/3' });
}
// 8 孫養子（二重資格）
{ const t = mk(); const D = t.P('D', '1930-01-01'); const A = t.P('A', '1955-01-01', { f: D }); const B = t.P('B', '1957-01-01', { f: D }); const g = t.P('g', '1980-01-01', { f: A });
  t.adopt(g, [D], '1990-01-01'); t.die(A, '2000-01-01'); t.die(D, '2020-01-01');
  check('孫養子（子＋代襲）', E.computeEstate(t.st, D), { B: '1/3', g: '2/3' });
}
// 9 同時死亡（現行は代襲）
{ const t = mk(); const D = t.P('D', '1930-01-01'); const A = t.P('A', '1955-01-01', { f: D }); const a = t.P('a', '1980-01-01', { f: A });
  t.die(A, '2020-01-01'); t.die(D, '2020-01-01');
  check('同時死亡→代襲', E.computeEstate(t.st, D), { a: '1' });
}
// 10 旧民法 遺産相続
{ const t = mk(); const D = t.P('D', '1880-01-01'); const W = t.P('W', '1885-01-01'); t.marry(D, W, '1905-01-01'); const A = t.P('A', '1906-01-01', { f: D, m: W }); const B = t.P('B', '1910-01-01', { m: 'X' }); t.ninchi(B, D, '1911-01-01');
  t.die(D, '1940-01-01');
  check('旧民法 遺産相続（庶子1/2、配偶者は相続人でない）', E.computeEstate(t.st, D), { A: '2/3', B: '1/3' });
}
// 11 数次相続：同一人が複数の遺産から承継し、その後死亡
{ const t = mk(); const D = t.P('D', '1930-01-01'); const W = t.P('W', '1932-01-01'); t.marry(D, W, '1955-01-01');
  const A = t.P('A', '1956-01-01', { f: D, m: W }); const B = t.P('B', '1958-01-01', { f: D, m: W }); const a = t.P('a', '1985-01-01', { f: A });
  t.die(D, '2000-01-01'); t.die(W, '2010-01-01'); t.die(A, '2020-01-01');
  checkFinal('数次相続の重畳', E.computeAll(t.st, D), { B: '1/2', a: '1/2' });
}
// 12 家督相続（970条・974条）
{ const t = mk(); const D = t.P('D', '1870-01-01'); t.st.persons.find(p=>p.id==='D').sex='M'; const W = t.P('W', '1875-01-01'); t.marry(D, W, '1895-01-01');
  const sx = (id, s) => { t.st.persons.find(p => p.id === id).sex = s; };
  const G = t.P('G', '1896-01-01', { f: D, m: W }); sx('G', 'F');
  const X = t.P('X', '1880-01-01'); const Sho = t.P('Sho', '1897-01-01', { f: D, m: X }); sx('Sho', 'M'); t.ninchi(Sho, D, '1897-02-01');
  const Son = t.P('Son', '1899-01-01', { f: D, m: W }); sx('Son', 'M');
  t.die(D, '1940-01-01', { koshu: true });
  check('家督：嫡出の男子', E.computeEstate(t.st, D), { Son: '1' });
  t.die(Son, '1930-01-01');
  const gd = t.P('gd', '1925-01-01', { f: Son }); sx('gd', 'F');
  check('家督：974条代襲（嫡出男子の子）', E.computeEstate(t.st, D), { gd: '1' });
  t.st.events = t.st.events.filter(e => e.child !== 'gd');
  check('家督：男の庶子が嫡出の女子に先んずる', E.computeEstate(t.st, D), { Sho: '1' });
}
// 13 具体的事情
{ const t = mk(); const D = t.P('D', '1940-01-01'); const W = t.P('W', '1942-01-01'); t.marry(D, W, '1965-01-01');
  const A = t.P('A', '1966-01-01', { f: D, m: W }); const B = t.P('B', '1968-01-01', { f: D, m: W }); const X = t.P('X', null);
  t.die(D, '2024-01-01');
  const run = adj => { t.st.adjust = { D: adj }; return E.computeAll(t.st, D, { concrete: true, today: '2026-12-04' }); };
  checkFinal('入力なし→法定相続分', run({}), { W: '1/2', A: '1/4', B: '1/4' });
  checkFinal('入力値を所与（包括遺贈・第三者）', run({ items: [{ person: 'W', share: '3/8' }, { person: 'A', share: '3/16' }, { person: 'B', share: '3/16' }, { person: 'X', share: '1/4', basis: 'hokatsu' }] }), { W: '3/8', A: '3/16', B: '3/16', X: '1/4' });
  checkFinal('遺産分割協議（W全部）', run({ items: [{ person: 'W', share: '全部', basis: 'kyogi' }] }), { W: '1' });
}
// 14 平成13年7月1日〜平成25年9月4日開始の相続：嫡出でない子の扱いを相続ごとに設定
{ const t = mk(); const F = t.P('F', '1940-01-01'); const W = t.P('W', '1942-01-01'); t.marry(F, W, '1965-01-01');
  const A = t.P('A', '1966-01-01', { f: F, m: W }); const X = t.P('X', '1945-01-01'); const B = t.P('B', '1970-01-01', { f: F, m: X }); t.ninchi(B, F, '1970-02-01');
  const a1 = t.P('a1', '1990-01-01', { f: A, legit: 'L' }); const Y = t.P('Y', '1968-01-01'); const a2 = t.P('a2', '1992-01-01', { f: A, m: Y }); t.ninchi(a2, A, '1992-02-01');
  t.die(W, '2000-01-01'); t.die(F, '2005-01-01'); t.die(A, '2008-01-01');
  checkFinal('相続ごとの設定（Fの相続は2分の1・Aの相続は同等）', E.computeAll(t.st, F, { illegit2001ByDec: { F: 'half' } }), { B: '1/3', a1: '1/3', a2: '1/3' });
  checkFinal('相続ごとの設定（既定はどちらも同等）', E.computeAll(t.st, F, {}), { B: '1/2', a1: '1/4', a2: '1/4' });
  checkFinal('相続ごとの設定（Aの相続だけ2分の1）', E.computeAll(t.st, F, { illegit2001ByDec: { A: 'half' } }), { B: '1/2', a1: '1/3', a2: '1/6' });
}
// 15 失踪宣告：死亡とみなされる日
{ const eq = (label, got, exp) => { n++; if (got !== exp) { fail++; console.log('  NG  ', label, got, exp); } else console.log('  ok  ', label); };
  eq('普通失踪：7年の期間満了時', E.deemedDeathDate('shisso', '2010-04-01', ''), '2017-04-01');
  eq('普通失踪：2月29日起算は応当日がないので2月28日', E.deemedDeathDate('shisso', '2012-02-29', ''), '2019-02-28');
  eq('特別失踪：昭和37年改正後の宣告は危難が去った時', E.deemedDeathDate('kinan', '1945-08-15', '1970-03-01'), '1945-08-15');
  eq('特別失踪：昭和37年改正前の宣告は3年の期間満了時', E.deemedDeathDate('kinan', '1945-08-15', '1955-03-01'), '1948-08-15');
  // 普通失踪で死亡とみなされた日が相続開始日（適用法令もその日で決まる）
  const t = mk(); const D = t.P('D', '1900-01-01'); const W = t.P('W', '1905-01-01'); t.marry(D, W, '1925-01-01'); const A = t.P('A', '1926-01-01', { f: D, m: W });
  t.die(D, E.deemedDeathDate('shisso', '1940-05-01', ''), { cause: 'shisso', base: '1940-05-01' });
  const est = E.computeEstate(t.st, D);
  eq('普通失踪：昭和22年5月1日に死亡とみなす→明治民法', est.period.key, 'P1');
  check('普通失踪：明治民法の遺産相続（直系卑属）', est, { A: '1' });
}
// 16 同じ日に3人以上が死亡：一部は同時死亡（同じ順番）、残りとは先後が判明（異なる順番）
{ const t = mk(); const D = t.P('D', '1950-01-01'); const W = t.P('W', '1952-01-01'); const Wx = t.P('Wx', '1948-01-01');
  const X = t.P('X', '1972-01-01', { m: W, f: Wx }); t.marry(Wx, W, '1971-01-01'); t.divorce(Wx, W, '1974-01-01'); t.marry(D, W, '1975-01-01');
  const A = t.P('A', '1976-01-01', { f: D, m: W }); const B = t.P('B', '1978-01-01', { f: D, m: W }); const a = t.P('a', '2005-01-01', { f: A, legit: 'L' });
  // D と A は同時死亡（順番1）、W はその後に死亡（順番2）
  t.die(D, '2020-06-01', { seq: 1 }); t.die(A, '2020-06-01', { seq: 1 }); t.die(W, '2020-06-01', { seq: 2 });
  checkFinal('同日死亡の順番：D・Aは同時、Wはその後（Wは相続人→数次相続）', E.computeAll(t.st, D), { B: '5/12', a: '5/12', X: '1/6' });
  // 順番を入れなければ3人とも同時死亡と推定（WはDの相続人にならない）
  t.st.events.filter(e => e.type === 'death').forEach(e => { delete e.seq; });
  checkFinal('同日死亡で時刻も順番もなし：3人とも同時死亡', E.computeAll(t.st, D), { B: '1/2', a: '1/2' });
}
// 16b 代襲原因：放棄は代襲原因でない、欠格・廃除は代襲原因、兄弟姉妹の廃除は無効、昭和37年改正前の相続開始後の欠格は警告
{ const kids = () => { const t = mk(); const A = t.P('A', '1940-01-01'); const B = t.P('B', '1965-01-01', { f: A }); t.P('C', '1990-01-01', { f: B }); t.P('X', '1967-01-01', { f: A }); t.die(A, '2020-01-01'); return t; };
  let t = kids(); t.houki('B', 'A', '2020-02-01'); check('子の相続放棄：代襲しない', E.computeEstate(t.st, 'A'), { X: '1' });
  t = kids(); t.ev('shikkaku', '2020-02-01', { person: 'B', decedent: 'A', kind: '欠格' }); check('子の欠格（相続開始後に生じたものを含む）：代襲する（887条2項）', E.computeEstate(t.st, 'A'), { C: '1/2', X: '1/2' });
  t = kids(); t.ev('shikkaku', '2019-02-01', { person: 'B', decedent: 'A', kind: '廃除' }); check('子の廃除：代襲する', E.computeEstate(t.st, 'A'), { C: '1/2', X: '1/2' });
  const sib = () => { const t = mk(); const G = t.P('G', '1900-01-01'); t.P('A', '1940-01-01', { f: G }); const S = t.P('S', '1942-01-01', { f: G }); t.P('N', '1970-01-01', { f: S }); t.P('Y', '1944-01-01', { f: G }); t.die(G, '1990-01-01'); t.die('A', '2020-01-01'); return t; };
  t = sib(); t.ev('shikkaku', '2019-01-01', { person: 'S', decedent: 'A', kind: '廃除' });
  let r = E.computeEstate(t.st, 'A'); check('兄弟姉妹の廃除：遺留分がないので考慮しない', r, { S: '1/2', Y: '1/2' });
  n++; if (!r.warnings.some(w => /廃除は考慮していません/.test(w))) { fail++; console.log('  NG   兄弟姉妹の廃除の警告がない'); } else console.log('  ok   兄弟姉妹の廃除の警告');
  t = sib(); t.ev('shikkaku', '2020-02-01', { person: 'S', decedent: 'A', kind: '欠格' }); check('兄弟姉妹の欠格：甥姪が代襲（889条2項）', E.computeEstate(t.st, 'A'), { N: '1/2', Y: '1/2' });
  t = mk(); const A = t.P('A', '1900-01-01'); const B = t.P('B', '1925-01-01', { f: A }); t.P('C', '1950-01-01', { f: B }); t.P('X', '1927-01-01', { f: A }); t.die(A, '1955-01-01');
  t.ev('shikkaku', '1955-06-01', { person: B, decedent: A, kind: '欠格' });
  r = E.computeEstate(t.st, 'A'); check('昭和22年法：相続開始後の欠格（代襲を認め、疑義を警告）', r, { C: '1/2', X: '1/2' });
  n++; if (!r.warnings.some(w => /相続開始後の日付/.test(w))) { fail++; console.log('  NG   相続開始後の欠格の警告がない'); } else console.log('  ok   相続開始後の欠格の警告');
}
// 16c 遺言の受遺者・相続させるとされた推定相続人が遺言者の死亡以前に死亡（994条1項、最判平成23年2月22日）
{ const base = () => { const t = mk(); const A = t.P('A', '1930-01-01'); const B = t.P('B', '1955-01-01', { f: A }); t.P('C', '1980-01-01', { f: B }); t.P('X', '1957-01-01', { f: A }); t.P('Z', '1950-01-01');
    t.die(B, '2015-01-01'); t.die(A, '2020-01-01'); return t; };
  const run = (t, items) => { t.st.adjust = { A: { items, notes: [] } }; return E.computeAll(t.st, 'A', { concrete: true, today: '2026-12-05' }); };
  let t = base();
  let r = run(t, [{ person: 'B', share: '全部', basis: 'shitei' }]);
  checkFinal('先に死亡した子に全部相続させる遺言（相続分の指定として扱う）：効力を生じず法定相続（代襲者Cも法定相続分で取得）', r, { C: '1/2', X: '1/2' });
  n++; if (!r.estates[0].concrete.steps.some(x => /平成23年2月22日/.test(x))) { fail++; console.log('  NG   平成23年判決の説明がない'); } else console.log('  ok   平成23年判決の説明');
  n++; if (!r.estates[0].concrete.warns.some(x => /が選ばれていません/.test(x))) { fail++; console.log('  NG   代襲意思の未選択の警告がない'); } else console.log('  ok   代襲意思の未選択の警告');
  t = base(); r = run(t, [{ person: 'B', share: '全部', basis: 'shitei', daishu: 'no' }]);
  checkFinal('代襲させる意思なし：効力を生じず法定相続', r, { C: '1/2', X: '1/2' });
  t = base(); r = run(t, [{ person: 'B', share: '全部', basis: 'shitei', daishu: 'yes' }]);
  checkFinal('代襲させる意思あり（特段の事情）：代襲者Cが承継', r, { C: '1' });
  { const t2 = base(); const r2 = run(t2, [{ person: 'B', share: '全部', basis: 'shitei', daishu: 'other', succ: 'X' }]);
    checkFinal('代襲者以外の者に承継させる意思あり：選んだ承継者（人物に登録した者）が承継', r2, { X: '1' });
    const r3 = run(base(), [{ person: 'B', share: '全部', basis: 'shitei', daishu: 'other' }]);
    n++; if (!r3.estates[0].concrete.warns.some(x => /承継する者が選ばれていません/.test(x))) { fail++; console.log('  NG   承継者未選択の警告がない'); } else console.log('  ok   承継者未選択の警告'); }
  n++; if (!r.estates[0].involved.has('B')) { fail++; console.log('  NG   被代襲者Bが説明図の対象にない'); } else console.log('  ok   被代襲者Bも説明図の対象');
  t = base(); t.P('C2', '1982-01-01', { f: 'B' }); r = run(t, [{ person: 'B', share: '1/2', basis: 'shitei', daishu: 'yes' }, { person: 'X', share: '1/2', basis: 'shitei', daishu: 'no' }]);
  checkFinal('代襲させる意思あり・代襲者2人：代襲相続の割合で分ける', r, { C: '1/4', C2: '1/4', X: '1/2' });
  { const t4 = base(); t4.die('Z', '2019-01-01'); const r4 = run(t4, [{ person: 'Z', share: '1/2', basis: 'hokatsu', special: '1', succ: 'X' }, { person: 'X', share: '1/4', basis: 'heir' }, { person: 'C', share: '1/4', basis: 'heir' }]);
    checkFinal('包括遺贈に別段の意思表示（995条ただし書）：選んだ者に帰属', r4, { X: '3/4', C: '1/4' }); }
  t = base(); t.die('Z', '2019-01-01'); r = run(t, [{ person: 'Z', share: '1/2', basis: 'hokatsu' }, { person: 'X', share: '1/4', basis: 'heir' }, { person: 'C', share: '1/4', basis: 'heir' }]);
  checkFinal('先に死亡した第三者への包括遺贈：効力を生じず相続人に帰属（994条1項・995条）', r, { X: '1/2', C: '1/2' });
  t = base(); r = run(t, [{ person: 'Z', share: '1/2', basis: 'hokatsu' }, { person: 'X', share: '1/4', basis: 'heir' }, { person: 'C', share: '1/4', basis: 'heir' }]);
  checkFinal('生存している受遺者への包括遺贈はそのまま', r, { Z: '1/2', X: '1/4', C: '1/4' });
  t = base(); t.st.persons.find(p => p.id === 'Z').third = true; t.ev('houki', '2020-03-01', { person: 'Z', decedent: 'A' }); r = run(t, [{ person: 'Z', share: '1/2', basis: 'hokatsu' }, { person: 'X', share: '1/4', basis: 'heir' }, { person: 'C', share: '1/4', basis: 'heir' }]);
  checkFinal('第三者が包括遺贈を放棄（家庭裁判所に申述）：効力を失い相続人に帰属（986条・990条・995条）', r, { X: '1/2', C: '1/2' });
}
// 17 再転相続：相続人Bが承認・放棄をしないで死亡し、Bの相続人（再転相続人）がAの相続を放棄
{ const base = () => { const t = mk(); const A = t.P('A', '1930-01-01'); const B = t.P('B', '1955-01-01', { f: A }); const X = t.P('X', '1957-01-01', { f: A }); const W = t.P('W', '1956-01-01'); t.marry(B, W, '1980-01-01');
    t.P('C1', '1982-01-01', { f: B, m: W }); t.P('C2', '1984-01-01', { f: B, m: W }); t.die(A, '2023-01-01'); t.die(B, '2023-02-01');
    t.saiten = (p) => t.ev('houki', '2023-03-01', { person: p, decedent: A, via: B }); return t; };
  let t = base(); checkFinal('再転相続 放棄なし（数次相続と同じ）', E.computeAll(t.st, 'A'), { W: '1/4', C1: '1/8', C2: '1/8', X: '1/2' });
  t = base(); t.saiten('C1');
  let r = E.computeAll(t.st, 'A'); checkFinal('再転相続人の一部だけが放棄：Bの他の相続人に帰属（要確認の警告）', r, { W: '1/3', C2: '1/6', X: '1/2' });
  n++; if (!r.estates[0].warnings.some(w => /再転相続人の一部/.test(w))) { fail++; console.log('  NG   一部放棄の警告がない'); } else console.log('  ok   一部放棄の警告');
  t = base(); ['C1', 'C2', 'W'].forEach(t.saiten);
  r = E.computeAll(t.st, 'A'); checkFinal('再転相続人の全員が放棄：BはAの相続人とならなかったものとみなす', r, { X: '1' });
  n++; if (!r.estates[0].excluded.some(x => x.id === 'B' && x.saiten)) { fail++; console.log('  NG   Bが再転相続人の放棄で除かれていない'); } else console.log('  ok   Bは再転相続人全員の放棄により除外');
  t = base(); t.houki('C1', 'B', '2023-03-01'); t.saiten('C1');
  r = E.computeAll(t.st, 'A'); checkFinal('Bの相続を放棄した者の再転相続人としての放棄（承継しない）', r, { W: '1/4', C2: '1/4', X: '1/2' });
  // Bが唯一の子：全員放棄で次順位（兄弟姉妹）へ
  t = mk(); const G = t.P('G', '1900-01-01'); const A2 = t.P('A', '1930-01-01', { f: G }); const Y = t.P('Y', '1932-01-01', { f: G }); const S = t.P('S', '1931-01-01'); t.marry(A2, S, '1954-01-01');
  const B2 = t.P('B', '1955-01-01', { f: A2, m: S }); const W2 = t.P('W', '1956-01-01'); t.marry(B2, W2, '1980-01-01'); t.die(G, '1990-01-01'); t.die(A2, '2023-01-01'); t.die(B2, '2023-02-01');
  t.ev('houki', '2023-03-01', { person: W2, decedent: A2, via: B2 }); t.ev('houki', '2023-03-01', { person: S, decedent: A2, via: B2 }); // Bの相続人は妻Wと母S
  checkFinal('唯一の子Bの再転相続人全員が放棄：配偶者と兄弟姉妹', E.computeAll(t.st, 'A'), { S: '3/4', Y: '1/4' });
  // 昭和37年改正前：放棄者の相続分は他の相続人に帰属
  t = mk(); const A3 = t.P('A', '1900-01-01'); const S3 = t.P('S', '1902-01-01'); t.marry(A3, S3, '1924-01-01'); const B3 = t.P('B', '1925-01-01', { f: A3, m: S3 }); t.P('X', '1927-01-01', { f: A3, m: S3 });
  const W3 = t.P('W', '1926-01-01'); t.marry(B3, W3, '1950-01-01'); t.die(A3, '1960-01-01'); t.die(B3, '1960-02-01');
  t.ev('houki', '1960-03-01', { person: W3, decedent: A3, via: B3 }); t.ev('houki', '1960-03-01', { person: S3, decedent: A3, via: B3 });
  checkFinal('昭和37年改正前：再転相続人全員の放棄でBの相続分は他の相続人に帰属', E.computeAll(t.st, 'A'), { S: '1/2', X: '1/2' });
  // Bが先に死亡 → 再転相続ではない（考慮しない）
  t = base(); t.st.events.find(e => e.type === 'death' && e.person === 'B').date = '2022-01-01'; t.saiten('W');
  r = E.computeAll(t.st, 'A'); checkFinal('Bが先に死亡：再転相続人としての放棄は考慮しない（代襲）', r, { C1: '1/4', C2: '1/4', X: '1/2' });
}
// 18 法定相続情報一覧図（戸籍の記載だけで判断：放棄・欠格は反映しない、廃除は反映する）
{ const base = () => { const t = mk(); const A = t.P('A', '1940-01-01'); const W = t.P('W', '1942-01-01'); t.marry(A, W, '1962-01-01');
    const B = t.P('B', '1965-01-01', { f: A, m: W }); t.P('C', '1990-01-01', { f: B }); t.P('X', '1967-01-01', { f: A, m: W }); t.die(A, '2020-01-01'); return t; };
  const ko = st => E.computeEstate(st, 'A', { kosekiOnly: true });
  let t = base(); t.houki('X', 'A', '2020-03-01');
  check('一覧図：相続放棄は反映しない（放棄者も記載）', ko(t.st), { W: '1/2', B: '1/4', X: '1/4' });
  t = base(); t.ev('shikkaku', '2020-02-01', { person: 'B', decedent: 'A', kind: '欠格' });
  check('一覧図：欠格は戸籍に記載されないので反映しない', ko(t.st), { W: '1/2', B: '1/4', X: '1/4' });
  t = base(); t.ev('shikkaku', '2019-02-01', { person: 'B', decedent: 'A', kind: '廃除' });
  check('一覧図：廃除は反映する（代襲者を記載）', ko(t.st), { W: '1/2', C: '1/4', X: '1/4' });
}
// 19 明治民法の隠居による家督相続（964条1号・757条）と、隠居者の死亡による遺産相続（992条）
{ const base = () => { const t = mk(); const A = t.P('A', '1870-01-01', { sex: 'M' }); const W = t.P('W', '1875-01-01', { sex: 'F' }); t.marry(A, W, '1895-01-01');
    t.P('B', '1900-01-01', { f: A, m: W, sex: 'F' }); t.P('C', '1903-01-01', { f: A, m: W, sex: 'M' }); t.P('D', '1906-01-01', { f: A, m: W, sex: 'M' });
    t.ev('inkyo', '1932-04-01', { person: A }); t.die(W, '1930-01-01'); t.die(A, '1941-05-05');
    t.st.persons.forEach(p => { p.sex = { A: 'M', W: 'F', B: 'F', C: 'M', D: 'M' }[p.id] || 'M'; }); return t; };
  let t = base();
  let r = E.computeAll(t.st, 'A@inkyo');
  check('隠居：隠居の日に家督相続が開始し、男子の年長者が家督相続人', r.estates[0], { C: '1' });
  n++; if (r.estates[0].T.date !== '1932-04-01' || !r.estates[0].inkyo || r.estates[0].decId !== 'A') { fail++; console.log('  NG   隠居による家督相続の開始日・識別'); } else console.log('  ok   隠居による家督相続の開始日は隠居の日');
  check('隠居者の死亡：家族の死亡として遺産相続（子が均分）', E.computeEstate(t.st, 'A', {}), { B: '1/3', C: '1/3', D: '1/3' });
  t = base(); t.ev('inkyo', '1932-04-01', { person: 'A', kadokuHeir: 'D' }); t.st.events = t.st.events.filter((e, i, a) => !(e.type === 'inkyo' && !e.kadokuHeir));
  check('隠居：家督相続人の手入力', E.computeEstate(t.st, 'A@inkyo', {}), { D: '1' });
  // 家督相続人Cがその後隠居 → Cの家督相続人Gへ
  t = base(); t.P('G', '1925-01-01', { f: 'C' }); t.st.persons.find(p => p.id === 'G').sex = 'M'; t.ev('inkyo', '1945-03-01', { person: 'C' });
  checkFinal('数次：家督相続人がその後に隠居すると、隠居による家督相続で家督相続人に移る', E.computeAll(t.st, 'A@inkyo'), { G: '1' });
  // 応急措置法施行後の隠居は計算しない
  t = base(); t.st.events.find(e => e.type === 'inkyo').date = '1948-01-01';
  r = E.computeEstate(t.st, 'A@inkyo', {});
  n++; if (r.heirs.length || !r.warnings.some(w => /応急措置法/.test(w))) { fail++; console.log('  NG   応急措置法施行後の隠居'); } else console.log('  ok   応急措置法施行後の隠居は計算しない');
}
console.log(`engine: ${n - fail} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* 相続関係説明図等メーカー 画面 */
(function () {
  'use strict';
  const E = window.SouzokuEngine;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => p + Math.random().toString(36).slice(2, 9);
  // アラート・確認（サンドボックス内でも動くようページ内ダイアログで実装）
  function notify(msg) {
    const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(notify._t); notify._t = setTimeout(() => { t.hidden = true; }, 4000);
  }
  function ask(msg) {
    return new Promise(res => {
      const d = document.getElementById('cdlg'); document.getElementById('cdlg-msg').textContent = msg;
      const done = v => { d.close(); res(v); };
      document.getElementById('cdlg-ok').onclick = e => { e.preventDefault(); done(true); };
      document.getElementById('cdlg-no').onclick = e => { e.preventDefault(); done(false); };
      d.showModal();
    });
  }

  // ===== 日付（和暦） =====
  const ERAS = [
    { n: '令和', a: 'R', from: '2019-05-01', base: 2018 },
    { n: '平成', a: 'H', from: '1989-01-08', base: 1988 },
    { n: '昭和', a: 'S', from: '1926-12-25', base: 1925 },
    { n: '大正', a: 'T', from: '1912-07-30', base: 1911 },
    { n: '明治', a: 'M', from: '1868-01-01', base: 1867 },
  ];
  function z2h(s) { return String(s || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[．／－ー]/g, m => ({ '．': '.', '／': '/', '－': '-', 'ー': '-' }[m])).trim(); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function validIso(y, m, d) { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; }
  function parseDate(str) {
    const s = z2h(str);
    if (!s) return '';
    let m = s.match(/^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/);
    if (m) { const y = +m[1], mo = +m[2], d = +m[3]; return validIso(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null; }
    m = s.match(/^(明治|大正|昭和|平成|令和|[MTSHRmtshr])\s*(元|\d{1,2})\s*[年.\-\/]\s*(\d{1,2})\s*[月.\-\/]\s*(\d{1,2})\s*日?$/);
    if (m) {
      const era = ERAS.find(e => e.n === m[1] || e.a === m[1].toUpperCase());
      const y = era.base + (m[2] === '元' ? 1 : +m[2]), mo = +m[3], d = +m[4];
      return validIso(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
    }
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) { const y = +m[1], mo = +m[2], d = +m[3]; return validIso(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null; }
    return null;
  }
  function wa(iso) {
    if (!iso) return '';
    const era = ERAS.find(e => iso >= e.from);
    const [y, m, d] = iso.split('-').map(Number);
    if (!era) return `${y}年${m}月${d}日`;
    const ey = y - era.base;
    return `${era.n}${ey === 1 ? '元' : ey}年${m}月${d}日`;
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  // ===== 状態 =====
  function emptyState() {
    return { version: 1, persons: [], events: [], rootId: null, opts: { baseDate: '', illegit2001: 'equal', illegitByDec: {} }, koseki: {}, adjust: {}, view: { resultMode: 'legal', adjDec: '', kosekiIc: false }, doc: { author: '', created: '' }, diagram: { showShare: true, calc: { '*': 'concrete' }, addr: true, honseki: false, frame: true, paper: 'auto', printMode: 'fit' }, ichiran: { dec: '', zoku: 'koseki', addr: true, honseki: true, applicant: '', authorAddr: '', selfAuthor: false } };
  }
  // 入力はメモリ上にだけ置く（ブラウザの保存領域は使わない）。続きは JSON で保存・読込
  let state = emptyState();
  migrateDiagram(state.diagram);
  state.adjust = state.adjust || {}; state.view = Object.assign({ resultMode: 'legal', adjDec: '' }, state.view || {});
  // 入力値はどこにも保存しない（JSON に保存で手元に残す）。変更があったことだけを覚えておき、JSON に保存しないままページを閉じようとしたら確認する
  let dirty = false;
  function save() { dirty = true; }
  window.addEventListener('beforeunload', e => {
    if (!dirty || !state.persons.length) return;
    // ブラウザが「このサイトを離れますか？」等の確認を出す（文言はブラウザが決めるので、ここでは指定できない）
    e.preventDefault(); e.returnValue = '';
  });
  // 隠居による家督相続は「人物ID@inkyo」で表す（同じ人物の死亡による相続と区別する）。P・nm はどちらでも人物を返す
  const P = id => state.persons.find(p => p.id === E.baseId(id));
  const nm = id => (P(id) || {}).name || '（未選択）';
  const birthEv = id => state.events.find(e => e.type === 'birth' && e.child === id);
  const deathEv = id => state.events.find(e => e.type === 'death' && e.person === id);
  // 後見・保佐・補助（人物の ward）
  const WARD_T = ['kouken', 'hosa', 'hojo', 'nini', 'mikou'];
  const WARD_L = { kouken: '成年被後見人', hosa: '被保佐人', hojo: '被補助人', nini: '任意後見契約の本人', mikou: '未成年被後見人' };
  const WARD_R = { kouken: '成年後見人', hosa: '保佐人', hojo: '補助人', nini: '任意後見人', mikou: '未成年後見人' };
  // 後見登記等の登記事項証明書が出るのは成年後見・保佐・補助・任意後見（未成年後見は未成年者の戸籍に記載される）
  const wardReg = w => !!w && w.type !== 'mikou';
  // 法人：名称に代表者を添える（「○○株式会社（代表者 代表取締役 甲野一郎）」）
  const corpRep = q => q && q.corp ? [q.repTitle, q.repName].filter(Boolean).join('　') : '';
  const corpDocTitle = (name, role) => `${name}${role ? `（${role}）` : ''}の代表者事項証明書（又は登記事項証明書）`;
  const wardDocTitle = id => `${nm(id)}の後見登記等の登記事項証明書（${WARD_L[(P(id) || {}).ward?.type] || '成年被後見人等'}として。法務局で取得）`;
  // 成年後見人等（人物から選んだ者か、直接入力した者）。法人なら代表者事項証明書が必要
  const wardRepOf = w => { if (!w) return null; const q = w.rep ? P(w.rep) : null; return q ? { name: q.name, corp: !!q.corp, repTitle: q.repTitle || '', repName: q.repName || '' } : { name: w.name || '', corp: !!w.corp, repTitle: w.repTitle || '', repName: w.repName || '' }; };
  // 基準日（申立日・作成日。ISO）の時点で死亡している者か（死亡の日が未入力でも死亡の事象があれば死亡とする）。書面の申立人・申出人等には選べない
  const deadOn = (id, iso) => { const d = deathEv(E.baseId(id)); return !!d && (!d.date || d.date <= iso); };
  const inkyoEv = id => state.events.find(e => e.type === 'inkyo' && e.person === E.baseId(id));
  // 相続の呼び名：死亡による相続は「亡○○」、隠居による家督相続は「○○（隠居）」
  const decLabel = k => E.isInkyoKey(k) ? `${nm(k)}（隠居）` : `亡${nm(k)}`;

  // ===== 郵便番号・管轄の家庭裁判所（同梱のデータをブラウザの中だけで使う。外部には送信しない） =====
  // 郵便番号データ：日本郵便株式会社「郵便番号データ」を加工（tools/build-zip.mjs）
  // 管轄：裁判所ウェブサイト「裁判所の管轄区域」の管轄区域表をもとに作成（tools/build-courts.mjs）
  const DATA_V = '2026-12-06';
  const ZD = { idx: null, pref: {}, courts: null, touki: null };
  window.__souzokuZipIndex = d => { ZD.idx = d; };
  window.__souzokuZip = (pc, d) => { ZD.pref[pc] = d; };
  window.__souzokuCourts = d => { ZD.courts = d; };
  window.__souzokuTouki = d => { ZD.touki = d; };
  const loadScript = src => new Promise((res, rej) => { const el = document.createElement('script'); el.src = src + '?v=' + DATA_V; el.onload = () => res(); el.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(el); });
  const zen2han = t => String(t || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[－‐―ー−]/g, '-');
  const normZip = v => { const d = zen2han(v).replace(/[^0-9]/g, ''); return d.length === 7 ? d : ''; };
  const fmtZip = z => z ? z.slice(0, 3) + '-' + z.slice(3) : '';
  const commonPrefix = a => a.reduce((p, x) => { let i = 0; while (i < p.length && p[i] === x[i]) i++; return p.slice(0, i); });
  async function zipIndex() { if (!ZD.idx) await loadScript('data/zip/index.js'); return ZD.idx; }
  async function zipPref(pc) { if (!ZD.pref[pc]) await loadScript(`data/zip/${pc}.js`); return ZD.pref[pc]; }
  async function zipToAddr(z) {
    try {
      const idx = await zipIndex(), out = [];
      for (const pc of idx.z[z.slice(0, 3)] || []) { const d = await zipPref(pc); d.r.forEach(r => { if (r[0] === z) { const a = d.p + d.c[r[1]] + r[2]; if (!out.includes(a)) out.push(a); } }); }
      return out;
    } catch (e) { notify('郵便番号データを読み込めません'); return []; }
  }
  // 住所を都道府県・市区町村・町域に分ける（郵便番号データの名称に当てはめる）
  async function parseAddr(a) {
    try {
      const idx = await zipIndex(); const t = zen2han(a).replace(/\s+/g, '');
      const pc = Object.keys(idx.p).find(k => t.startsWith(idx.p[k])); if (!pc) return null;
      const d = await zipPref(pc), rest = t.slice(idx.p[pc].length);
      const ci = d.c.map((c, i) => [c, i]).filter(([c]) => rest.startsWith(c)).sort((x, y) => y[0].length - x[0].length)[0];
      if (!ci) return { pc, pref: idx.p[pc], d };
      const rest2 = rest.slice(ci[0].length);
      const rows = d.r.filter(r => r[1] === ci[1]);
      const hit = rows.filter(r => r[2] && rest2.startsWith(zen2han(r[2]))).sort((x, y) => y[2].length - x[2].length);
      const best = hit.length ? hit.filter(r => r[2] === hit[0][2]) : rows.filter(r => !r[2]);
      return { pc, pref: idx.p[pc], city: ci[0], town: hit.length ? hit[0][2] : '', rows: best, d };
    } catch (e) { notify('郵便番号データを読み込めません'); return null; }
  }
  async function addrToZip(a) {
    const r = await parseAddr(a); if (!r || !r.city || !r.rows || !r.rows.length) return null;
    const zips = [...new Set(r.rows.map(x => x[0]))];
    return { zip: zips[0], many: zips.length > 1, addr: r.pref + r.city + r.town };
  }
  // 管轄の家庭裁判所の候補：[{ c: 家庭裁判所（本庁・支部）, o: 家裁出張所, n: 一部の区域のときの説明 }]
  async function courtsFor(addr, zip) {
    try {
      let pref = '', city = '';
      const z = normZip(zip);
      if (z) { const c = await zipToAddr(z); const r = c.length ? await parseAddr(c[0]) : null; if (r && r.city) { pref = r.pref; city = r.city; } }
      if (!city && addr) { const r = await parseAddr(addr); if (r && r.city) { pref = r.pref; city = r.city; } }
      if (!city) return { pref, city, list: [] };
      if (!ZD.courts) await loadScript('data/court/courts.js');
      return { pref, city, list: ((ZD.courts.p[pref] || {})[city]) || [], got: ZD.courts.got, asof: ZD.courts.asof[pref] || '' };
    } catch (e) { notify('管轄のデータを読み込めません'); return { list: [] }; }
  }

  // 管轄の登記所の候補（法務局及び地方法務局の支局及び出張所設置規則4条・別表第一、登記事務委任規則）
  // 返り値：{ pref, city, list: [{ name, b, sub, kind, note, sure }] }。町域で登記所が分かれる市町村は、住所の町域（郵便番号データの町域名）で判定する
  const KAN_N = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const kanNum = t => { if (/^[0-9]+$/.test(t)) return +t; let n = 0, c = 0; for (const ch of t) { if (ch === '十') { n += (c || 1) * 10; c = 0; } else c = KAN_N[ch] || 0; } return n + c; };
  async function toukiFor(addr, zip) {
    try {
      let r = addr ? await parseAddr(addr) : null;
      if ((!r || !r.city) && normZip(zip)) { const c = await zipToAddr(normZip(zip)); r = c.length ? await parseAddr(c[0]) : null; }
      if (!r || !r.city) return { pref: r ? r.pref : '', city: '', list: [] };
      if (!ZD.touki) await loadScript('data/touki/touki.js');
      const D = ZD.touki, ents = ((D.p[r.pref] || {})[r.city]) || [];
      const off = (e, note, sure) => { const [name, b, sub, kind] = D.o[e.o]; return { name, b, sub, kind, sure, note: [note, e.v !== undefined ? `登記事務委任規則により、${D.o[e.v][0]}の管轄区域のうちこの区域の登記事務を取り扱う` : ''].filter(Boolean).join('。') }; };
      const base = { pref: r.pref, city: r.city, src: D.src, got: D.got };
      if (ents.length <= 1) return Object.assign(base, { list: ents.map(e => off(e, '', true)) });
      // 町域で分かれる市町村
      const t = zen2han(addr || '').replace(/\s+/g, ''), i = t.indexOf(r.city), rest = (i >= 0 ? t.slice(i + r.city.length) : '').replace(/^(大字|字)/, '');
      let hit = null;
      for (const e of ents.filter(x => x.t)) {
        const names = Object.keys(e.t).sort((a, b) => b.length - a.length);
        let n = r.town ? names.find(x => r.town === x || /[町村]$/.test(x) && r.town.startsWith(x)) : null, sure = !!n;
        if (!n) { n = names.find(x => rest.startsWith(x)); sure = false; }
        if (!n) continue;
        const ch = e.t[n];
        if (ch) { const m = rest.slice(n.length).match(/^([0-9]+|[一二三四五六七八九十]+)(丁目|-|－|番)/); if (m && m[2] === '丁目' || m && /^[0-9]+$/.test(m[1])) { if (!ch.includes(kanNum(m[1]))) continue; } else sure = false; }
        hit = { e, n, sure }; break;
      }
      if (hit && hit.sure) return Object.assign(base, { list: [off(hit.e, `${r.city}の内 ${hit.n}${hit.e.t[hit.n] ? hit.e.t[hit.n].join('・') + '丁目' : ''}`, true)] });
      const ex = ents.filter(x => !x.t);
      if (!hit && r.town) return Object.assign(base, { list: ex.map(e => off(e, '', true)) });
      // 判定できない：候補を全部出す（当たりそうなものを先に）
      const all = (hit ? [hit.e, ...ents.filter(x => x !== hit.e)] : ents).map(e => off(e, e.t ? `${r.city}の内 ${Object.keys(e.t).slice(0, 6).join('、')}${Object.keys(e.t).length > 6 ? '等' : ''}の区域` : (e.x || ''), false));
      return Object.assign(base, { list: all });
    } catch (e) { notify('登記所のデータを読み込めません'); return { list: [] }; }
  }

  // ===== タブ =====
  let tab = 'input';
  function setTab(t) {
    tab = t; document.body.dataset.tab = t; setPageSize();
    $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $$('.pane').forEach(p => p.hidden = p.id !== 'pane-' + t);
    renderPane();
  }

  // ===== 計算（キャッシュ） =====
  function compute(mode) {
    if (!state.rootId || !P(state.rootId)) return null;
    try { return E.computeAll(state, state.rootId, { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {}, concrete: mode === 'concrete', today: today() }); }
    catch (e) { console.error(e); return { error: String(e) }; }
  }

  // 説明図の設定（旧形式の share：none/legal/concrete を、割合の表示の有無と相続ごとの計算方法に直す）
  function migrateDiagram(d) {
    if (!d) return;
    if (d.share !== undefined) {
      const sh = d.share === 'final' ? 'legal' : d.share;
      if (d.showShare === undefined) d.showShare = sh !== 'none';
      if (!d.calc) d.calc = sh === 'concrete' ? { '*': 'concrete' } : {};
      delete d.share;
    }
    if (d.showShare === undefined) d.showShare = true;
    if (!d.calc || typeof d.calc !== 'object') d.calc = {};
  }
  // その相続について具体的事情（取得割合・注記）が入力されているか
  function hasConcrete(decId) { const a = (state.adjust || {})[decId]; return !!a && ((a.items || []).some(x => x.person) || (a.notes || []).some(x => String(x || '').trim())); }
  function diagramCalcFor() {
    const d = state.diagram, out = {};
    state.persons.forEach(p => { const v = d.calc[p.id] || d.calc['*']; if (v === 'concrete' && hasConcrete(p.id)) out[p.id] = true; });
    return out;
  }
  // 最終の取得割合を、全員の分母をそろえて表示する関数を返す
  function commonFormatter(final) {
    const g = (a, b) => { while (b) { [a, b] = [b, a % b]; } return a; };
    const D = final.filter(f => !f.share.isZero()).reduce((L, f) => L / g(L, f.share.d) * f.share.d, 1n);
    const fmt = fr => fr.isZero() ? '0' : (D === 1n ? fr.toJa() : `${D}分の${fr.n * (D / fr.d)}`);
    fmt.D = D; return fmt;
  }
  // 計算方法（相続ごと）を設定する。説明図と相続人・相続分の画面で共通
  function setCalc(decId, v, ests) {
    const c = state.diagram.calc;
    if ('*' in c) { const all = c['*']; delete c['*']; (ests || []).forEach(e => { if (!(e.key in c)) c[e.key] = all; }); }
    c[decId] = v;
  }
  function calcLabel(res) {
    return res.estates.filter(e => !e.presumptive).map(e => `${decLabel(e.key)}：${e.concrete ? '具体的事情を考慮' : '法定相続'}`).join('、');
  }
  function computeDiagram() {
    if (!state.rootId || !P(state.rootId)) return null;
    try { return E.computeAll(state, state.rootId, { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {}, concreteFor: diagramCalcFor(), today: today() }); }
    catch (e) { console.error(e); return { error: String(e) }; }
  }

  // ===== 入力タブ =====
  const EV_LABEL = { birth: '出生', death: '死亡', marriage: '婚姻', divorce: '離婚', ninchi: '認知', adoption: '養子縁組', rien: '離縁', houki: '相続放棄', shikkaku: '欠格・廃除', inkyo: '隠居（明治民法）' };
  function personOptions(sel, allowEmpty = true, exclude) {
    const list = state.persons.slice().sort((a, b) => (birthEv(a.id)?.date || '9') < (birthEv(b.id)?.date || '9') ? -1 : 1);
    return (allowEmpty ? '<option value="">（なし）</option>' : '') + list.filter(p => p.id !== exclude).map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}${birthEv(p.id)?.date ? '（' + wa(birthEv(p.id).date) + '生）' : ''}</option>`).join('');
  }
  function evSummary(e) {
    switch (e.type) {
      case 'birth': return `${nm(e.child)} 出生` + (e.father || e.mother ? `（父 ${e.father ? nm(e.father) : '―'}・母 ${e.mother ? nm(e.mother) : '―'}${e.legit === 'N' ? '・嫡出でない子' : e.legit === 'L' ? '・嫡出子' : ''}）` : '') + (e.fetal ? '［胎児扱い］' : '');
      case 'death': return `${nm(e.person)} ${e.cause === 'shisso' || e.cause === 'kinan' ? '死亡とみなされる' : '死亡'}${E.DEATH_CAUSE_LABEL[e.cause] ? '（' + E.DEATH_CAUSE_LABEL[e.cause] + '）' : ''}${e.time ? ' ' + e.time : ''}${e.seq ? '（同日の順番 ' + e.seq + '）' : ''}${e.koshu ? '（戸主・家督相続人 ' + nm(e.kadokuHeir) + '）' : ''}`;
      case 'marriage': return `${nm(e.a)} と ${nm(e.b)} 婚姻`;
      case 'divorce': return `${nm(e.a)} と ${nm(e.b)} 離婚`;
      case 'ninchi': return `${nm(e.parent)} が ${nm(e.child)} を認知`;
      case 'adoption': return `${(e.parents || []).filter(Boolean).map(nm).join('・')} が ${nm(e.child)} と${e.special ? '特別' : ''}養子縁組`;
      case 'rien': return `${(e.parents || []).filter(Boolean).map(nm).join('・')} と ${nm(e.child)} 離縁`;
      case 'houki': if (P(e.person)?.third) return `${nm(e.person)} が 亡${nm(e.decedent)} の包括遺贈を放棄（家庭裁判所に申述）`; return `${nm(e.person)} が ${e.via ? `亡${nm(e.via)}の相続人（再転相続人）として ` : ''}亡${nm(e.decedent)} の相続を放棄`;
      case 'shikkaku': return `${nm(e.person)} が 亡${nm(e.decedent)} の相続につき${e.kind || '欠格・廃除'}`;
      case 'inkyo': return `${nm(e.person)} 隠居（家督相続開始${e.kadokuHeir ? '・家督相続人 ' + nm(e.kadokuHeir) : ''}）`;
    }
    return e.type;
  }
  function renderInput() {
    const iks = state.events.filter(e => e.type === 'inkyo' && P(e.person));
    $('#rootSel').innerHTML = '<option value="">（被相続人を選択）</option>' + personOptions(state.rootId, false)
      + (iks.length ? `<optgroup label="隠居による家督相続">${iks.map(e => `<option value="${esc(E.inkyoKey(e.person))}" ${E.inkyoKey(e.person) === state.rootId ? 'selected' : ''}>${esc(nm(e.person))}（${esc(wa(e.date))}隠居）</option>`).join('')}</optgroup>` : '');
    $('#rootSel').value = state.rootId || '';
    const root = P(state.rootId);
    const alive = root && !deathEv(root.id);
    $('#baseDateWrap').hidden = !alive;
    $('#baseDate').value = state.opts.baseDate ? wa(state.opts.baseDate) : '';
    // 人物
    const ps = state.persons.slice().sort((a, b) => (birthEv(a.id)?.date || '9') < (birthEv(b.id)?.date || '9') ? -1 : 1);
    $('#personList').innerHTML = ps.length ? ps.map(p => {
      const b = birthEv(p.id), d = deathEv(p.id);
      const sps = state.events.filter(e => e.type === 'marriage' && (e.a === p.id || e.b === p.id)).map(e => nm(e.a === p.id ? e.b : e.a));
      return `<div class="card ${p.id === E.baseId(state.rootId) ? 'root' : ''}">
        <div class="card-h"><b>${esc(p.name)}</b> <span class="muted">${p.sex === 'M' ? '男' : p.sex === 'F' ? '女' : ''}${p.zokugara ? ' ' + esc(p.zokugara) : ''}</span>${p.id === E.baseId(state.rootId) ? ' <span class="tag">被相続人</span>' : ''}${p.third ? ' <span class="tag">第三者</span>' : ''}</div>
        <div class="card-b">
          ${p.third ? `<div class="muted">親族関係のない第三者${p.corp ? `（法人${corpRep(p) ? '・代表者 ' + esc(corpRep(p)) : ''}）` : ''}</div>` : b && b.date ? `<div>出生 ${wa(b.date)}${b.father || b.mother ? `（父 ${esc(b.father ? nm(b.father) : '―')}／母 ${esc(b.mother ? nm(b.mother) : '―')}）` : ''}</div>` : '<div class="muted">出生日未入力</div>'}
          ${d && !p.third ? `<div>${d.cause === 'shisso' || d.cause === 'kinan' ? '死亡とみなされる日' : '死亡'} ${wa(d.date)}${d.time ? ' ' + esc(d.time) : ''}${d.seq ? '（同日の順番 ' + esc(d.seq) + '）' : ''}${E.DEATH_CAUSE_LABEL[d.cause] ? '（' + esc(E.DEATH_CAUSE_LABEL[d.cause]) + '）' : ''}</div>` : ''}
          ${sps.length && !p.third ? `<div>婚姻 ${sps.map(esc).join('、')}</div>` : ''}
          ${p.honseki && !p.third ? `<div class="muted">本籍 ${esc(p.honseki)}</div>` : ''}
          ${p.address ? `<div class="muted">住所 ${esc(p.address)}</div>` : ''}
        </div>
        <div class="card-a">
          <button data-act="edit" data-id="${esc(p.id)}">編集</button>
          ${p.third ? '' : `<button data-act="child" data-id="${esc(p.id)}">＋子</button>
          <button data-act="spouse" data-id="${esc(p.id)}">＋配偶者</button>
          <button data-act="parent" data-id="${esc(p.id)}">＋父母</button>
          <button data-act="ev" data-id="${esc(p.id)}">＋事象</button>`}${p.third && hokatsuOf(p.id).length ? `<button data-act="ev" data-id="${esc(p.id)}">＋包括遺贈の放棄</button>` : ''}
        </div></div>`;
    }).join('') : '<p class="muted">人物がまだ登録されていません。「人物を追加」から被相続人を登録するか、「データ」タブでサンプルを読み込んでください。</p>';
    // 事象
    const evs = state.events.slice().sort((a, b) => (a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : 0);
    $('#eventList').innerHTML = evs.length ? `<table class="tbl"><thead><tr><th>年月日</th><th>種別</th><th>内容</th><th></th></tr></thead><tbody>` + evs.map(e => `<tr>
      <td class="nowrap">${e.date ? wa(e.date) : '<span class="warn-t">日付なし</span>'}</td><td class="nowrap">${esc(EV_LABEL[e.type] || e.type)}</td><td>${esc(evSummary(e))}</td>
      <td class="nowrap"><button class="sm" data-act="editEv" data-id="${esc(e.id)}">編集</button></td></tr>`).join('') + '</tbody></table>' : '<p class="muted">事象がありません。</p>';
  }

  // ===== 人物ダイアログ =====
  let pdlg = null; // {id, mode, rel}
  function openPerson(id, mode, rel) {
    pdlg = { id, mode, rel };
    const p = id ? P(id) : { name: '', sex: '', zokugara: '', honseki: '', address: '', toukiAddress: '', honsekiHist: '', note: '' };
    const w = (p && p.ward) || {};
    const b = id ? birthEv(id) : null, d = id ? deathEv(id) : null;
    let father = b?.father || '', mother = b?.mother || '';
    let title = id ? `${esc(p.name)} を編集` : '人物を追加';
    let relHtml = '';
    if (mode === 'child') {
      const par = P(rel);
      const sp = E.makeFacts(state).spouseAt(rel, today());
      if (par.sex === 'F') { mother = rel; father = sp || ''; } else { father = rel; mother = sp || ''; }
      title = `${esc(par.name)} の子を追加`;
    } else if (mode === 'spouse') {
      title = `${esc(P(rel).name)} の配偶者を追加`;
      relHtml = `<label>婚姻日<input id="f-mdate" placeholder="例 S30.4.1 / 1955-04-01"></label><small class="hint" id="h-mdate"></small>`;
    } else if (mode === 'parent') {
      title = `${esc(P(rel).name)} の父母を追加`;
      relHtml = `<label>続柄<select id="f-prole"><option value="father">父</option><option value="mother">母</option><option value="adopt">養親（養子縁組）</option></select></label>
        <label>（養親の場合）縁組日<input id="f-adate" placeholder="例 H2.3.1"></label>`;
    }
    $('#pdlg-title').innerHTML = title;
    $('#pdlg-body').innerHTML = `
      <div class="grid2">
        <label><span id="f-nameLabel">氏名</span><input id="f-name" value="${esc(p.name)}" required></label>
        <label>フリガナ（任意）<input id="f-kana" value="${esc(p.kana || '')}" placeholder="例：コウノ　タロウ"></label>
        <label>性別（任意）<select id="f-sex"><option value="">―</option><option value="M" ${p.sex === 'M' ? 'selected' : ''}>男</option><option value="F" ${p.sex === 'F' ? 'selected' : ''}>女</option></select></label>
        <label>続柄の表示（任意）<input id="f-zoku" value="${esc(p.zokugara)}" placeholder="長男・二女・養子 等"></label>
        <label class="chk"><input type="checkbox" id="f-third" ${p.third ? 'checked' : ''}> 親族関係のない第三者（受遺者・譲受人。法人可）</label>
        <label class="chk" id="f-corpWrap"><input type="checkbox" id="f-corp" ${p.corp ? 'checked' : ''}> 法人</label>
        <div id="f-corpFields" class="grid2 span-all"><label>代表者の資格<input id="f-rtitle" value="${esc(p.repTitle || '')}" placeholder="例：代表取締役・理事長"></label><label>代表者の氏名<input id="f-rname" value="${esc(p.repName || '')}"></label><small class="hint span-all">法人が受遺者等として手続に関わるときは、代表者事項証明書（又は登記事項証明書）を必要書類に加えます。</small></div>
      </div><small class="hint">性別は続柄の自動表示（夫・妻・父・母等）と、昭和22年5月2日以前の家督相続の判定にのみ使います。</small>
      ${relHtml}
      <fieldset id="fs-birth"><legend>出生</legend><div class="grid2">
        <label>出生日<input id="f-bdate" value="${esc(b?.date ? wa(b.date) : '')}" placeholder="例 昭和5年3月1日 / S5.3.1"></label><small class="hint" id="h-bdate"></small>
        <label>父<select id="f-father">${personOptions(father, true, id)}</select></label>
        <label>母<select id="f-mother">${personOptions(mother, true, id)}</select></label>
        <label>嫡出の別<select id="f-legit">
          <option value="auto" ${!b || b.legit === 'auto' || !b.legit ? 'selected' : ''}>自動（父母の婚姻・認知から判定）</option>
          <option value="L" ${b?.legit === 'L' ? 'selected' : ''}>嫡出子</option>
          <option value="N" ${b?.legit === 'N' ? 'selected' : ''}>嫡出でない子</option></select></label>
        <label class="chk"><input type="checkbox" id="f-fetal" ${b?.fetal ? 'checked' : ''}> 相続開始時に胎児（886条）</label>
      </div><small class="hint">父母の一方のみ入力した場合は嫡出子として扱います。父母が婚姻していない場合、父は「認知」の事象（又は嫡出の別）で親子関係が生じます。</small></fieldset>
      <fieldset id="fs-death"><legend>死亡</legend><div class="grid2">
        <label>死亡の原因<select id="f-dcause">
          <option value="normal" ${!d?.cause || d?.cause === 'normal' ? 'selected' : ''}>死亡</option>
          <option value="nintei" ${d?.cause === 'nintei' ? 'selected' : ''}>認定死亡（戸籍法89条）</option>
          <option value="shisso" ${d?.cause === 'shisso' ? 'selected' : ''}>失踪宣告（普通失踪・民法30条1項）</option>
          <option value="kinan" ${d?.cause === 'kinan' ? 'selected' : ''}>失踪宣告（特別失踪・民法30条2項）</option></select></label>
        <span></span>
      </div>
      <div id="shissoWrap" class="grid2">
        <label><span id="f-dbaseLabel">起算日</span><input id="f-dbase" value="${esc(d?.base ? wa(d.base) : '')}"></label><small class="hint" id="h-dbase"></small>
        <label>失踪宣告の審判が確定した日（任意）<input id="f-ddecree" value="${esc(d?.decree ? wa(d.decree) : '')}"></label><small class="hint" id="h-ddecree"></small>
        <small class="hint span-all" id="f-dcalc"></small>
      </div>
      <div class="grid2">
        <label><span id="f-ddateLabel">死亡日</span><input id="f-ddate" value="${esc(d?.date ? wa(d.date) : '')}" placeholder="生存中は空欄"></label><small class="hint" id="h-ddate"></small>
        <label>時刻（同日死亡の先後）<input id="f-dtime" type="time" value="${esc(d?.time || '')}"></label>
        <label>同日の死亡の順番（時刻が不明なとき）<input id="f-dseq" type="number" min="1" max="99" step="1" value="${esc(d?.seq || '')}" placeholder="1, 2, 3 …"></label>
        <small class="hint">同じ日に死亡した人の間で先後が分かるときに 1, 2, 3 … と入れます。同時に死亡した（先後不明の）人には同じ番号を入れます。</small>
      </div>
      <div id="koshuWrap" class="grid2">
        <label class="chk"><input type="checkbox" id="f-koshu" ${d?.koshu ? 'checked' : ''}> 戸主として死亡（家督相続）</label>
        <label>家督相続人（空欄なら自動判定）<select id="f-kadoku">${personOptions(d?.kadokuHeir || '', true, id)}</select></label>
        <small class="hint span-all">昭和22年5月2日以前の死亡のみ。家督相続人を空欄にすると明治民法970条・974条により第一種法定家督相続人を自動判定します（直系卑属の性別の入力が必要）。</small>
      </div><small class="hint">同日に死亡した人どうしは、双方に時刻があれば時刻で、双方に順番があれば順番で先後を決めます。どちらもないときは同時に死亡したものと推定します（32条の2）。</small></fieldset>
      <fieldset><legend>本籍・住所</legend>
        <label id="f-honsekiWrap">本籍（最後の本籍）<input id="f-honseki" value="${esc(p.honseki)}"></label>
        <div class="row zip-row"><label>郵便番号（任意）<input id="f-zip" value="${esc(p.zip || '')}" size="9" inputmode="numeric" placeholder="例：530-0047"></label><button type="button" id="f-zip2addr">郵便番号から住所</button><button type="button" id="f-addr2zip">住所から郵便番号</button></div>
        <div id="f-zipmsg" class="hint"></div>
        <label><span id="f-addrLabel">住所（死亡者は最後の住所）</span><input id="f-addr" value="${esc(p.address)}"></label>
        <label>電話番号（任意）<input id="f-tel" value="${esc(p.tel || '')}" inputmode="tel"></label>
        <label>登記簿上の住所（任意）<input id="f-touki" value="${esc(p.toukiAddress)}"></label>
        <label id="f-histWrap">本籍の変遷・戸籍の所在（任意、1行1件）<textarea id="f-hist" rows="3" placeholder="例：大阪市北区○○町1番 筆頭者 甲野一郎（改製原戸籍）">${esc(p.honsekiHist)}</textarea></label>
        <label>メモ<input id="f-note" value="${esc(p.note)}"></label>
      </fieldset>
      <fieldset id="fs-ward"><legend>後見・保佐・補助・任意後見（任意）</legend>
        <label>後見等<select id="f-ward">${[['', 'なし'], ['kouken', '成年後見（成年被後見人）'], ['hosa', '保佐（被保佐人）'], ['hojo', '補助（被補助人）'], ['nini', '任意後見（任意後見監督人が選任されたもの）'], ['mikou', '未成年後見（未成年被後見人）']].map(([v, l]) => `<option value="${esc(v)}" ${v === (w.type || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <div id="f-wardWrap" class="grid2">
          <label class="span-all"><span id="f-wrepLabel">成年後見人等</span><select id="f-wrep">${personOptions(w.rep || '', true, id).replace('（なし）', '（人物に登録していない者は下に入力）')}</select></label>
          <label>氏名（人物に登録していないとき）<input id="f-wname" value="${esc(w.name || '')}" placeholder="例：弁護士 丁野一郎"></label>
          <label>フリガナ<input id="f-wkana" value="${esc(w.kana || '')}"></label>
          <label>郵便番号<input id="f-wzip" value="${esc(w.zip || '')}" size="9" inputmode="numeric"></label>
          <label>電話番号<input id="f-wtel" value="${esc(w.tel || '')}" inputmode="tel"></label>
          <label class="span-all">住所（法人は主たる事務所の所在地）<input id="f-waddr" value="${esc(w.address || '')}"></label>
          <label>選任日（任意。審判の確定日等）<input id="f-wsince" value="${esc(w.since ? wa(w.since) : '')}" placeholder="例：令和8年10月15日"></label><small class="hint">未成年者・成年被後見人の相続の放棄では、熟慮期間を法定代理人が相続の開始を知った時から起算するので（民法917条）、選任日が被相続人の死亡より後なら、相続放棄申述書の「相続の開始を知った日」の既定値にします。</small>
          <label class="chk span-all"><input type="checkbox" id="f-wcorp" ${w.corp ? 'checked' : ''}> 成年後見人等は法人（人物に登録していないとき）</label>
          <label>代表者の資格<input id="f-wrtitle" value="${esc(w.repTitle || '')}" placeholder="例：理事長"></label><label>代表者の氏名<input id="f-wrname" value="${esc(w.repName || '')}"></label>
          <label class="chk span-all" id="f-wdairiWrap"><input type="checkbox" id="f-wdairi" ${w.dairi ? 'checked' : ''}> <span id="f-wdairiLabel">相続の承認・放棄等について代理権を付与する旨の審判がある（民法876条の4第1項・876条の9第1項）</span></label>
          <small class="hint span-all">任意後見人は、任意後見監督人が選任された後における任意後見契約の受任者で（任意後見契約に関する法律2条4号）、契約で付与された代理権の範囲で代理します。成年後見人等が法人のときは、その代表者事項証明書を必要書類に加えます。成年被後見人の法律行為は成年後見人が代表します（民法859条1項）。被保佐人が相続の承認・放棄をするには保佐人の同意が必要です（民法13条1項6号）。被補助人は、補助人の同意を要する旨の審判（民法17条1項）があればその同意が必要です。代理権を付与する旨の審判があれば、保佐人・補助人が代理して申述等をします。後見等があると、必要書類一覧にこの人の後見登記等の登記事項証明書（後見登記等に関する法律10条1項）を加えます。</small>
        </div>
      </fieldset>`;
    const live = (inp, hint) => { const f = () => { const v = $(inp).value; const r = parseDate(v); $(hint).textContent = !v ? '' : r ? '→ ' + wa(r) + '（' + r + '）' : '日付を読み取れません'; $(hint).className = 'hint' + (v && !r ? ' warn-t' : ''); }; $(inp).addEventListener('input', f); f(); };
    live('#f-bdate', '#h-bdate'); live('#f-ddate', '#h-ddate'); live('#f-dbase', '#h-dbase'); live('#f-ddecree', '#h-ddecree');
    // 郵便番号⇄住所（同梱の郵便番号データを使い、ブラウザの中だけで調べる）
    const zmsg = (t, warn) => { $('#f-zipmsg').textContent = t; $('#f-zipmsg').className = 'hint' + (warn ? ' warn-t' : ''); };
    $('#f-zip2addr').onclick = async () => {
      const z = normZip($('#f-zip').value); if (!z) { zmsg('郵便番号を7桁で入力してください。', true); return; }
      $('#f-zip').value = fmtZip(z);
      const c = await zipToAddr(z);
      if (!c.length) { zmsg('この郵便番号は見つかりません。', true); return; }
      const cur = $('#f-addr').value.trim();
      const pickAddr = a => { if (!cur || !cur.startsWith(a)) $('#f-addr').value = a + (cur && !cur.startsWith(a) ? '' : cur.slice(a.length)); zmsg(`${a}（番地以下を続けて入力してください）`); };
      if (c.length === 1) pickAddr(c[0]);
      else { zmsg(`候補が${c.length}件あります：${c.slice(0, 8).join('／')}${c.length > 8 ? ' …' : ''}。町域を確かめて住所を入力してください。`); if (!cur) $('#f-addr').value = commonPrefix(c); }
    };
    $('#f-addr2zip').onclick = async () => {
      const r = await addrToZip($('#f-addr').value.trim());
      if (!r) { zmsg('住所から郵便番号を特定できません（都道府県名から入力してください）。', true); return; }
      $('#f-zip').value = fmtZip(r.zip); zmsg(`${fmtZip(r.zip)}：${r.addr}${r.many ? '（候補が複数あります。番地等により異なることがあるので確認してください）' : ''}`, r.many);
    };
    const kt = () => { const r = parseDate($('#f-ddate').value); $('#koshuWrap').hidden = !(r && r < '1947-05-03'); };
    // 失踪宣告：起算日（と宣告の日）から死亡とみなされる日を計算して死亡日の欄に入れる
    const sc = () => {
      const c = $('#f-dcause').value, sh = c === 'shisso' || c === 'kinan';
      $('#shissoWrap').hidden = !sh;
      $('#f-dbaseLabel').textContent = c === 'kinan' ? '危難が去った日（戦争が止んだ日・船舶が沈没した日等）' : '生死が明らかでなくなった日（最後の音信の日）';
      $('#f-ddateLabel').textContent = sh ? '死亡とみなされる日' : c === 'nintei' ? '死亡日（戸籍に記載された日）' : '死亡日';
      if (sh) {
        const base = parseDate($('#f-dbase').value), dec = parseDate($('#f-ddecree').value);
        const dd = base ? E.deemedDeathDate(c, base, dec || '') : null;
        if (dd) { $('#f-ddate').value = wa(dd); $('#f-ddate').dispatchEvent(new Event('input')); }
        $('#f-dcalc').textContent = dd ? (c === 'shisso' ? `7年の期間が満了した時に死亡とみなされます（民法31条）：${wa(dd)}` : (dec && dec < '1962-07-01') ? `昭和37年改正前の宣告：危難が去った後3年の期間満了時に死亡とみなされます（明治民法31条）：${wa(dd)}` : `危難が去った時に死亡とみなされます（民法31条）：${wa(dd)}。昭和37年7月1日前の宣告なら、宣告の日を入れると改正前の規定（3年の期間満了時）で計算します。`) : '起算日を入れると、死亡とみなされる日を計算します。';
      }
      kt();
    };
    ['#f-dcause', '#f-dbase', '#f-ddecree'].forEach(q => $(q).addEventListener(q === '#f-dcause' ? 'change' : 'input', sc));
    $('#f-ddate').addEventListener('input', kt); sc(); if ($('#f-mdate')) live('#f-mdate', '#h-mdate');
    const wt = () => { const t = $('#f-ward').value; $('#f-wardWrap').hidden = !t; $('#f-wrepLabel').textContent = WARD_R[t] || '成年後見人'; $('#f-wdairiWrap').hidden = t === 'kouken' || t === 'mikou'; $('#f-wdairiLabel').textContent = t === 'nini' ? '任意後見契約の代理権目録に相続の承認・放棄等（家庭裁判所への申述・申立てを含む）が含まれる' : '相続の承認・放棄等について代理権を付与する旨の審判がある（民法876条の4第1項・876条の9第1項）'; };
    $('#f-ward').onchange = wt; wt();
    // 親族関係のない第三者：出生・死亡・本籍は関係しないので隠す。法人なら代表者の資格・氏名を入力する
    const tt = () => { const th = $('#f-third').checked, co = th && $('#f-corp').checked; ['#fs-birth', '#fs-death', '#f-honsekiWrap', '#f-histWrap'].forEach(q => { const e = $(q); if (e) e.hidden = th; }); $('#f-corpWrap').hidden = !th; $('#f-corpFields').hidden = !co; $('#fs-ward').hidden = co; $('#f-nameLabel').textContent = co ? '名称' : '氏名'; $('#f-addrLabel').textContent = co ? '主たる事務所（本店）の所在地' : '住所（死亡者は最後の住所）'; };
    $('#f-third').onchange = tt; $('#f-corp').onchange = tt; tt();
    $('#pdlg-del').hidden = !id;
    $('#pdlg').showModal();
  }
  function savePerson() {
    const name = $('#f-name').value.trim();
    if (!name) { notify('氏名を入力してください'); return false; }
    const bdate = parseDate($('#f-bdate').value), ddate = parseDate($('#f-ddate').value);
    const dcause = $('#f-dcause').value, dbase = parseDate($('#f-dbase').value), ddecree = parseDate($('#f-ddecree').value);
    if (bdate === null || ddate === null || dbase === null || ddecree === null) { notify('日付を読み取れません'); return false; }
    let id = pdlg.id, p;
    if (!id) { id = uid('p'); p = { id }; state.persons.push(p); } else p = P(id);
    Object.assign(p, { name, kana: $('#f-kana').value.trim(), zip: normZip($('#f-zip').value) ? fmtZip(normZip($('#f-zip').value)) : $('#f-zip').value.trim(), tel: $('#f-tel').value.trim(), third: $('#f-third').checked, corp: $('#f-third').checked && $('#f-corp').checked, repTitle: $('#f-third').checked && $('#f-corp').checked ? $('#f-rtitle').value.trim() : '', repName: $('#f-third').checked && $('#f-corp').checked ? $('#f-rname').value.trim() : '', sex: $('#f-sex').value, zokugara: $('#f-zoku').value.trim(), honseki: $('#f-honseki').value.trim(), address: $('#f-addr').value.trim(), toukiAddress: $('#f-touki').value.trim(), honsekiHist: $('#f-hist').value, note: $('#f-note').value.trim() });
    const wty = p.corp ? '' : $('#f-ward').value;
    if (wty) p.ward = { type: wty, rep: $('#f-wrep').value || '', name: $('#f-wname').value.trim(), kana: $('#f-wkana').value.trim(), zip: normZip($('#f-wzip').value) ? fmtZip(normZip($('#f-wzip').value)) : $('#f-wzip').value.trim(), tel: $('#f-wtel').value.trim(), address: $('#f-waddr').value.trim(), since: parseDate($('#f-wsince').value) || '', corp: $('#f-wcorp').checked, repTitle: $('#f-wcorp').checked ? $('#f-wrtitle').value.trim() : '', repName: $('#f-wcorp').checked ? $('#f-wrname').value.trim() : '', dairi: wty !== 'kouken' && wty !== 'mikou' && $('#f-wdairi').checked };
    else delete p.ward;
    // 出生
    let b = birthEv(id);
    const bf = { date: bdate || '', father: $('#f-father').value || '', mother: $('#f-mother').value || '', legit: $('#f-legit').value, fetal: $('#f-fetal').checked };
    if (pdlg.mode === 'parent') {
      const role = $('#f-prole').value; const cb = birthEv(pdlg.rel) || (() => { const e = { id: uid('e'), type: 'birth', child: pdlg.rel, date: '', father: '', mother: '', legit: 'auto' }; state.events.push(e); return e; })();
      if (role === 'father') { cb.father = id; if (!p.sex) p.sex = 'M'; }
      else if (role === 'mother') { cb.mother = id; if (!p.sex) p.sex = 'F'; }
      else { const ad = parseDate($('#f-adate').value); state.events.push({ id: uid('e'), type: 'adoption', date: ad || '', child: pdlg.rel, parents: [id], special: false }); }
    }
    if (b) Object.assign(b, bf); else if (bf.date || bf.father || bf.mother) state.events.push(Object.assign({ id: uid('e'), type: 'birth', child: id }, bf));
    // 死亡
    let d = deathEv(id);
    if (ddate) {
      const kadokuEra = ddate < '1947-05-03'; // 応急措置法7条1項：同法施行（昭和22年5月3日）後は家督相続の規定を適用しない
      const sh = dcause === 'shisso' || dcause === 'kinan';
      const seqv = parseInt($('#f-dseq').value, 10);
      const df = { date: ddate, time: $('#f-dtime').value || '', seq: seqv >= 1 && seqv <= 99 ? seqv : '', cause: dcause, base: sh ? (dbase || '') : '', decree: sh ? (ddecree || '') : '', koshu: kadokuEra && $('#f-koshu').checked, kadokuHeir: kadokuEra ? ($('#f-kadoku').value || '') : '' };
      if (d) Object.assign(d, df); else state.events.push(Object.assign({ id: uid('e'), type: 'death', person: id }, df));
    } else if (d) state.events = state.events.filter(e => e !== d);
    if (pdlg.mode === 'spouse') {
      const md = parseDate($('#f-mdate').value);
      state.events.push({ id: uid('e'), type: 'marriage', date: md || '', a: pdlg.rel, b: id });
    }
    if (!state.rootId) state.rootId = id;
    save(); return true;
  }
  async function deletePerson(id) {
    if (!(await ask(`${nm(id)} と関係する事象を削除しますか？`))) return;
    state.persons = state.persons.filter(p => p.id !== id);
    state.events = state.events.filter(e => ![e.child, e.person, e.a, e.b, e.decedent].includes(id) && !(e.parents || []).includes(id));
    state.events.forEach(e => { if (e.father === id) e.father = ''; if (e.mother === id) e.mother = ''; if (e.kadokuHeir === id) e.kadokuHeir = ''; });
    if (E.baseId(state.rootId) === id) state.rootId = null;
    save();
  }

  // ===== 事象ダイアログ =====
  let edlg = null;
  // 第三者 id を包括受遺者とする遺言者（具体的事情タブで包括遺贈として入力したもの）。包括受遺者は相続人と同一の権利義務を有し（民法990条）、
  // 包括遺贈の放棄は相続の放棄と同じく家庭裁判所への申述による（938条）と解されているので、相続放棄の事象・申述書の対象にする
  const hokatsuOf = id => Object.entries(state.adjust || {}).filter(([d, a]) => deathEv(d) && ((a && a.items) || []).some(y => y.person === id && y.basis === 'hokatsu')).map(([d]) => d);
  const hokatsuThirds = d => [...new Set((((state.adjust || {})[d] || {}).items || []).filter(y => y.basis === 'hokatsu' && P(y.person)?.third).map(y => y.person))];
  // 相続放棄の候補。放棄の入力を除いて計算し直し、放棄しようとする者 x が相続人となる（又は再転相続人となる）相続だけを候補にする
  function evClone(dropHouki) { const st = JSON.parse(JSON.stringify(state)); st.events = st.events.filter(e => !(e.type === 'houki' && dropHouki(e))); return st; }
  function heirsOf(st, D, F) { try { return E.computeEstate(st, D, { today: today(), baseDate: today(), illegit2001: st.opts.illegit2001, illegit2001ByDec: st.opts.illegitByDec || {} }, F).heirs.map(h => h.id); } catch (e) { return []; } }
  // x が放棄できる相続の被相続人（x 自身は除く。死亡した者で、x が相続人となるもの）
  function houkiDecCands(x) {
    if (P(x)?.third) return hokatsuOf(x);
    const st = evClone(e => e.person === x), F = E.makeFacts(st, {});
    return state.persons.filter(p => p.id !== x && deathEv(p.id) && !p.third && heirsOf(st, p.id, F).includes(x)).map(p => p.id);
  }
  // 被相続人 D の相続を放棄できる者（D の相続人。放棄を入力済みの者を含む）
  function houkiPersonCands(D) {
    const st = evClone(e => e.decedent === D), F = E.makeFacts(st, {});
    return heirsOf(st, D, F).filter(id => id !== D).concat(hokatsuThirds(D));
  }
  // 再転相続：D の相続人 V が D の相続について承認・放棄をしないで死亡したとき、V の相続人 x は D の相続を放棄できる（民法916条）。
  // 候補は、D の相続人で D より後に死亡した者のうち、x がその相続人となるもの
  function houkiViaCands(x, D) {
    if (!x || !D || !deathEv(D) || P(x)?.third) return [];
    const st = evClone(e => e.person === x), F = E.makeFacts(st, {}), dd = deathEv(D).date;
    return heirsOf(st, D, F).filter(v => v !== x && v !== D && deathEv(v) && (deathEv(v).date || '') > dd && heirsOf(st, v, F).includes(x));
  }
  // 隠居（明治民法）：明治民法の施行（明治31年7月16日）から応急措置法の施行前（昭和22年5月2日）までに戸主であり得た者に限る。
  // 普通隠居は満60年以上（明治民法752条1号）。特別隠居（疾病等・裁判所の許可：753条、婚姻による他家入籍：754条）と女戸主の隠居（755条）は年齢を問わない
  const INKYO_FROM = '1898-07-16', INKYO_TO = '1947-05-02';
  const inkyoCand = id => { const q = P(id); if (!q || q.third) return false; const b = birthEv(id)?.date, d = deathEv(id)?.date; return !(b && b > INKYO_TO) && !(d && d < INKYO_FROM); };
  const inkyoKind = (id, iso) => { const b = birthEv(id)?.date; const at = iso || INKYO_TO; const age = b ? ageOn(b, at) : null; return age !== null && age >= 60 ? `普通隠居（満60年以上：明治民法752条）も可能です（${wa(at)}の時点で満${age}歳）。` : `${age !== null ? `${wa(at)}の時点で満${age}歳なので普通隠居（満60年以上：明治民法752条1号）はできず、` : ''}特別隠居（疾病・本家の相続又は再興その他やむを得ない事由による裁判所の許可：753条、婚姻による他家入籍：754条）${P(id)?.sex === 'F' ? 'か、女戸主の隠居（年齢を問わない：755条）' : ''}に限られます。特別隠居の裁判所の許可の裁判書等は保存期間を経過しているのが通常なので、隠居の事実は戸籍（除籍）の隠居の記載で確認することになります（必要書類一覧の「出生から隠居までの戸籍」）。`; };
  function openEvent(id, presetPerson, presetType, presetDec) {
    const e = id ? state.events.find(x => x.id === id) : { type: presetType || 'marriage', date: '', decedent: presetDec };
    edlg = { id };
    $('#edlg-title').textContent = id ? '事象を編集' : '事象を追加';
    const canInkyo = (id && e.type === 'inkyo') || (!id && presetPerson ? inkyoCand(presetPerson) : state.persons.some(q => inkyoCand(q.id)));
    const thirdOnly = !id && presetPerson && P(presetPerson)?.third;
    const types = thirdOnly ? ['houki'] : ['marriage', 'divorce', 'ninchi', 'adoption', 'rien', 'houki', 'shikkaku'].concat(canInkyo ? ['inkyo'] : []).concat(id && ['birth', 'death'].includes(e.type) ? [e.type] : []);
    if (thirdOnly) e.type = 'houki';
    $('#edlg-body').innerHTML = `<label>種別<select id="g-type" ${id ? 'disabled' : ''}>${types.map(t => `<option value="${esc(t)}" ${t === e.type ? 'selected' : ''}>${esc(thirdOnly && t === 'houki' ? '包括遺贈の放棄（家庭裁判所への申述）' : EV_LABEL[t])}</option>`).join('')}</select></label>
      <label>年月日<input id="g-date" value="${esc(e.date ? wa(e.date) : '')}" placeholder="例 平成2年3月1日"></label><small class="hint" id="h-gdate"></small>
      <div id="g-fields"></div>`;
    // 人物のカードの「＋事象」から開いたときは、その人物の事象として当事者を固定する（立場が複数あり得る種別は立場を選ぶ）
    const fixed = !id && presetPerson ? presetPerson : '';
    const draw = () => {
      const t = $('#g-type').value, pp = presetPerson || '';
      let h = '';
      const role = $('#g-role') ? $('#g-role').value : '';
      const fixedSel = (lab, idn) => `<label>${esc(lab)}<input type="hidden" id="${esc(idn)}" value="${esc(fixed)}"><span class="fixed-p">${esc(nm(fixed))}</span></label>`;
      const sel0 = (lab, idn, v) => `<label>${esc(lab)}<select id="${esc(idn)}">${personOptions(v, true, fixed || undefined)}</select></label>`;
      const sel = (lab, idn, v, isSubj) => fixed && isSubj ? fixedSel(lab, idn) : sel0(lab, idn, v);
      const roleSel = (opts) => fixed ? `<label>${esc(nm(fixed))}の立場<select id="g-role">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === role ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : '';
      const rl = (opts) => role || opts[0][0];
      if (t === 'marriage' || t === 'divorce') h = sel('当事者1', 'g-a', e.a || pp, true) + sel('当事者2', 'g-b', e.b);
      else if (t === 'ninchi') { const ro = [['parent', '認知した親'], ['child', '認知された子']]; const r0 = rl(ro); h = roleSel(ro) + sel('認知した親', 'g-parent', e.parent || (fixed ? '' : pp), r0 === 'parent') + sel('子', 'g-child', e.child, r0 === 'child'); }
      else if (t === 'adoption' || t === 'rien') { const ro = [['parent', '養親'], ['child', '養子']]; const r0 = rl(ro); h = roleSel(ro) + sel('養子', 'g-child', e.child, r0 === 'child') + sel('養親1', 'g-p1', (e.parents || [])[0] || (fixed ? '' : pp), r0 === 'parent') + sel('養親2（夫婦共同縁組の場合）', 'g-p2', (e.parents || [])[1]) + (t === 'adoption' ? `<label class="chk"><input type="checkbox" id="g-special" ${e.special ? 'checked' : ''}> 特別養子縁組（実方との親族関係終了・817条の9）</label>` : '') + '<small class="hint">離縁後に再び縁組した場合（出戻り）は、縁組・離縁・縁組の順に事象を登録してください。</small>'; }
      else if (t === 'houki') {
        // 放棄した者・被相続人・再転相続の候補を、相続関係から絞る（自分の相続は放棄できない）
        const fixedDec = !id && !fixed && presetDec ? presetDec : '';
        const xNow = fixed || ($('#g-person') ? $('#g-person').value : (e.person || pp));
        const dNow = fixedDec || ($('#g-dec') && $('#g-dec').tagName === 'SELECT' ? $('#g-dec').value : (e.decedent || (fixed ? '' : E.baseId(state.rootId || ''))));
        const opt = (ids, v, empty) => `<option value="">${esc(empty)}</option>` + ids.map(q => `<option value="${esc(q)}" ${q === v ? 'selected' : ''}>${esc(nm(q))}</option>`).join('');
        const pIds = dNow ? houkiPersonCands(dNow) : state.persons.filter(q => !q.third).map(q => q.id);
        if (xNow && !pIds.includes(xNow) && !fixed) pIds.unshift(xNow);
        const dIds = xNow ? houkiDecCands(xNow) : state.persons.filter(q => deathEv(q.id) && !q.third).map(q => q.id);
        if (dNow && !dIds.includes(dNow) && e.decedent === dNow) dIds.unshift(dNow);
        const vIds = houkiViaCands(xNow, dNow);
        h = (fixed ? fixedSel('放棄した者', 'g-person') : `<label>放棄した者<select id="g-person">${opt(pIds, xNow, dNow ? '（被相続人の相続人から選択）' : '（選択）')}</select></label>`)
          + (fixedDec ? `<label>被相続人（どの相続を放棄したか）<input type="hidden" id="g-dec" value="${esc(fixedDec)}"><span class="fixed-p">${esc(nm(fixedDec))}</span></label>` : `<label>被相続人（どの相続を放棄したか）<select id="g-dec">${opt(dIds, dNow, xNow ? (dIds.length ? '（選択）' : '（放棄できる相続が見当たりません）') : '（選択）')}</select></label>`)
          + `<label>放棄した立場<select id="g-via"><option value="">本人として（被相続人の相続人として）</option>${vIds.map(q => `<option value="${esc(q)}" ${q === e.via ? 'selected' : ''}>${esc(nm(q))}の相続人（再転相続人）として</option>`).join('')}</select></label>`
          + (xNow && P(xNow)?.third ? `<small class="hint">包括受遺者は相続人と同一の権利義務を有するので（民法990条）、包括遺贈の放棄は、相続の放棄と同じく家庭裁判所に申述してします（938条）。被相続人の候補は、具体的事情タブでこの者への包括遺贈を入力した遺言者です。放棄すると、受遺者が受けるべきであったものは相続人に帰属します（995条本文）。</small>` : '')
          + `<small class="hint">候補は入力されている相続関係から絞っています（放棄した者が相続人となる相続だけを被相続人の候補にし、自分の相続は選べません）。再転相続：被相続人の相続人が、その相続について承認・放棄をしないで死亡したときは、その者の相続人（再転相続人）が被相続人の相続を放棄できます（民法916条）。「〇〇の相続人として」の候補は、被相続人の相続人で被相続人より後に死亡し、放棄した者がその相続人となる者です。</small>`;
      }
      else if (t === 'shikkaku') h = sel('対象者', 'g-person', e.person || pp, true) + sel0('被相続人', 'g-dec', e.decedent || (fixed ? '' : state.rootId)) + `<label>区分<select id="g-kind"><option ${e.kind === '欠格' ? 'selected' : ''}>欠格</option><option ${e.kind === '廃除' ? 'selected' : ''}>廃除</option></select></label><small class="hint">日付は、欠格は欠格事由が生じた日、廃除は審判が確定した日（遺言による廃除も同じ）を入力します。廃除できるのは遺留分を有する推定相続人（子・配偶者・直系尊属とその代襲者）に限られ、兄弟姉妹の廃除は考慮しません。</small>`;
      else if (t === 'inkyo') { const cur = fixed || ($('#g-person') && $('#g-person').tagName === 'SELECT' ? $('#g-person').value : (e.person || pp)); const ids = state.persons.filter(q => inkyoCand(q.id) || q.id === e.person).map(q => q.id); h = (fixed ? fixedSel('隠居した戸主', 'g-person') : `<label>隠居した戸主<select id="g-person"><option value="">（選択）</option>${ids.map(q => `<option value="${esc(q)}" ${q === cur ? 'selected' : ''}>${esc(nm(q))}${birthEv(q)?.date ? '（' + esc(wa(birthEv(q).date)) + '生）' : ''}</option>`).join('')}</select></label>`) + sel('家督相続人（空欄なら第一種法定家督相続人を自動で判定）', 'g-kadoku', e.kadokuHeir) + '<small class="hint">明治民法の隠居（752条〜757条）。隠居の届出の日に家督相続が開始します（964条1号・757条）。応急措置法の施行（昭和22年5月3日）前に限ります。隠居者がその後に死亡したときは、家族の死亡として遺産相続が開始します（992条）。被相続人の選択で「隠居による家督相続」を選べます。</small>' + (cur ? `<small class="hint">${esc(nm(cur))}：${esc(inkyoKind(cur, parseDate($('#g-date').value || '') || ''))}</small>` : '') + `<small class="hint">候補は、明治民法の施行（明治31年7月16日）から昭和22年5月2日までに生存していた者（戸主であり得た者）に限っています。</small>`; }
      else h = '<p class="muted">出生・死亡は人物の編集画面で変更してください（日付のみここで変更できます）。</p>';
      $('#g-fields').innerHTML = h;
      if ($('#g-role')) $('#g-role').onchange = draw;
      if (t === 'houki') ['#g-person', '#g-dec'].forEach(q => { const el = $(q); if (el && el.tagName === 'SELECT') el.onchange = draw; });
      if (t === 'inkyo' && $('#g-person') && $('#g-person').tagName === 'SELECT') $('#g-person').onchange = draw;
    };
    $('#g-type').onchange = () => { if ($('#g-role')) $('#g-role').remove(); draw(); }; draw();
    const f = () => { const v = $('#g-date').value, r = parseDate(v); $('#h-gdate').textContent = !v ? '' : r ? '→ ' + wa(r) : '日付を読み取れません'; };
    $('#g-date').oninput = f; f();
    $('#edlg-del').hidden = !id;
    $('#edlg').showModal();
  }
  function saveEvent() {
    const t = $('#g-type').value; const date = parseDate($('#g-date').value);
    if (date === null) { notify('日付を読み取れません'); return false; }
    let e = edlg.id ? state.events.find(x => x.id === edlg.id) : null;
    const v = s => ($(s) ? $(s).value : '');
    const f = { date: date || '' };
    if (t === 'marriage' || t === 'divorce') Object.assign(f, { a: v('#g-a'), b: v('#g-b') });
    else if (t === 'ninchi') Object.assign(f, { parent: v('#g-parent'), child: v('#g-child') });
    else if (t === 'adoption' || t === 'rien') Object.assign(f, { child: v('#g-child'), parents: [v('#g-p1'), v('#g-p2')].filter(Boolean), special: t === 'adoption' && $('#g-special').checked });
    else if (t === 'houki') Object.assign(f, { person: v('#g-person'), decedent: v('#g-dec'), via: v('#g-via') });
    else if (t === 'shikkaku') Object.assign(f, { person: v('#g-person'), decedent: v('#g-dec'), kind: v('#g-kind') });
    else if (t === 'inkyo') Object.assign(f, { person: v('#g-person'), kadokuHeir: v('#g-kadoku') });
    if (t === 'inkyo' && date && date > INKYO_TO) { notify('隠居は応急措置法の施行（昭和22年5月3日）前に限ります'); return false; }
    if (t === 'inkyo' && date && date < INKYO_FROM) { notify('明治民法の施行（明治31年7月16日）前の隠居は扱っていません'); return false; }
    if (t === 'inkyo' && date && f.person && ((birthEv(f.person)?.date || '') > date || (deathEv(f.person)?.date && deathEv(f.person).date < date))) { notify('隠居の日に、隠居した戸主が生存していません'); return false; }
    const need = { marriage: ['a', 'b'], divorce: ['a', 'b'], ninchi: ['parent', 'child'], adoption: ['child'], rien: ['child'], houki: ['person', 'decedent'], shikkaku: ['person', 'decedent'], inkyo: ['person'] }[t] || [];
    if (need.some(k => !f[k]) || ((t === 'adoption' || t === 'rien') && !f.parents.length)) { notify('当事者を選択してください'); return false; }
    if ((t === 'houki' || t === 'shikkaku') && f.person === f.decedent) { notify('自分自身の相続を被相続人に選ぶことはできません'); return false; }
    if (t === 'houki' && f.via && (f.via === f.person || f.via === f.decedent)) { notify('「〇〇の相続人として」には、放棄した者・被相続人以外の、死亡した相続人を選んでください'); return false; }
    if (e) Object.assign(e, f); else state.events.push(Object.assign({ id: uid('e'), type: t }, f));
    save(); return true;
  }

  // ===== 結果タブ =====
  const KIND_ORDER = { spouse: 0, child: 1, daishu: 2, ascendant: 3, sibling: 4, nephew: 5, kadoku: 0, legatee: 6, transferee: 7, other: 8 };
  function orderLabel(o) { return { 1: '第1順位（子・直系卑属）', 2: '第2順位（直系尊属）', 3: '第3順位（兄弟姉妹）', S: '配偶者のみ', kadoku: '家督相続' }[o] || '相続人なし'; }
  function concreteBlock(est) {
    const c = est.concrete; if (!c) return '';
    let h = '';
    if (c.steps.length) h += `<div class="note">${c.steps.map(x => '・' + esc(x)).join('<br>')}</div>`;
    else h += '<p class="muted">この相続について取得割合の入力はありません（法定相続分のとおり）。</p>';
    c.warns.forEach(w => h += `<p class="warn">⚠ ${esc(w)}</p>`);
    if (c.notes && c.notes.length) h += `<p><b>注記</b><br>${c.notes.map(esc).join('<br>')}</p>`;
    return h;
  }
  function renderResult() {
    const el = $('#resultBody');
    // 計算方法は説明図と共通（相続ごとに法定相続／具体的事情）
    migrateDiagram(state.diagram);
    const res = computeDiagram();
    if (!res) { el.innerHTML = '<p class="muted">入力タブで被相続人を選択してください。</p>'; return; }
    if (res.error) { el.innerHTML = `<p class="warn">計算エラー：${esc(res.error)}</p>`; return; }
    const realEsts = res.estates.filter(e => !e.presumptive);
    const allLegal = realEsts.every(e => !e.concrete), allConc = realEsts.every(e => e.concrete || !hasConcrete(e.key)) && realEsts.some(e => e.concrete);
    $$('#resMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === 'legal' ? allLegal : allConc));
    let h = '';
    res.estates.forEach((est, i) => {
      const dec = P(est.decId);
      const mode = est.concrete ? 'concrete' : 'legal';
      const shareHead = mode === 'concrete' ? '具体的な相続分' : '法定相続分';
      const can = !est.presumptive && !est.inkyo && hasConcrete(est.key);
      h += `<section class="estate"><h3>${i === 0 ? (est.presumptive ? '推定相続人' : '第1次相続') : `第${i + 1}次相続（数次相続）`}　被相続人 ${esc(dec.name)}${est.inkyo ? '（隠居による家督相続）' : ''}</h3>
        <div class="meta">${est.presumptive ? `基準日 ${wa(est.T.date)}（生存中：推定相続人）` : `相続開始 ${wa(est.T.date)}${est.inkyo ? '（隠居の日）' : ''}${est.T.time ? ' ' + esc(est.T.time) : ''}${(() => { const dc = deathEv(est.decId)?.cause; return dc === 'shisso' || dc === 'kinan' ? '（失踪宣告により死亡とみなされた日）' : dc === 'nintei' ? '（認定死亡）' : ''; })()}`}　適用法令：<b>${esc(est.period.name)}</b>　${orderLabel(est.order)}${i > 0 ? `　<span class="muted">（この遺産は第1次の被相続人の遺産の ${est.frac.toJa()}）</span>` : ''}</div>`;
      if (!est.presumptive) h += `<div class="row noprint"><label>計算方法<select class="res-calc" data-d="${esc(est.key)}" ${can ? '' : 'disabled'}><option value="legal" ${mode === 'legal' ? 'selected' : ''}>法定相続で計算</option>${can ? `<option value="concrete" ${mode === 'concrete' ? 'selected' : ''}>具体的事情を考慮して計算</option>` : ''}</select>${can ? '' : '<small class="muted">（具体的事情の入力なし）</small>'}</label></div>`;
      if (est.illegitRelevant) {
        const v = (state.opts.illegitByDec || {})[est.key] || state.opts.illegit2001 || 'equal';
        h += `<div class="row noprint"><label>この相続の嫡出でない子（平成13年7月1日〜平成25年9月4日開始）<select class="ill-dec" data-dec="${esc(est.key)}"><option value="equal" ${v === 'equal' ? 'selected' : ''}>嫡出子と同等（最大決平25.9.4の趣旨）</option><option value="half" ${v === 'half' ? 'selected' : ''}>2分の1（遺産分割等で確定的となった法律関係がある）</option></select></label></div>`;
      }
      if (mode === 'concrete') h += concreteBlock(est);
      if (est.heirs.length) {
        h += `<table class="tbl"><thead><tr><th>取得者</th><th>資格</th>${mode === 'concrete' ? '<th>法定相続分</th>' : ''}<th>${shareHead}</th><th>第1次遺産に対する割合</th><th>備考</th></tr></thead><tbody>`;
        est.heirs.slice().sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9)).forEach(x => {
          const via = (x.paths || []).filter(p => p.length > 2).map(p => p.slice(1, -1).map(nm).join('→')).join('、');
          const lg = mode === 'concrete' ? (est.legalHeirs || []).find(y => y.id === x.id) : null;
          h += `<tr><td><b>${esc(nm(x.id))}</b></td><td>${esc(x.role)}${via ? `<br><small class="muted">被代襲者：${esc(via)}</small>` : ''}</td>${mode === 'concrete' ? `<td class="num">${lg ? lg.share.toJa() : '―'}</td>` : ''}<td class="num">${x.share.toJa()}${x.label && mode === 'concrete' ? `<br><small class="muted">${esc(x.label)}${x.memo ? '（' + esc(x.memo) + '）' : ''}</small>` : ''}</td><td class="num">${x.portion ? x.portion.toJa() : ''}</td>
            <td>${x.subsequentInkyo ? `<span class="tag">数次</span> ${wa(inkyoEv(x.id)?.date)}隠居 → 次の相続（隠居による家督相続）へ` : x.subsequent ? `<span class="tag">数次</span> ${wa(deathEv(x.id)?.date)}死亡 → 次の相続へ` : ''}${x.accrued ? `<small>放棄者の相続分の帰属前 ${x.before.toJa()}</small>` : ''}${(est.saitenSkip || []).filter(k => k.persons.includes(x.id)).map(k => `<small>再転相続人として亡${esc(nm(k.from))}の相続を放棄（亡${esc(nm(k.from))}から承継する分は取得しない）</small>`).join('')}</td></tr>`;
        });
        if (mode === 'concrete' && est.concrete && est.concrete.zero.length) est.concrete.zero.forEach(x => { h += `<tr class="muted"><td>${esc(nm(x.id))}</td><td>${esc(x.role)}</td><td class="num">${((est.legalHeirs || []).find(y => y.id === x.id)?.share || E.Fr.of(0)).toJa()}</td><td class="num">0</td><td></td><td></td></tr>`; });
        h += '</tbody></table>';
      }
      if (est.excluded.length) h += `<details open><summary>相続人とならない者</summary><ul>${[...new Map(est.excluded.map(x => [x.id + x.reason, x])).values()].map(x => `<li>${esc(nm(x.id))}：${esc(x.reason)}</li>`).join('')}</ul></details>`;
      est.warnings.forEach(w => h += `<p class="warn">⚠ ${esc(w)}</p>`);
      est.notes.forEach(w => h += `<p class="note">ℹ ${esc(w)}</p>`);
      h += `<details><summary>根拠</summary>${est.basis.map(b => `<p class="basis">${esc(b)}</p>`).join('')}</details></section>`;
    });
    if (res.estates.length > 1 || res.final.length) {
      const cf = commonFormatter(res.final);
      h += `<section class="estate final"><h3>最終的な取得割合（数次相続を通算）</h3><p class="meta">計算方法：${esc(calcLabel(res))}</p><table class="tbl"><thead><tr><th>氏名</th><th>取得割合${cf.D > 1n ? `（分母を${cf.D}にそろえて表示）` : ''}</th><th>経路</th></tr></thead><tbody>`;
      res.final.slice().sort((a, b) => Number(b.share.n * 1000000n / b.share.d) - Number(a.share.n * 1000000n / a.share.d)).forEach(f => {
        h += `<tr><td><b>${esc(nm(f.id))}</b>${f.noHeir ? ' <span class="warn-t">（死亡・相続人なし）</span>' : ''}</td><td class="num">${cf(f.share)}${cf.D > 1n && f.share.d !== cf.D ? `<br><small class="muted">（${f.share.toJa()}）</small>` : ''}</td><td><small>${f.routes.map(r => r.route.map(decLabel).join('→') + ' から ' + r.portion.toJa()).map(esc).join('<br>')}</small></td></tr>`;
      });
      h += `</tbody><tfoot><tr><td>合計</td><td class="num">${res.total.eq(E.Fr.of(1)) ? (cf.D > 1n ? `${cf.D}分の${cf.D}` : '1') : cf(res.total)}</td><td>${res.total.eq(E.Fr.of(1)) ? '✓' : '<span class="warn-t">1にならない（相続人不存在の遺産等があります）</span>'}</td></tr></tfoot></table></section>`;
    }
    el.innerHTML = h;
    $$('.res-calc').forEach(sl => sl.onchange = () => { setCalc(sl.dataset.d, sl.value, realEsts); save(); renderResult(); });
    $$('.ill-dec').forEach(sel => sel.onchange = () => { state.opts.illegitByDec = Object.assign({}, state.opts.illegitByDec, { [sel.dataset.dec]: sel.value }); renderResult(); });
    updateReportLink();
  }

  // ===== 具体的事情タブ =====
  const BASIS_OPTS = [['heir', '相続人'], ['shitei', '相続分の指定（遺言。割合・全部を相続させる遺言を含む）'], ['hokatsu', '包括受遺者（遺言）'], ['joto', '相続分の譲受人'], ['kyogi', '遺産分割協議'], ['chotei', '遺産分割調停'], ['shinpan', '遺産分割審判'], ['gutai', '具体的相続分'], ['other', 'その他']];
  function adjOf(dec) { const a = state.adjust[dec] = state.adjust[dec] || {}; if (!Array.isArray(a.items)) a.items = []; if (!Array.isArray(a.notes)) a.notes = []; return a; }
  function renderAdjust() {
    const el = $('#adjustBody');
    const deads = state.persons.filter(p => deathEv(p.id));
    if (!deads.length) { el.innerHTML = '<p class="muted">死亡した人物がいません。</p>'; return; }
    let dec = state.view.adjDec;
    if (!dec || !deathEv(dec)) dec = state.view.adjDec = (deathEv(state.rootId) ? state.rootId : deads[0].id);
    const a = adjOf(dec);
    const F = E.makeFacts(state);
    const opts = { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {}, today: today() };
    const est = E.computeEstate(state, dec, opts, F);
    const c = E.applyConcrete(est, a, F);
    const sel = (arr, v) => arr.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
    let h = `<div class="panel"><div class="row"><label>どの相続についての事情か（被相続人）<select id="adjDec">${deads.map(p => `<option value="${esc(p.id)}" ${p.id === dec ? 'selected' : ''}>亡${esc(p.name)}（${wa(deathEv(p.id).date)}死亡）</option>`).join('')}</select></label></div>
      <p class="hint">法定相続分（${esc(est.period.name)}）：${est.heirs.map(x => `${esc(nm(x.id))} ${x.share.toJa()}`).join('、') || '相続人なし'}</p>
      <p class="hint">欠格・廃除・相続放棄は身分事象として入力すると、相続人の範囲（法定相続分）の段階で反映されます。 <button class="sm" data-act="addShikkaku" data-id="${esc(dec)}">欠格・廃除を追加</button> <button class="sm" data-act="addHouki" data-id="${esc(dec)}">相続放棄を追加</button></p></div>`;
    h += `<div class="panel"><div class="row between"><h2>取得割合（入力値）</h2><span><button class="sm" data-adj="legal">法定相続分を取り込む</button> <button class="sm" data-adj="add" data-sec="items">＋ 追加</button></span></div>
      <p class="hint">遺言（相続分の指定〔割合・全部を「相続させる」旨の遺言を含む〕・包括遺贈）、相続分の譲渡・放棄、遺産分割（協議・調停・審判）、別途算定した具体的相続分などから導いた結論の割合を、遺産全体に対する割合で入力してください（例：1/3、3分の1、全部）。このアプリは入力値を所与として説明図（具体的事情を考慮して計算するもの）と最終取得割合に反映し、割合自体の算定はしません。相続人以外（第三者・法人）も取得者にできます。空欄のときは法定相続分のとおりです。</p>
      ${a.items.length ? `<table class="tbl"><thead><tr><th>取得者</th><th>割合</th><th>根拠</th><th>メモ</th><th></th></tr></thead><tbody>${a.items.map((x, i) => `<tr>
        <td><select data-sec="items" data-i="${i}" data-f="person">${personOptions(x.person, true)}</select></td>
        <td><input data-sec="items" data-i="${i}" data-f="share" value="${esc(x.share || '')}" size="8" placeholder="1/3"></td>
        <td><select data-sec="items" data-i="${i}" data-f="basis">${sel(BASIS_OPTS, x.basis || 'heir')}</select></td>
        <td><input data-sec="items" data-i="${i}" data-f="memo" value="${esc(x.memo || '')}" placeholder="遺言日・成立日等">${x.basis === 'shitei' ? `<label class="sm-lbl">先に死亡したときに代襲者その他の者に承継させる意思（特段の事情）<select data-sec="items" data-i="${i}" data-f="daishu" class="${esc(x.person && deathEv(x.person) && deathEv(dec) && deathEv(x.person).date <= deathEv(dec).date && !x.daishu ? 'need' : '')}">${sel([['', '（選択してください）'], ['no', 'なし'], ['yes', 'あり：代襲者に'], ['other', 'あり：その他の者に']], x.daishu || '')}</select></label>` : ''}${(x.basis === 'shitei' && x.daishu === 'other') || (x.basis === 'hokatsu' && x.special) ? `<label class="sm-lbl">承継者（人物に登録した者から選ぶ）<select data-sec="items" data-i="${i}" data-f="succ" class="${esc(x.succ ? '' : 'need')}">${personOptions(x.succ, true, x.person)}</select></label>` : ''}${x.basis === 'hokatsu' && x.person && deathEv(x.person) && deathEv(dec) && deathEv(x.person).date <= deathEv(dec).date ? `<label class="chk sm-chk"><input type="checkbox" data-sec="items" data-i="${i}" data-f="special" ${x.special ? 'checked' : ''}> 遺言に別段の意思表示あり（帰属する者を選ぶ）</label>` : ''}</td>
        <td><button class="sm danger" data-adj="del" data-sec="items" data-i="${i}">削除</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">入力なし（法定相続分のとおり）</p>'}</div>`;
    h += `<div class="panel"><div class="row between"><h2>注記（特定の財産など）</h2><button class="sm" data-adj="add" data-sec="notes">＋ 追加</button></div>
      <p class="hint">特定遺贈・特定財産承継遺言（民法1014条2項。特定の財産を「相続させる」旨の遺言）の対象財産など、割合に表れない事項を説明図（具体的事情を考慮して計算するもの）の欄外に注記します。</p>
      ${a.notes.length ? a.notes.map((x, i) => `<div class="row nowrap-row"><input class="grow" data-sec="notes" data-i="${i}" data-f="_" value="${esc(x)}" placeholder="例：大阪市北区○○町1番の土地 → 甲野花子（特定財産承継遺言）"><button class="sm danger" data-adj="del" data-sec="notes" data-i="${i}">削除</button></div>`).join('') : '<p class="muted">なし</p>'}</div>`;
    est.concrete = c; est.legalHeirs = est.heirs; est.heirs = c.heirs;
    h += `<div class="panel"><h2>この相続の取得割合（確認）</h2>${concreteBlock(est)}
      <table class="tbl"><thead><tr><th>取得者</th><th>資格・根拠</th><th>法定相続分</th><th>入力された割合</th></tr></thead><tbody>${c.heirs.concat(c.zero).map(x => `<tr><td>${esc(nm(x.id))}</td><td>${esc(x.role)}</td><td class="num">${((est.legalHeirs.find(y => y.id === x.id) || {}).share || E.Fr.of(0)).toJa()}</td><td class="num">${x.share.isZero() ? '0' : x.share.toJa()}</td></tr>`).join('')}</tbody></table></div>`;
    el.innerHTML = h;
  }
  document.addEventListener('change', ev => {
    const t = ev.target; if (!t.closest('#adjustBody')) return;
    if (t.id === 'adjDec') { state.view.adjDec = t.value; save(); renderAdjust(); return; }
    const sec = t.dataset.sec, f = t.dataset.f; if (!sec || !f) return;
    const a = adjOf(state.view.adjDec);
    if (sec === 'notes') a.notes[+t.dataset.i] = t.value;
    else a.items[+t.dataset.i][f] = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value;
    save(); renderAdjust();
  });
  document.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-adj]'); if (!b) return;
    const a = adjOf(state.view.adjDec);
    if (b.dataset.adj === 'legal') {
      const est = E.computeEstate(state, state.view.adjDec, { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {} });
      a.items = est.heirs.map(h => ({ person: h.id, share: h.share.toString(), basis: 'heir', memo: '' }));
    } else if (b.dataset.adj === 'add') { if (b.dataset.sec === 'notes') a.notes.push(''); else a.items.push({ person: '', share: '', basis: 'heir', memo: '' }); }
    else (b.dataset.sec === 'notes' ? a.notes : a.items).splice(+b.dataset.i, 1);
    save(); renderAdjust();
  });

  // ===== 説明図 =====
  const LH = 17, BW = 215, COLW = 285, GAP = 22, PADX = 26;
  function wrap(s, n) { const out = []; s = String(s || ''); while (s.length > n) { out.push(s.slice(0, n)); s = s.slice(n); } if (s) out.push(s); return out; }
  function buildDiagram(res, opt) {
    const F = res.F;
    const rootId = E.baseId(state.rootId);
    const R = new Set();
    res.estates.forEach(est => est.involved.forEach(x => R.add(x)));
    // 子の他方の親（配偶者・元配偶者）を補う
    [...R].forEach(c => {
      const pe = F.parentsEver(c).map(x => x.id);
      pe.forEach(p => { if (!R.has(p) && pe.some(q => q !== p && R.has(q) && F.partnersEver(q).includes(p))) R.add(p); });
    });
    // 被相続人の配偶者（離婚した元配偶者で子が関係しない者は除く）
    const heirMap = new Map(); // id -> [{est, h}]
    res.estates.forEach(est => est.heirs.forEach(h => { if (!heirMap.has(h.id)) heirMap.set(h.id, []); heirMap.get(h.id).push({ est, h }); }));
    const exclMap = new Map();
    res.estates.forEach(est => est.excluded.forEach(x => { if (!exclMap.has(x.id)) exclMap.set(x.id, []); exclMap.get(x.id).push({ est, x }); }));
    const finalMap = new Map(res.final.map(f => [f.id, f]));
    const cDec = new Set(res.estates.filter(e => e.concrete).map(e => e.decId)); // 具体的事情を考慮して計算した相続
    // 最終の取得割合は分母をそろえて表示する
    const commonJa = commonFormatter(res.final);
    const saitenMap = new Map(); // 再転相続人として放棄した者 -> [{est, via}]
    res.estates.forEach(est => (est.saiten || []).forEach(sv => sv.persons.forEach(pid => { if (!saitenMap.has(pid)) saitenMap.set(pid, []); saitenMap.get(pid).push({ est, via: sv.via }); })));
    const decIds = new Set(res.estates.map(e => e.decId));
    const parentsInR = c => F.parentsEver(c).filter(x => R.has(x.id));
    const order = [...R].sort((a, b) => (a === rootId ? -1 : b === rootId ? 1 : (F.birthDate(a) || '9') < (F.birthDate(b) || '9') ? -1 : 1));
    // 夫婦の配置
    const attachedTo = new Map(); const spousesOf = new Map();
    const couples = [];
    order.forEach(a => F.partnersEver(a).forEach(b => { if (R.has(b) && a < b) couples.push([a, b]); }));
    // 婚姻していない父母（認知した父と母など）も、共通の子がいれば同じ単位にまとめる（子を2か所に描かないため）
    const nonMarital = new Set(); const pairKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
    const coBirth = new Map();
    order.forEach(c => {
      const ps = parentsInR(c).map(x => x.id);
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i], b = ps[j];
        if (F.partnersEver(a).includes(b)) continue;
        const k = pairKey(a, b);
        if (!nonMarital.has(k)) { nonMarital.add(k); couples.push(a < b ? [a, b] : [b, a]); }
        const bd = F.birthDate(c) || '9999';
        if (!coBirth.has(k) || bd < coBirth.get(k)) coBirth.set(k, bd);
      }
    });
    const isNonMarital = (a, b) => nonMarital.has(pairKey(a, b));
    const partnerCount = x => F.partnersEver(x).filter(q => R.has(q)).length + [...nonMarital].filter(k => k.split('|').includes(x)).length;
    const score = x => (x === rootId ? 1000 : 0) + (parentsInR(x).length ? 500 : 0) + partnerCount(x) * 20 + (decIds.has(x) ? 10 : 0) - order.indexOf(x) / 1000;
    couples.sort((x, y) => Math.max(score(y[0]), score(y[1])) - Math.max(score(x[0]), score(x[1])));
    couples.forEach(([a, b]) => {
      let head = score(a) >= score(b) ? a : b, sp = head === a ? b : a;
      if (parentsInR(sp).length && parentsInR(head).length) return; // 双方に親がいる→別掲
      if (attachedTo.has(sp) || spousesOf.has(sp)) { if (!attachedTo.has(head) && !spousesOf.has(head) && !parentsInR(head).length) { [head, sp] = [sp, head]; } else return; }
      if (attachedTo.has(head)) return;
      attachedTo.set(sp, head);
      if (!spousesOf.has(head)) spousesOf.set(head, []);
      spousesOf.get(head).push(sp);
    });
    // 配偶者の並び：婚姻日順。婚姻していない父母は、共通の子のうち最も早い出生日を基準にする
    const relDate = (h, x) => isNonMarital(h, x) ? (coBirth.get(pairKey(h, x)) || '9999') : (state.events.find(e => e.type === 'marriage' && ((e.a === h && e.b === x) || (e.b === h && e.a === x)))?.date || '');
    spousesOf.forEach((arr, h) => arr.sort((x, y) => relDate(h, x) < relDate(h, y) ? -1 : 1));
    // ブロック内容
    function blockLines(id) {
      const p = P(id); const L = [];
      const roles = [];
      if (id === rootId) roles.push(res.estates[0].presumptive ? '本人' : '被相続人');
      const hs = heirMap.get(id) || [];
      if (!R.has(id)) roles.push([...new Set(hs.map(x => x.h.role))].join('・'));
      else if (hs.length) {
        if (decIds.has(id) && id !== rootId) roles.push('相続人・数次相続の被相続人');
        else if (res.estates[0].presumptive) roles.push('推定相続人');
        else roles.push('相続人');
      } else if (id !== rootId && res.estates.some(est => est.concrete && est.concrete.zero.some(z => z.id === id))) {
        roles.push('相続人');
      } else if (id !== rootId) {
        const ex = exclMap.get(id) || [];
        if (ex.some(x => x.x.saiten)) roles.push('再転相続人全員が放棄');
        else if (ex.some(x => /放棄/.test(x.x.reason))) roles.push('相続放棄');
        else if (saitenMap.has(id)) roles.push('再転相続人（相続放棄）');
        else if (ex.some(x => /代襲原因/.test(x.x.reason))) roles.push('被代襲者');
        else if (ex.some(x => /欠格|廃除/.test(x.x.reason))) roles.push(ex.find(x => /欠格|廃除/.test(x.x.reason)).x.reason.slice(0, 5));
      }
      const zoku = p.zokugara || autoZoku(id, F);
      L.push({ t: roles.join('・') + (zoku ? (roles.length ? `（${zoku}）` : zoku) : ''), cls: 'role' });
      L.push({ t: p.name, cls: 'name' });
      const b = F.birthDate(id), d = F.death(id);
      if (b) L.push({ t: '出生 ' + wa(b) });
      const ikE = res.estates.find(e => e.inkyo && e.decId === id);
      if (ikE) L.push({ t: '隠居 ' + wa(ikE.T.date) });
      if (d) {
        L.push({ t: '死亡 ' + wa(d.date) });
        if (d.cause === 'shisso' || d.cause === 'kinan') L.push({ t: '（失踪宣告・死亡とみなされた日）', cls: 'sub' });
        else if (d.cause === 'nintei') L.push({ t: '（認定死亡）', cls: 'sub' });
      }
      if (opt.addr && p.address) wrap((d ? '最後の住所 ' : '住所 ') + p.address, 17).forEach(t => L.push({ t, cls: 'sub' }));
      if ((opt.honseki || id === rootId) && p.honseki && id !== rootId) wrap('本籍 ' + p.honseki, 17).forEach(t => L.push({ t, cls: 'sub' }));
      (exclMap.get(id) || []).filter(x => /放棄/.test(x.x.reason)).forEach(x => {
        if (x.x.saiten) wrap(`亡${nm(x.est.decId)}の相続：再転相続人全員が放棄`, 17).forEach(t => L.push({ t, cls: 'sub' }));
        else if (hs.length || x.est.decId !== rootId) L.push({ t: `亡${nm(x.est.decId)}の相続を放棄`, cls: 'sub' });
      });
      (saitenMap.get(id) || []).forEach(x => wrap(`亡${nm(x.via)}の相続人として亡${nm(x.est.decId)}の相続を放棄`, 17).forEach(t => L.push({ t, cls: 'sub' })));
      if (opt.showShare) {
        hs.forEach(({ est, h }) => {
          let label;
          if (!est.concrete) label = est.key === state.rootId ? (est.presumptive ? '推定相続分' : '法定相続分') : `${decLabel(est.key)}の相続分`;
          else label = (est.key === state.rootId ? '' : `${decLabel(est.key)}の`) + (h.label && h.label !== '法定相続分' ? h.label : '相続分');
          L.push({ t: `${label} ${h.share.toJa()}`, cls: 'share' });
        });
        res.estates.forEach(est => { if (est.concrete && est.concrete.zero.some(z => z.id === id)) L.push({ t: `${est.key === state.rootId ? '' : decLabel(est.key) + 'の相続：'}取得なし（${est.concrete.zero.find(z => z.id === id).role}）`, cls: 'sub' }); });
        const f = finalMap.get(id);
        if (f && (res.estates.length > 1) && !(decIds.has(id) && id !== rootId)) L.push({ t: `取得割合 ${commonJa(f.share)}`, cls: 'final' });
      }
      // 具体的事情を踏まえた図：法定相続分又は具体的事情を踏まえた相続分のある者は、枠の右下の外に法定相続分を付記する
      // 具体的事情を考慮して計算した相続について、法定相続分を枠の右下の外に付記する
      if (opt.showShare && cDec.size && opt.legalRes && !opt.legalRes.error) {
        const lh = opt.legalRes.estates.filter(est => cDec.has(est.decId)).flatMap(est => est.heirs.filter(h => h.id === id).map(h => ({ est, h })));
        const ch = hs.some(({ est, h }) => est.concrete && h.share && !h.share.isZero());
        if (lh.length || ch) L.out = lh.length ? lh.map(({ est, h }) => `${est.key === state.rootId ? '法定相続分' : `${decLabel(est.key)}の法定相続分`} ${h.share.toJa()}`) : ['法定相続分なし'];
      }
      return L;
    }
    // レイアウト
    const placed = new Set(); const nodes = []; const lines = []; const refs = [];
    const boxH = L => L.length * LH + 10;
    const blockH = L => boxH(L) + (L.out ? L.out.length * 14 + 4 : 0); // 枠の外の付記（法定相続分）の分を含む
    // 1単位＝本人（＋配偶者）。配偶者が2人以上なら1人目を上、2人目以降を下に置き、夫婦線は枠と枠のすき間だけに引く。
    // 戻り値 {h: 高さ, ay: 親からの線を受ける本人の行のy}
    function place(head, depth, y) {
      if (placed.has(head)) { refs.push({ id: head, x: PADX + depth * COLW, y }); return { h: LH * 2 + 14, ay: y + 12 }; }
      placed.add(head);
      const x = PADX + depth * COLW, bx0 = x + 14, lx = bx0 + 18;
      const sps = spousesOf.get(head) || [];
      const orderIds = sps.length >= 2 ? [sps[0], head].concat(sps.slice(1)) : [head].concat(sps);
      // 夫婦（父母）の間の表示：離婚・再婚・婚姻外。表示があるすき間は広げ、上に文字、下に線を通す
      const pairLabel = id => isNonMarital(head, id) ? '婚姻外' : lastMarital(head, id);
      const blocks = [];
      let cy = y;
      orderIds.forEach((id, i) => {
        if (id !== head) placed.add(id);
        const L = blockLines(id); const h = blockH(L);
        if (i > 0) {
          const prev = orderIds[i - 1];
          const lab = pairLabel(id === head ? prev : id);
          cy += lab ? GAP + 14 : GAP;
        }
        blocks.push({ id, x: bx0, y: cy, h, L });
        cy += h;
      });
      const unitH = cy - y;
      blocks.forEach(b => nodes.push(b));
      const hb = blocks.find(b => b.id === head);
      const hi = blocks.indexOf(hb);
      // 夫婦線（二重線）：本人と各配偶者の間のすき間
      const gapY = {}; // 配偶者id -> 子の線の起点y
      blocks.forEach((b, i) => {
        if (b.id === head) return;
        const upper = i < hi ? b : blocks[i - 1], lower = i < hi ? hb : b;
        const y1 = upper.y + boxH(upper.L) - 2, y2 = lower.y - 2;
        const dbl = !isNonMarital(head, b.id); // 婚姻は二重線、婚姻外の父母は一本線
        if (i < hi || i === hi + 1) lines.push({ dbl, x1: lx, y1, x2: lx, y2 });
        else lines.push({ dbl, x1: lx - 10, y1: hb.y + boxH(hb.L) - 2, x2: lx - 10, y2, behind: true }); // 3人目以降：左寄りに引く
        const dv = pairLabel(b.id);
        const y1o = upper.y + blockH(upper.L) - 2; // 枠の外の付記（法定相続分）の下
        gapY[b.id] = dv ? y2 - 9 : (y1o + y2) / 2;
        if (dv) lines.push({ text: dv, x: lx + 8, y: y1 + 13, small: true });
      });
      // 子のグループ
      const psOf = c => parentsInR(c).map(q => q.id);
      const free = c => !attachedTo.has(c) && c !== head && !sps.includes(c);
      const groups = [];
      { const ks = order.filter(c => free(c) && psOf(c).includes(head) && !psOf(c).some(q => sps.includes(q))); if (ks.length) groups.push({ oy: hb.y + 12, ox: bx0 + BW, kids: ks }); }
      sps.forEach(sp => { const ks = order.filter(c => free(c) && psOf(c).includes(head) && psOf(c).includes(sp)); if (ks.length) groups.push({ oy: gapY[sp], ox: lx, kids: ks }); });
      sps.forEach(sp => { const b = blocks.find(bb => bb.id === sp); const ks = order.filter(c => free(c) && psOf(c).includes(sp) && !psOf(c).includes(head)); if (ks.length) groups.push({ oy: b.y + 12, ox: bx0 + BW, kids: ks }); });
      groups.sort((p, q) => p.oy - q.oy);
      let ky = y;
      const used = []; // [{x, y1, y2}]
      groups.forEach(g => {
        const mids = [];
        g.kids.sort((p, q) => (F.birthDate(p) || '9') < (F.birthDate(q) || '9') ? -1 : 1).forEach(k => {
          const adopt = parentsInR(k).find(pp => [head, ...sps].includes(pp.id) && pp.kind === 'adopt');
          const r = place(k, depth + 1, ky);
          mids.push({ y: r.ay, adopt, k });
          ky += r.h + 14;
        });
        const ys = mids.map(m => m.y).concat([g.oy]);
        const y1 = Math.min(...ys), y2 = Math.max(...ys);
        // 幹線は他のグループと縦に重なるときだけずらす
        let bx = x + COLW - 22;
        while (used.some(u => u.x === bx && !(y2 < u.y1 - 4 || y1 > u.y2 + 4))) bx -= 9;
        used.push({ x: bx, y1, y2 });
        lines.push({ x1: g.ox, y1: g.oy, x2: bx, y2: g.oy });
        if (y2 > y1) lines.push({ x1: bx, y1, x2: bx, y2 });
        mids.forEach(m => {
          lines.push({ x1: bx, y1: m.y, x2: x + COLW + 14, y2: m.y, dash: !!m.adopt });
          if (m.adopt) lines.push({ text: m.adopt.rien ? '養子（離縁）' : m.adopt.special ? '特別養子' : '養子', x: bx + 4, y: m.y - 4, small: true });
        });
      });
      return { h: Math.max(unitH, ky - y - 14), ay: hb.y + 12 };
    }
    const roots = order.filter(id => !attachedTo.has(id) && !parentsInR(id).length);
    // 被相続人を含む系統を先頭に
    const anc = id => { let cur = id, g = 0; while (g < 8) { const ps = parentsInR(cur); if (!ps.length) break; cur = ps[0].id; g++; } return attachedTo.get(cur) || cur; };
    const rr = anc(rootId);
    roots.sort((a, b) => (a === rr ? -1 : b === rr ? 1 : 0));
    let y = 120;
    roots.forEach(r => { if (!placed.has(r)) { const h = place(r, 0, y).h; y += h + 30; } });
    order.forEach(id => { if (!placed.has(id)) { const h = place(id, 0, y).h; y += h + 30; } });
    // 相続人以外の取得者
    const others = [...heirMap.keys()].filter(id => !R.has(id));
    const extraText = [];
    if (others.length) {
      extraText.push({ t: '相続人以外の取得者（受遺者・譲受人等）', x: PADX, y: y + 6, b: true });
      let ox = 0, oy = y + 18, rowH = 0;
      others.forEach(id => { const L = blockLines(id); const hh = blockH(L); if (ox > 2) { ox = 0; oy += rowH + 14; rowH = 0; } nodes.push({ id, x: PADX + 14 + ox * COLW, y: oy, h: hh, L }); rowH = Math.max(rowH, hh); ox++; });
      y = oy + rowH + 24;
    }
    const tok = []; res.estates.forEach(est => (est.concrete?.notes || []).forEach(t => tok.push({ est, t })));
    if (opt.showShare && tok.length) {
      extraText.push({ t: '注記', x: PADX, y: y + 4, b: true }); y += 22;
      tok.forEach(({ est, t }) => { wrap(`亡${nm(est.decId)}の相続：${t}`, 60).forEach(line => { extraText.push({ t: line, x: PADX + 10, y }); y += 17; }); });
      y += 10;
    }
    // 描画
    const maxX = Math.max(...nodes.map(n => n.x + BW), 600) + PADX;
    const maxY = Math.max(y, ...nodes.map(n => n.y + n.h)) + 60;
    const root = P(rootId); const rd = F.death(rootId);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxX} ${maxY}" width="${maxX}" height="${maxY}" font-family="'Noto Serif JP','Yu Mincho','Hiragino Mincho ProN',serif" font-size="12.5">`;
    s += `<rect width="100%" height="100%" fill="#fff"/>`;
    s += `<text x="${PADX}" y="34" font-size="20" font-weight="700">${esc(res.estates[0].presumptive ? '推定相続人関係図' : '被相続人 ' + root.name + ' 相続関係説明図')}${!opt.showShare ? '' : !cDec.size ? '（法定相続分付）' : cDec.size === res.estates.filter(e => !e.presumptive).length ? '（具体的事情を踏まえた取得割合付）' : '（相続分・取得割合付）'}</text>`;
    const hdr = [];
    if (root.address) hdr.push((rd ? '最後の住所　' : '住所　') + root.address);
    if (root.honseki) hdr.push((rd ? '最後の本籍　' : '本籍　') + root.honseki);
    if (root.toukiAddress) hdr.push('登記簿上の住所　' + root.toukiAddress);
    hdr.forEach((t, i) => s += `<text x="${PADX}" y="${60 + i * 18}">${esc(t)}</text>`);
    lines.forEach(l => {
      if (l.text) { s += `<text x="${l.x}" y="${l.y}" font-size="${l.small ? 10 : 10.5}" fill="#444">${esc(l.text)}</text>`; return; }
      if (l.dbl) {
        const o = 1.6;
        if (l.h) s += `<line x1="${l.x1}" y1="${l.y1 - o}" x2="${l.x2}" y2="${l.y2 - o}" stroke="#000"/><line x1="${l.x1}" y1="${l.y1 + o}" x2="${l.x2}" y2="${l.y2 + o}" stroke="#000"/>`;
        else s += `<line x1="${l.x1 - o}" y1="${l.y1}" x2="${l.x2 - o}" y2="${l.y2}" stroke="#000"/><line x1="${l.x1 + o}" y1="${l.y1}" x2="${l.x2 + o}" y2="${l.y2}" stroke="#000"/>`;
        return;
      }
      s += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#000" ${l.dash ? 'stroke-dasharray="5 3"' : ''}/>`;
    });
    nodes.forEach(n => {
      const bh = boxH(n.L);
      if (opt.frame) s += `<rect x="${n.x}" y="${n.y - 2}" width="${BW}" height="${esc(String(bh))}" fill="#fff" stroke="#999" stroke-width="0.6" rx="2"/>`;
      else s += `<rect x="${n.x}" y="${n.y - 2}" width="${BW}" height="${esc(String(bh))}" fill="#fff"/>`;
      (n.L.out || []).forEach((t, i) => { s += `<text x="${esc(String(n.x + BW))}" y="${esc(String(n.y - 2 + bh + 12 + i * 14))}" text-anchor="end" font-size="11" fill="#444">${esc(t)}</text>`; });
      n.L.forEach((ln, i) => {
        const yy = n.y + 12 + i * LH;
        const st = ln.cls === 'name' ? 'font-size="15" font-weight="700"' : ln.cls === 'role' ? 'font-size="11.5" fill="#333"' : ln.cls === 'sub' ? 'font-size="11" fill="#333"' : ln.cls === 'share' ? 'font-weight="700" fill="#8a1c1c"' : ln.cls === 'final' ? 'font-weight="700" fill="#0b4f8a"' : '';
        s += `<text x="${n.x + 7}" y="${yy}" ${st}>${esc(ln.t)}</text>`;
      });
    });
    refs.forEach(r => { s += `<text x="${r.x + 21}" y="${r.y + 14}" font-size="12">${esc(nm(r.id))}（再掲）</text>`; });
    extraText.forEach(e => { s += `<text x="${e.x}" y="${e.y}" font-size="${e.b ? 13 : 12}" ${e.b ? 'font-weight="700"' : ''}>${esc(e.t)}</text>`; });
    s += `<text x="${PADX}" y="${maxY - 22}" font-size="11">${esc('作成日　' + (state.doc.created ? wa(parseDate(state.doc.created) || '') || state.doc.created : wa(today())) + (state.doc.author ? '　　作成者　' + state.doc.author : ''))}</text>`;
    s += '</svg>';
    // 印刷で改ページしてよい位置を決めるため、枠・文字の縦の範囲を残す
    diagramInfo = { svg: s, W: maxX, H: maxY, boxes: nodes.map(n => [n.y - 2, n.y - 2 + n.h]).concat(refs.map(r => [r.y, r.y + 18]), extraText.map(e => [e.y - 14, e.y + 4]), [[0, 100]]) };
    return s;
  }
  let diagramInfo = null;
  // ===== 説明図の印刷 =====
  // 1ページに収める（縮小。用紙の向きは自動で図に合わせる）か、等倍で複数ページ（枠の途中では切らず、枠と枠の間で改ページ）
  const PAPERS = { a4l: { w: 277, h: 188, label: 'A4横' }, a4p: { w: 188, h: 275, label: 'A4縦' }, a3l: { w: 400, h: 275, label: 'A3横' }, a3p: { w: 275, h: 400, label: 'A3縦' } };
  const MM = 25.4 / 96; // 1px（CSS）= 0.2646mm
  function svgSlice(y0, h, wmm, hmm) {
    return diagramInfo.svg.replace(/viewBox="[^"]*" width="[^"]*" height="[^"]*"/, `viewBox="0 ${y0} ${diagramInfo.W} ${h}" width="${wmm.toFixed(1)}mm" height="${hmm.toFixed(1)}mm"`);
  }
  function buildPrint() {
    const pr = $('#diagramPrint'); const info = $('#dg-printinfo');
    if (!diagramInfo) { pr.innerHTML = ''; info.textContent = ''; return; }
    const { W, H, boxes } = diagramInfo;
    const wmm = W * MM, hmm = H * MM;
    const paper = state.diagram.paper || 'auto', mode = state.diagram.printMode || 'fit';
    let html = '', key, msg;
    if (mode === 'fit') {
      const cands = paper === 'auto' ? ['a4l', 'a4p'] : [paper];
      let best = null;
      cands.forEach(k => { const sc = Math.min(1, PAPERS[k].w / wmm, PAPERS[k].h / hmm); if (!best || sc > best.sc) best = { k, sc }; });
      key = best.k;
      html = `<div class="pgslice">${svgSlice(0, H, wmm * best.sc, hmm * best.sc)}</div>`;
      msg = `印刷：${PAPERS[key].label}・1ページ（${Math.round(best.sc * 100)}%）`;
    } else {
      key = paper === 'auto' ? (wmm <= PAPERS.a4p.w ? 'a4p' : 'a4l') : paper;
      const sc = Math.min(1, PAPERS[key].w / wmm);
      const pageH = PAPERS[key].h / (MM * sc);
      const inside = y => boxes.some(([a, b]) => y > a && y < b);
      const cuts = [...new Set(boxes.flatMap(([a, b]) => [a - 6, b + 6]))].filter(y => y > 0 && y < H && !inside(y)).sort((a, b) => a - b);
      const slices = [];
      let y0 = 0;
      while (y0 < H - 1) {
        const limit = y0 + pageH;
        let end = H;
        if (limit < H) {
          const ok = cuts.filter(y => y > y0 + 40 && y <= limit);
          end = ok.length ? ok[ok.length - 1] : limit; // 枠の間で切れないほど大きい枠は、やむを得ず途中で切る
        }
        slices.push([y0, end]); y0 = end;
      }
      html = slices.map(([a, b]) => `<div class="pgslice">${svgSlice(a, b - a, wmm * sc, (b - a) * MM * sc)}</div>`).join('');
      msg = `印刷：${PAPERS[key].label}・${slices.length}ページ（${Math.round(sc * 100)}%）`;
    }
    pr.className = 'pg-' + key; setPageSize();
    pr.innerHTML = html;
    info.textContent = msg;
  }
  window.addEventListener('beforeprint', () => { if (tab === 'diagram') buildPrint(); });
  function lastMarital(a, b) {
    const evs = state.events.filter(e => (e.type === 'marriage' || e.type === 'divorce') && ((e.a === a && e.b === b) || (e.a === b && e.b === a))).sort((x, y) => (x.date || '') < (y.date || '') ? -1 : 1);
    const last = evs[evs.length - 1];
    const ms = evs.filter(e => e.type === 'marriage').length;
    if (last && last.type === 'divorce') return '離婚' + (last.date ? `（${wa(last.date)}）` : '');
    if (ms > 1) return '再婚';
    return '';
  }
  function autoZoku(id, F) {
    const r = state.rootId; if (id === r) return '';
    const T = (F.death(r) || {}).date || state.opts.baseDate || today();
    if (F.partnersEver(r).includes(id)) { const p = P(id); return p.sex === 'F' ? '妻' : p.sex === 'M' ? '夫' : '配偶者'; }
    const pl = F.parentsEver(id).find(x => x.id === r);
    if (pl) return pl.kind === 'adopt' ? '養子' : (P(id).sex === 'M' ? '男' : P(id).sex === 'F' ? '女' : '子');
    const mine = F.parentsEver(r).find(x => x.id === id);
    if (mine) return mine.kind === 'adopt' ? (P(id).sex === 'F' ? '養母' : '養父') : (P(id).sex === 'F' ? '母' : P(id).sex === 'M' ? '父' : '親');
    return '';
  }
  function renderDiagram() {
    migrateDiagram(state.diagram);
    const res = computeDiagram();
    const el = $('#diagramBox');
    $('#dg-show').checked = state.diagram.showShare; $('#dg-addr').checked = state.diagram.addr; $('#dg-honseki').checked = state.diagram.honseki; $('#dg-frame').checked = state.diagram.frame;
    $('#dg-author').value = state.doc.author || ''; $('#dg-created').value = state.doc.created || '';
    $('#dg-paper').value = state.diagram.paper || 'auto'; $('#dg-pmode').value = state.diagram.printMode || 'fit';
    if (!res || res.error) { el.innerHTML = '<p class="muted">被相続人を選択してください。</p>'; diagramInfo = null; buildPrint(); return; }
    // 関係する相続ごとの計算方法（具体的事情がない相続は法定相続で計算のみ）
    const ests = res.estates.filter(e => !e.presumptive);
    $('#dg-calc').innerHTML = ests.length ? `<span class="hint">計算方法：</span>` + ests.map(e => {
      const can = !e.inkyo && hasConcrete(e.key), v = e.concrete ? 'concrete' : 'legal';
      return `<label>${esc(decLabel(e.key))}の相続<select class="dg-calc" data-d="${esc(e.key)}" ${state.diagram.showShare && can ? '' : 'disabled'}><option value="legal" ${v === 'legal' ? 'selected' : ''}>法定相続で計算</option>${can ? `<option value="concrete" ${v === 'concrete' ? 'selected' : ''}>具体的事情を考慮して計算</option>` : ''}</select>${can ? '' : '<small class="muted">（具体的事情の入力なし）</small>'}</label>`;
    }).join('') : '';
    $$('.dg-calc').forEach(sl => sl.onchange = () => { setCalc(sl.dataset.d, sl.value, ests); save(); renderDiagram(); });
    el.innerHTML = buildDiagram(res, Object.assign({}, state.diagram, { legalRes: res.estates.some(e => e.concrete) ? compute('legal') : null }));
    buildPrint();
  }

  // ===== 法定相続情報一覧図（不動産登記規則247条） =====
  // 戸籍の記載だけで作る：相続放棄・欠格・遺言・遺産分割は反映せず、廃除（戸籍に記載）は反映する。被相続人1人ごとに作る
  const KANSU = ['長', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  function ichiranCompute() {
    if (!state.rootId || !P(state.rootId)) return null;
    try { return E.computeAll(state, state.rootId, { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {}, today: today(), kosekiOnly: true }); }
    catch (e) { console.error(e); return { error: String(e) }; }
  }
  // 被相続人との続柄（style：koseki＝戸籍の続柄、ko＝「子」「配偶者」等）
  function ichiranZoku(h, dec, F, style) {
    const id = h.id, p = P(id) || {}, sex = p.sex;
    const kinds = h.multi || [h.kind];
    const kind = kinds.includes('child') ? 'child' : kinds.includes('daishu') ? 'daishu' : kinds[0];
    if (style === 'koseki' && dec === E.baseId(state.rootId) && p.zokugara && kind !== 'spouse') return p.zokugara;
    const bySex = (m, f, u) => sex === 'M' ? m : sex === 'F' ? f : u;
    const g = (h.path || []).length - 2;
    switch (kind) {
      case 'spouse': return style === 'ko' ? '配偶者' : bySex('夫', '妻', '配偶者');
      case 'child': case 'kadoku': {
        const link = F.parentsEver(id).find(x => x.id === dec);
        if (!link) return kind === 'kadoku' ? '家督相続人' : '子';
        if (style === 'ko') return '子';
        if (link.kind === 'adopt') return bySex('養子', '養女', '養子');
        if (!sex) return '子';
        if (!F.isLegit(id)) return bySex('男', '女', '子');
        const other = F.parentsEver(id).find(x => x.id !== dec && x.kind !== 'adopt');
        const sibs = state.persons.map(q => q.id).filter(c => (P(c) || {}).sex === sex && F.parentsEver(c).some(x => x.id === dec && x.kind !== 'adopt')
          && (other ? F.parentsEver(c).some(x => x.id === other.id && x.kind !== 'adopt') : true) && F.isLegit(c))
          .sort((a, b) => (F.birthDate(a) || '9') < (F.birthDate(b) || '9') ? -1 : 1);
        const i = sibs.indexOf(id);
        return i >= 0 && i < KANSU.length ? KANSU[i] + bySex('男', '女', '') : bySex('男', '女', '子');
      }
      case 'daishu': return g >= 3 ? '玄孫' : g === 2 ? '曾孫' : '孫';
      case 'ascendant': {
        const link = F.parentsEver(dec).find(x => x.id === id);
        if (h.deg === 1) return link && link.kind === 'adopt' ? bySex('養父', '養母', '養親') : bySex('父', '母', '親');
        return h.deg === 2 ? bySex('祖父', '祖母', '祖父母') : bySex('曾祖父', '曾祖母', '曾祖父母');
      }
      case 'sibling': {
        const a = F.birthDate(id), b = F.birthDate(dec);
        if (!sex || !a || !b) return '兄弟姉妹';
        return a < b ? bySex('兄', '姉', '') : bySex('弟', '妹', '');
      }
      case 'nephew': return (h.path || []).length > 3 ? '兄弟姉妹の孫' : bySex('甥', '姪', '甥姪');
      default: return h.role || '';
    }
  }
  // 代襲の場合の被代襲者の表示（氏名は書かず、死亡日を付す。廃除による代襲は死亡日なし）
  function hidaishuLines(h, F) {
    if (!['daishu', 'nephew', 'kadoku'].includes(h.kind)) return [];
    return (h.path || []).slice(1, -1).map(x => {
      const d = F.death(x);
      return d && d.date ? `被代襲者（${wa(d.date)}死亡）` : '被代襲者';
    });
  }
  function buildIchiran(est, F, opt) {
    const dec = est.decId, dp = P(dec) || {};
    const ILH = 17, IBW = 225, ICOL = 270, IPAD = 26, IGAP = 24;
    const heirs = est.heirs.slice();
    const spouses = heirs.filter(h => (h.multi || [h.kind]).includes('spouse'));
    const others = heirs.filter(h => !spouses.includes(h));
    const lineOf = (h, tree) => {
      // 法務局の記載例の順：住所・出生・（続柄）・氏名（申出人は「（申出人）」を併記）。代襲者は続柄を「（孫・代襲者）」とする
      const L = [];
      if (!tree) hidaishuLines(h, F).forEach(t => L.push({ t, cls: 'sub' }));
      const p = P(h.id) || {};
      if (opt.addr && p.address) wrap('住所　' + p.address, 18).forEach(t => L.push({ t, cls: 'sub' }));
      const b = F.birthDate(h.id); if (b) L.push({ t: '出生　' + wa(b) });
      if (h.kind === 'sibling' && h.full === false) L.push({ t: '（父母の一方のみを同じくする）', cls: 'sub' });
      const daishu = h.kind === 'daishu' || h.kind === 'nephew';
      // 明治民法の相続は、続柄に家督相続人又は遺産相続人である旨を併記する（法務局の記載例）
      const zk = ichiranZoku(h, dec, F, opt.zoku);
      const kind1 = est.order === 'kadoku' ? (zk === '家督相続人' ? '' : '・家督相続人') : est.period.key === 'P1' ? '・遺産相続人' : '';
      L.push({ t: `（${zk}${daishu ? '・代襲者' : ''}${kind1}）`, cls: 'role' });
      L.push({ t: p.name + (h.id === opt.applicant ? '（申出人）' : ''), cls: 'name' });
      return L;
    };
    const decLines = () => {
      const L = [];
      // 隠居による家督相続：被相続人は生存しているので、最後の住所は書かず、本籍は隠居時の本籍とし、死亡に代えて隠居の年月日を書く（法務局の記載例）
      if (dp.address && !est.inkyo) { L.push({ t: '最後の住所', cls: 'sub' }); wrap(dp.address, 18).forEach(t => L.push({ t, cls: 'sub' })); }
      if (opt.honseki && dp.honseki) { L.push({ t: est.inkyo ? '隠居時の本籍' : '最後の本籍', cls: 'sub' }); wrap(dp.honseki, 18).forEach(t => L.push({ t, cls: 'sub' })); }
      const b = F.birthDate(dec); if (b) L.push({ t: '出生　' + wa(b) });
      if (est.inkyo) L.push({ t: '隠居　' + wa(est.T.date) });
      else { const d = F.death(dec); if (d) L.push({ t: '死亡　' + wa(d.date) }); }
      L.push({ t: '（被相続人）', cls: 'role' });
      L.push({ t: dp.name, cls: 'name' });
      return L;
    };
    const bh = L => L.length * ILH + 12;
    const nodes = [], lines = [];
    const top = 84;
    let maxY = top;
    {
      // 図（家系図形式）。列挙形式は作らない
      const order = est.order;
      const x0 = IPAD, x1 = IPAD + ICOL;
      const stack = (x, y, list) => list.map(h => { const L = lineOf(h, true); const n = { x, y, L, w: IBW, h }; nodes.push(n); y += bh(L) + 16; return n; });
      const firstLineY = n => n.y + 12 - 4;
      // 相続人の経路（被相続人→被代襲者→代襲者）から、被代襲者を枠として挟んだ木を作る
      const buildItems = list => {
        const top = [], topMap = new Map();
        list.forEach(h => {
          const path = h.path && h.path.length >= 2 ? h.path : [dec, h.id];
          let level = top, lvMap = topMap;
          for (let i = 1; i < path.length; i++) {
            const id = path[i];
            if (!lvMap.has(id)) { const it = { id, h: null, kids: [], kmap: new Map() }; lvMap.set(id, it); level.push(it); }
            const it = lvMap.get(id);
            if (i === path.length - 1) it.h = h;
            level = it.kids; lvMap = it.kmap;
          }
        });
        const sortRec = arr => { arr.sort((a, b) => (F.birthDate(a.id) || '9') < (F.birthDate(b.id) || '9') ? -1 : 1); arr.forEach(x => sortRec(x.kids)); };
        sortRec(top);
        return top;
      };
      const HBW = 215, HCOL = 245; // 被代襲者の枠
      function placeItem(it, x, y) {
        let L, w;
        if (it.h) { L = lineOf(it.h, true); w = IBW; }
        else {
          // 被代襲者：氏名は書かず「被代襲者」「（年月日死亡）」の2行（廃除による代襲は死亡日がない）
          const d = F.death(it.id);
          L = [{ t: '被代襲者' }].concat(d && d.date ? [{ t: `（${wa(d.date)}死亡）` }] : []);
          w = Math.min(HBW, 8 + Math.max(...L.map(l => [...l.t].reduce((v, ch) => v + (ch.charCodeAt(0) < 256 ? 7 : 12.5), 0))));
        }
        const n = { x, y, L, w, h: it.h }; nodes.push(n);
        let bottom = y + bh(L);
        if (it.kids.length) {
          const cx = x + (it.h ? ICOL : HCOL);
          let ky = y; const kn = [];
          it.kids.forEach(k => { const r = placeItem(k, cx, ky); kn.push(r.n); ky = r.bottom + 16; bottom = Math.max(bottom, r.bottom); });
          const tx = cx - 20, oy = firstLineY(n) + 4;
          const ys = kn.map(m => firstLineY(m) + 4).concat([oy]);
          lines.push({ x1: x + (it.h ? IBW : w + 2), y1: oy, x2: tx, y2: oy });
          lines.push({ x1: tx, y1: Math.min(...ys), x2: tx, y2: Math.max(...ys) });
          kn.forEach(m => lines.push({ x1: tx, y1: firstLineY(m) + 4, x2: cx, y2: firstLineY(m) + 4 }));
        }
        return { n, bottom };
      }
      const placeItems = (x, y, items) => { const out = []; items.forEach(it => { const r = placeItem(it, x, y); out.push(r); y = r.bottom + 16; }); return out; };
      const placeCouple = (x, y) => {
        const dl = decLines(); const dn = { x, y, L: dl, w: IBW }; nodes.push(dn);
        let cy = y + bh(dl);
        const sps = [];
        spouses.forEach(h => { cy += IGAP; const L = lineOf(h); const n = { x, y: cy, L, w: IBW, h }; nodes.push(n); sps.push(n); cy += bh(L); });
        let prev = dn;
        sps.forEach(n => { lines.push({ dbl: true, x1: x + 24, y1: prev.y + bh(prev.L) - 2, x2: x + 24, y2: n.y - 2 }); prev = n; });
        return { dn, sps, bottom: cy };
      };
      if (order === 2) {
        // 直系尊属：左に尊属（父・母の順）、右に被相続人（と配偶者）
        const ascKey = h => (h.deg || 1) * 10 + ((P(h.id) || {}).sex === 'F' ? 1 : 0);
        const asc = stack(x0, top, others.slice().sort((p, q) => ascKey(p) - ascKey(q)));
        if (asc.length >= 2 && F.partnersEver(asc[0].h.id).includes(asc[1].h.id)) lines.push({ dbl: true, x1: x0 + 24, y1: asc[0].y + bh(asc[0].L) - 2, x2: x0 + 24, y2: asc[1].y - 2 });
        const c = placeCouple(x1, top);
        const ty = firstLineY(c.dn) + 4;
        const tx = x1 - 22;
        const oys = asc.length >= 2 && F.partnersEver(asc[0].h.id).includes(asc[1].h.id) ? [[x0 + 24, (asc[0].y + bh(asc[0].L) + asc[1].y) / 2 - 2]].concat(asc.slice(2).map(n => [x0 + IBW, firstLineY(n) + 4])) : asc.map(n => [x0 + IBW, firstLineY(n) + 4]);
        oys.forEach(([ox, oy]) => lines.push({ x1: ox, y1: oy, x2: tx, y2: oy }));
        const ys = oys.map(o => o[1]).concat([ty]);
        lines.push({ x1: tx, y1: Math.min(...ys), x2: tx, y2: Math.max(...ys) });
        lines.push({ x1: tx, y1: ty, x2: x1, y2: ty });
        maxY = Math.max(c.bottom, ...asc.map(n => n.y + bh(n.L)));
      } else if (order === 3) {
        // 兄弟姉妹：被相続人と兄弟姉妹（甥姪）を出生順に同じ列に並べて左の線で結び、配偶者は被相続人の右に置く
        const decB = F.birthDate(dec) || '9';
        const items = buildItems(others);
        const before = items.filter(it => (F.birthDate(it.id) || '9') < decB), after = items.filter(it => !((F.birthDate(it.id) || '9') < decB));
        let yy = top; const sib = []; let sibBottom = top;
        placeItems(x1, yy, before).forEach(r => { sib.push(r.n); yy = r.bottom + 16; sibBottom = r.bottom; });
        const dl = decLines(); const dn = { x: x1, y: yy, L: dl, w: IBW }; nodes.push(dn);
        let bottom = yy + bh(dl);
        const x2 = x1 + ICOL;
        let sy = yy;
        spouses.forEach(h => {
          const L = lineOf(h); const n = { x: x2, y: sy, L, w: IBW, h }; nodes.push(n);
          const ly = sy === yy ? firstLineY(dn) + 4 : firstLineY(n) + 4;
          lines.push({ dbl: true, h: true, x1: x1 + IBW - 8, y1: ly, x2: x2, y2: ly });
          sy = n.y + bh(L) + 12; bottom = Math.max(bottom, n.y + bh(L));
        });
        placeItems(x1, bottom + 16, after).forEach(r => { sib.push(r.n); sibBottom = Math.max(sibBottom, r.bottom); });
        const tx = x1 - 22;
        const ys = [firstLineY(dn) + 4].concat(sib.map(n => firstLineY(n) + 4));
        lines.push({ x1: tx, y1: Math.min(...ys), x2: tx, y2: Math.max(...ys) });
        ys.forEach(y => lines.push({ x1: tx, y1: y, x2: x1, y2: y }));
        maxY = Math.max(bottom, sibBottom);
      } else {
        // 子（代襲者を含む）・家督相続人・配偶者のみ
        const c = placeCouple(x0, top);
        // 被相続人だけの子（前婚の子・婚姻外の子等）を上に、配偶者との子をその下に並べ、線が交差しないようにする
        const items = buildItems(others);
        const spOf = it => c.sps.find(s => F.parentsEver(it.id).some(x => x.id === s.h.id)) || null;
        const decOnly = items.filter(it => !spOf(it));
        const bySp = c.sps.map(s => items.filter(it => spOf(it) === s));
        const placed = placeItems(x1, top, decOnly.concat(...bySp));
        const ks = placed.map(r => r.n);
        const tx = x1 - 22;
        const groups = [];
        if (decOnly.length) groups.push({ ox: x0 + IBW, oy: firstLineY(c.dn) + 4, kids: ks.slice(0, decOnly.length), bx: tx });
        let off = decOnly.length;
        c.sps.forEach((s, i) => {
          const kids = ks.slice(off, off + bySp[i].length); off += bySp[i].length; if (!kids.length) return;
          const upper = i === 0 ? c.dn : c.sps[i - 1];
          groups.push({ ox: x0 + 24, oy: (upper.y + bh(upper.L) + s.y) / 2 - 2, kids, bx: tx - 9 * (i + (decOnly.length ? 1 : 0)) });
        });
        groups.forEach(g => {
          const bx = g.bx;
          const ys = g.kids.map(n => firstLineY(n) + 4).concat([g.oy]);
          lines.push({ x1: g.ox, y1: g.oy, x2: bx, y2: g.oy });
          lines.push({ x1: bx, y1: Math.min(...ys), x2: bx, y2: Math.max(...ys) });
          g.kids.forEach(n => lines.push({ x1: bx, y1: firstLineY(n) + 4, x2: x1, y2: firstLineY(n) + 4, dash: !!n.h && n.h.kind === 'child' && F.parentsEver(n.h.id).some(x => x.id === dec && x.kind === 'adopt') }));
        });
        maxY = Math.max(c.bottom, ...placed.map(r => r.bottom));
      }
    }
    const W = Math.max(IPAD * 2 + ICOL + IBW, ...nodes.map(n => n.x + (n.w || 0) + IPAD));
    let y = maxY + 30;
    const foot = [];
    foot.push({ t: '以下余白', x: W - IPAD - 70, y }); y += 34;
    if (opt.noFoot) y -= 14;
    const created = state.doc.created ? (wa(parseDate(state.doc.created) || '') || state.doc.created) : wa(today());
    if (!opt.noFoot) {
    foot.push({ t: '作成日：' + created, x: IPAD, y }); y += 20;
    if (opt.applicant && opt.applicantVia) { foot.push({ t: `申出人：${nm(opt.applicant)}（${decLabel(opt.applicantVia)}の${E.isInkyoKey(opt.applicantVia) ? '家督相続人' : '相続人'}）`, x: IPAD, y }); y += 20; }
    const au = ichiranAuthor(opt);
    // 記載例：「作成者：住所 …」の次の行に「氏名 …」
    // 作成者が申出人と異なるときは資格を書く（親族は「（親族）」、資格者代理人は資格名）
    if (au.addr) {
      wrap('住所　' + au.addr, 36).forEach((t, i) => { foot.push({ t: (i === 0 ? '作成者：' : '') + t, x: IPAD + (i === 0 ? 0 : 56), y }); y += 18; });
      foot.push({ t: '氏名　' + au.label, x: IPAD + 56, y }); y += 20;
    } else { foot.push({ t: '作成者：氏名　' + au.label, x: IPAD, y }); y += 20; }
    }
    const H = y + 20;
    const svgOpen = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${esc(String(w))} ${esc(String(h))}" width="${esc(String(w))}" height="${esc(String(h))}" font-family="'Noto Serif JP','Yu Mincho','Hiragino Mincho ProN',serif" font-size="12.5"><rect width="100%" height="100%" fill="#fff"/>`;
    const head = (w, page) => `<text x="${esc(String(w / 2))}" y="40" font-size="18" font-weight="700" text-anchor="middle">${esc('被相続人　' + (dp.name || '') + '　法定相続情報')}</text>`
      + (page ? `<text x="${esc(String(w - IPAD))}" y="66" font-size="13" text-anchor="end">${esc(page)}</text>` : '');
    let body = '';
    lines.forEach(l => {
      if (l.dbl) { const o = 1.6; body += l.h ? `<line x1="${l.x1}" y1="${l.y1 - o}" x2="${l.x2}" y2="${l.y2 - o}" stroke="#000"/><line x1="${l.x1}" y1="${l.y1 + o}" x2="${l.x2}" y2="${l.y2 + o}" stroke="#000"/>` : `<line x1="${l.x1 - o}" y1="${l.y1}" x2="${l.x2 - o}" y2="${l.y2}" stroke="#000"/><line x1="${l.x1 + o}" y1="${l.y1}" x2="${l.x2 + o}" y2="${l.y2}" stroke="#000"/>`; return; }
      body += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#000" ${l.dash ? 'stroke-dasharray="5 3"' : ''}/>`;
    });
    nodes.forEach(n => {
      if (!n.plain) body += `<rect x="${n.x}" y="${n.y - 2}" width="${n.w}" height="${esc(String(bh(n.L)))}" fill="#fff"/>`;
      n.L.forEach((ln, i) => {
        const st = ln.cls === 'name' ? 'font-size="15" font-weight="700"' : ln.cls === 'head' ? 'font-size="14" font-weight="700"' : ln.cls === 'sub' ? 'font-size="11.5"' : '';
        body += `<text x="${n.x + 6}" y="${esc(String(n.y + 12 + i * ILH))}" ${st}>${esc(ln.t)}</text>`;
      });
    });
    // 末尾（以下余白・作成日・作成者）：dx・dy だけずらして書く。「以下余白」（right）は右寄せの位置を用紙の幅に合わせる
    foot[0].right = true;
    const footTop = maxY + 30 - 16;
    const footSvg = (dx, dy, w) => foot.map(f => `<text x="${esc(String(f.right ? (w || W) - IPAD - 70 : f.x + dx))}" y="${esc(String(f.y + dy))}" font-size="12">${esc(f.t)}</text>`).join('');
    const s = svgOpen(W, H) + head(W, opt.page) + body + footSvg(0, 0) + '</svg>';
    // 複数ページに分けるための形（枠・線・末尾の位置）
    const geo = { top, maxY, footTop, footH: H - 20 - footTop, boxes: nodes.map(n => ({ x: n.x, y: n.y - 2, w: n.w, h: bh(n.L) })), lines, body, head, footSvg, svgOpen };
    return { svg: s, W, H, geo };
  }
  // 作成者：申出人が自分で作成するときは、申出人の氏名・住所を転記する
  // 作成者の種別：self＝申出人本人、kin＝相続人（申出人の親族）、pro＝資格者代理人（戸籍法10条の2第3項に掲げる者）
  // 委任による代理人は、申出人の親族又は戸籍法10条の2第3項に掲げる者に限る（不動産登記規則247条2項2号）
  const QUALS = ['弁護士', '司法書士', '土地家屋調査士', '税理士', '社会保険労務士', '弁理士', '海事代理士', '行政書士'];
  const authorType = opt => ['self', 'kin', 'pro'].includes(opt.authorType) ? opt.authorType : (opt.selfAuthor ? 'self' : 'pro');
  function ichiranAuthor(opt) {
    const t = authorType(opt);
    if (t === 'self') { const a = P(opt.applicant) || {}; return { type: t, self: true, name: a.name || '', addr: a.address || '', label: a.name || '' }; }
    if (t === 'kin') { const a = P(opt.authorKin) || {}; return { type: t, self: false, kin: true, name: a.name || '', addr: a.address || '', label: a.name ? a.name + '（親族）' : '' }; }
    const q = QUALS.includes(opt.authorQual) ? opt.authorQual : '';
    const name = state.doc.author || '';
    return { type: t, self: false, name, addr: opt.authorAddr || '', qual: q, label: (q ? q + '　' : '') + name };
  }
  let ichiranInfo = null;
  // 印刷：A4縦。下から約5cmは登記官の認証文のために空ける（@page の下余白50mm）
  const ICHIRAN_AREA = { w: 180, h: 232 };
  // ===== 法定相続情報一覧図を等倍で複数ページに分ける（法務局の記載例「法定相続情報一覧図が複数枚にわたる場合」の形） =====
  // 枠の途中では切らず、枠と枠の間で区切る。区切りをまたぐ線には、前のページの線の端に「（2／3）①へ続く」、
  // 次のページの線の始まりに「①」と書く。各ページの上に「被相続人　○○　法定相続情報」と「1／3」を書き、
  // 続くページの下には「以下余白」を書く。作成日・作成者は最後のページに書く。
  // 横に長いときは列の間で縦に区切り（左から右へ）、縦に長いときは枠の間で横に区切る（上から下へ）
  const IC_HEAD = 84, IC_TOPM = 24, IC_BOTM = 50, IC_LM = 30, IC_RM = 124;
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const circ = n => n <= 20 ? CIRC[n - 1] : `(${n})`;
  function ichiranSplit(o) {
    const g = o.geo, PW = ICHIRAN_AREA.w / MM, PH = ICHIRAN_AREA.h / MM;
    const inBox = (v, a, b) => v > a && v < b;
    // 横の区切り（列の間）：枠の右端の少し右で、どの枠の中でもない位置
    const xCuts = [...new Set(g.boxes.map(b => b.x + b.w + 4))].filter(x => !g.boxes.some(b => inBox(x, b.x, b.x + b.w))).sort((a, b) => a - b);
    const bands = []; let x0 = 0;
    while (true) {
      const room = PW - (x0 > 0 ? IC_LM : 0);
      if (o.W - x0 <= room) { bands.push([x0, o.W]); break; }
      const ok = xCuts.filter(x => x > x0 + 100 && x <= x0 + room - IC_RM);
      // 一番右の列の間の中では、またぐ線（「①へ続く」を付ける線）が少ない位置を選ぶ
      const cross = x => g.lines.filter(l => l.y1 === l.y2 && Math.min(l.x1, l.x2) < x && Math.max(l.x1, l.x2) > x).length;
      let end;
      if (ok.length) {
        const r = ok[ok.length - 1], gap = ok.filter(x => !g.boxes.some(b => b.x > x && b.x < r));
        end = gap.reduce((a, x) => cross(x) < cross(a) ? x : a, r);
      } else end = x0 + room - IC_RM; // 列の間で区切れないほど広い枠は、やむを得ず途中で切る
      bands.push([x0, end]); x0 = end;
    }
    const yStart = g.top - 8, yEnd = g.maxY + 6;
    const pages = [];
    bands.forEach(([bx0, bx1], bi) => {
      const bb = g.boxes.filter(b => b.x < bx1 && b.x + b.w > bx0);
      // 配偶者との二重線では区切らない（夫婦の枠を同じページに置く）
      const keep = bb.map(b => [b.y, b.y + b.h]).concat(g.lines.filter(l => l.dbl && !l.h && l.x1 > bx0 && l.x1 < bx1).map(l => [Math.min(l.y1, l.y2), Math.max(l.y1, l.y2)]));
      const yCuts = [...new Set(bb.flatMap(b => [b.y - 6, b.y + b.h + 6]))].filter(y => y > yStart && y < yEnd && !keep.some(([a, b]) => inBox(y, a, b))).sort((a, b) => a - b);
      let y0 = yStart;
      while (true) {
        const room = PH - IC_HEAD - (y0 > yStart ? IC_TOPM : 0);
        if (yEnd - y0 <= room) { pages.push({ band: bi, x0: bx0, x1: bx1, y0, y1: yEnd }); break; }
        const ok = yCuts.filter(y => y > y0 + 40 && y <= y0 + room - IC_BOTM);
        const end = ok.length ? ok[ok.length - 1] : y0 + room - IC_BOTM;
        pages.push({ band: bi, x0: bx0, x1: bx1, y0, y1: end }); y0 = end;
      }
    });
    pages.forEach(pg => { pg.outs = []; pg.ins = []; });
    let mk = 0;
    // 縦の線が横の区切りをまたぐとき（同じ列の、上のページから下のページへ）
    pages.forEach((pg, i) => {
      const nx = pages[i + 1]; if (!nx || nx.band !== pg.band) return;
      g.lines.filter(l => l.x1 === l.x2 && l.x1 > pg.x0 && l.x1 < pg.x1 && Math.min(l.y1, l.y2) < pg.y1 && Math.max(l.y1, l.y2) > pg.y1).forEach(l => {
        const m = ++mk; pg.outs.push({ m, to: i + 1, v: true, x: l.x1 }); nx.ins.push({ m, v: true, x: l.x1 });
      });
    });
    // 横の線が縦の区切り（列の間）をまたぐとき（左のページから右のページへ）
    bands.slice(0, -1).forEach(([, cx], bi) => {
      g.lines.filter(l => l.y1 === l.y2 && Math.min(l.x1, l.x2) < cx && Math.max(l.x1, l.x2) > cx).forEach(l => {
        const y = l.y1, fi = pages.findIndex(p => p.band === bi && y >= p.y0 && y < p.y1), ti = pages.findIndex(p => p.band === bi + 1 && y >= p.y0 && y < p.y1);
        if (fi < 0 || ti < 0) return;
        const m = ++mk; pages[fi].outs.push({ m, to: ti, v: false, y }); pages[ti].ins.push({ m, v: false, y });
      });
    });
    // 作成日・作成者：最後のページに入らなければ、もう1ページ
    const last = pages[pages.length - 1];
    const usedLast = IC_HEAD + (last.y0 > yStart ? IC_TOPM : 0) + (last.y1 - last.y0);
    if (usedLast + g.footH + 16 <= PH) last.foot = true; else pages.push({ footOnly: true, outs: [], ins: [], foot: true });
    return { pages, PW, PH, marks: mk };
  }
  // ページの SVG を作る（n：通しのページ番号、N：総ページ数、mOff：「①」等の番号の通しの起点）
  let icClip = 0;
  function ichiranPageSvg(o, sp, k, n, N, mOff) {
    const g = o.geo, pg = sp.pages[k], { PW, PH } = sp;
    let s = g.svgOpen(PW, PH) + g.head(PW, N > 1 ? `${n}／${N}` : '');
    if (pg.footOnly) return s + g.footSvg(0, IC_HEAD + 10 - g.footTop, PW) + '</svg>';
    const top = IC_HEAD + (pg.ins.some(x => x.v) ? IC_TOPM : 0);
    const dx = (pg.x0 > 0 ? IC_LM : 0) - pg.x0, dy = top - pg.y0;
    const id = `icc${++icClip}`;
    s += `<defs><clipPath id="${esc(id)}"><rect x="${esc(String(pg.x0))}" y="${esc(String(pg.y0))}" width="${esc(String(pg.x1 - pg.x0))}" height="${esc(String(pg.y1 - pg.y0))}"/></clipPath></defs>`;
    s += `<g transform="translate(${esc(String(dx))},${esc(String(dy))})"><g clip-path="url(#${esc(id)})">${g.body}</g></g>`;
    const txt = (x, y, t, anchor) => `<text x="${esc(String(x))}" y="${esc(String(y))}" font-size="12" text-anchor="${esc(anchor)}">${esc(t)}</text>`;
    const bottom = pg.y1 + dy;
    pg.ins.forEach(m => { s += m.v ? txt(m.x + dx - 5, top - 6, circ(m.m + mOff), 'end') : txt(IC_LM - 4, m.y + dy + 4, circ(m.m + mOff), 'end'); });
    pg.outs.forEach(m => {
      const label = `（${n - k + m.to}／${N}）${circ(m.m + mOff)}へ続く`;
      if (m.v) { const x = m.x + dx; s += x > 140 ? txt(x - 5, bottom + 16, label, 'end') : txt(x + 5, bottom + 16, label, 'start'); }
      else s += txt(pg.x1 + dx + 4, m.y + dy + 4, label, 'start');
    });
    if (pg.foot) s += g.footSvg(0, bottom + 30 - g.footTop, PW); // 作成日・作成者は用紙の左端から
    else s += txt(PW - 26 - 70, Math.min(PH - 8, bottom + 40), '以下余白', 'start');
    return s + '</svg>';
  }
  function renderIchiran() {
    const el = $('#ichiranBox'), notes = $('#ichiranNotes'), pr = $('#ichiranPrint');
    const io = state.ichiran;
    $('#ic-zoku').value = io.zoku;
    $('#ic-addr').checked = io.addr; $('#ic-honseki').checked = io.honseki; $('#ic-created').value = state.doc.created || '';
    io.authorType = authorType(io);
    $('#ic-atype').value = io.authorType;
    $('#ic-aqual').innerHTML = '<option value="">（資格を選択）</option>' + QUALS.map(q => `<option value="${esc(q)}" ${q === io.authorQual ? 'selected' : ''}>${esc(q)}</option>`).join('');
    const showAuthor = () => {
      const au = ichiranAuthor(io);
      $('#ic-author').value = au.name; $('#ic-aaddr').value = au.addr;
      $('#ic-author').disabled = $('#ic-aaddr').disabled = au.type !== 'pro';
      $('#ic-akinw').hidden = au.type !== 'kin'; $('#ic-aqualw').hidden = au.type !== 'pro';
      $('#ic-aqual').classList.toggle('need', au.type === 'pro' && !au.qual);
      $('#ic-ininagw').hidden = au.type === 'self';
    };
    $('#ic-inin').checked = !!io.inin; $('#ic-ininag').checked = io.ininAgent !== false; $('#ic-ininname').checked = !!io.ininName; $('#ic-inincopies').value = io.ininCopies || '';
    $('#ic-ininopts').hidden = !io.inin;
    showAuthor();
    const res = ichiranCompute();
    const fail = msg => { el.innerHTML = `<p class="muted">${esc(msg)}</p>`; notes.innerHTML = ''; pr.innerHTML = ''; ichiranInfo = null; $('#ic-dec').innerHTML = ''; $('#ic-app').innerHTML = ''; };
    if (!res || res.error) return fail('被相続人を選択してください。');
    if (res.estates[0].presumptive) return fail('法定相続情報一覧図は、相続が開始した（被相続人が死亡した）場合に作るものです。選択中の人物は死亡していません。');
    const decs = res.estates.filter(e => !e.presumptive).map(e => e.key);
    if (!decs.includes(io.dec)) io.dec = decs[0];
    $('#ic-dec').innerHTML = decs.map((d, i) => `<option value="${esc(d)}" ${d === io.dec ? 'selected' : ''}>${esc(nm(d))}${E.isInkyoKey(d) ? '（隠居による家督相続）' : ''}${i === 0 ? '（被相続人）' : '（数次相続）'}</option>`).join('');
    const est = res.estates.find(e => e.key === io.dec);
    // 申出人の候補：一覧図の相続人のほか、被相続人より後に死亡（又は隠居）した相続人の地位を相続により承継した者（不動産登記規則247条1項）
    const succ = [];
    est.heirs.forEach(h => {
      if (!h.subsequent) return;
      const sub = res.estates.find(e => e.key === (h.subsequentInkyo ? E.inkyoKey(h.id) : h.id)); if (!sub) return;
      sub.heirs.forEach(x => { if (!est.heirs.some(y => y.id === x.id) && !succ.some(y => y.id === x.id)) succ.push({ id: x.id, via: sub.key }); });
    });
    // 申出人・作成者（親族）になれるのは、作成日（空欄なら今日）の時点で生存している者（一覧図に記載する相続人でも、既に死亡している者は申出をすることができない）
    const refDate = parseDate(state.doc.created || '') || today();
    const deadApp = est.heirs.map(h => h.id).concat(succ.map(x => x.id)).filter(id => deadOn(id, refDate));
    const aliveHeirs = est.heirs.filter(h => !deadOn(h.id, refDate)), aliveSucc = succ.filter(x => !deadOn(x.id, refDate));
    const deadSelApp = deadApp.includes(io.applicant) ? io.applicant : '';
    io.applicantVia = (aliveSucc.find(x => x.id === io.applicant) || {}).via || '';
    if (!aliveHeirs.some(h => h.id === io.applicant) && !io.applicantVia) io.applicant = '';
    $('#ic-app').innerHTML = '<option value="">（選択してください）</option>' + aliveHeirs.map(h => `<option value="${esc(h.id)}" ${h.id === io.applicant ? 'selected' : ''}>${esc(nm(h.id))}</option>`).join('')
      + aliveSucc.map(x => `<option value="${esc(x.id)}" ${x.id === io.applicant ? 'selected' : ''}>${esc(nm(x.id))}（${esc(decLabel(x.via))}の${E.isInkyoKey(x.via) ? '家督相続人' : '相続人'}）</option>`).join('');
    $('#ic-app').classList.toggle('need', !io.applicant);
    // 作成者（相続人）の候補：一覧図の相続人等のうち申出人以外
    const kins = aliveHeirs.map(h => h.id).concat(aliveSucc.map(x => x.id)).filter((x, i, a) => x !== io.applicant && a.indexOf(x) === i);
    const deadSelKin = io.authorKin && deadApp.includes(io.authorKin) ? io.authorKin : '';
    if (!kins.includes(io.authorKin)) io.authorKin = '';
    $('#ic-akin').innerHTML = '<option value="">（選択してください）</option>' + kins.map(x => `<option value="${esc(x)}" ${x === io.authorKin ? 'selected' : ''}>${esc(nm(x))}</option>`).join('');
    $('#ic-akin').classList.toggle('need', io.authorType === 'kin' && !io.authorKin);
    showAuthor();
    // 同一人について隠居による家督相続と死亡による遺産相続があるときは、1枚目に隠居、2枚目に死亡の一覧図を作る（法務局の記載例）
    const pid = est.decId, ikE = inkyoEv(pid), dE = deathEv(pid);
    const pairable = !!(ikE && dE && dE.date > ikE.date);
    $('#ic-pairw').hidden = !pairable; $('#ic-pair').checked = pairable && !!io.pair;
    let pages = [{ est, F: res.F }];
    if (pairable && io.pair) {
      const otherKey = est.inkyo ? pid : E.inkyoKey(pid);
      const r2 = E.computeAll(state, otherKey, { baseDate: state.opts.baseDate || today(), illegit2001: state.opts.illegit2001, illegit2001ByDec: state.opts.illegitByDec || {}, today: today(), kosekiOnly: true });
      const p2 = { est: r2.estates[0], F: r2.F };
      pages = est.inkyo ? [pages[0], p2] : [p2, pages[0]];
    }
    $('#ic-split').value = io.split === 'pages' ? 'pages' : 'fit';
    if (io.split === 'pages') {
      // 等倍で複数ページ：一覧図ごとに分け、ページ番号・「①」等は全体の通しにする
      const outs = pages.map((pg, i) => buildIchiran(pg.est, pg.F, Object.assign({}, io, { noFoot: i < pages.length - 1 })));
      const sps = outs.map(ichiranSplit), N = sps.reduce((a, x) => a + x.pages.length, 0);
      const svgs = []; let n = 0, mOff = 0;
      sps.forEach((sp, oi) => { sp.pages.forEach((pg, k) => svgs.push(ichiranPageSvg(outs[oi], sp, k, n + k + 1, N, mOff))); n += sp.pages.length; mOff += sp.marks; });
      ichiranInfo = { svg: svgs.join('\n'), W: sps[0].PW, H: sps[0].PH };
      el.innerHTML = svgs.map(x => `<div class="ic-prev">${x}</div>`).join('');
      // 印刷用は clipPath の id を別にする（画面の図は印刷時に display:none になり、そこにある clipPath は参照できないため）
      pr.innerHTML = svgs.map(x => `<div class="ic-page">${x.replace(/width="[^"]*" height="[^"]*"/, `width="${ICHIRAN_AREA.w}mm" height="${ICHIRAN_AREA.h}mm"`).replace(/\bicc(\d+)/g, 'iccp$1')}</div>`).join('');
      $('#ic-printinfo').textContent = `印刷：A4縦・${N}ページ（等倍${N > 1 ? '。枠の間で区切り、続く線に「①へ続く」等を付けます' : ''}）。下から約5cmは認証文のため空けています。`;
    } else {
      const outs = pages.map((pg, i) => buildIchiran(pg.est, pg.F, Object.assign({}, io, pages.length > 1 ? { page: `${i + 1}／${pages.length}`, noFoot: i < pages.length - 1 } : {})));
      const out = outs[outs.length - 1];
      ichiranInfo = { svg: outs.map(o => o.svg).join('\n'), W: out.W, H: out.H };
      el.innerHTML = outs.map(o => o.svg).join('<hr class="ic-sep">');
      const scs = outs.map(o => Math.min(1, ICHIRAN_AREA.w / (o.W * MM), ICHIRAN_AREA.h / (o.H * MM)));
      pr.innerHTML = outs.map((o, i) => `<div class="ic-page">${o.svg.replace(/width="[^"]*" height="[^"]*"/, `width="${(o.W * MM * scs[i]).toFixed(1)}mm" height="${(o.H * MM * scs[i]).toFixed(1)}mm"`)}</div>`).join('');
      $('#ic-printinfo').textContent = `印刷：A4縦・${outs.length}ページ（${scs.map(x => Math.round(x * 100) + '%').join('・')}）。下から約5cmは認証文のため空けています。`;
    }
    // 委任状（法務局の様式による）
    const ininWarn = renderInin(est, res.F).concat(renderMoushide(est, res));
    // 注意点（相続関係説明図との違い）
    const legal = compute('legal');
    const lst = [], must = [];
    const au0 = ichiranAuthor(io);
    const refW = state.doc.created ? '作成日' : '今日';
    if (deadSelApp) must.push(`申出人に選ばれていた${nm(deadSelApp)}は、${refW}（${wa(refDate)}）の時点で死亡しているので、申出人にできません。選択を外しました（死亡した相続人の地位を相続により承継した者は申出人になれます）。`);
    if (deadSelKin) must.push(`作成者（相続人）に選ばれていた${nm(deadSelKin)}は、${refW}（${wa(refDate)}）の時点で死亡しているので、作成者にできません。選択を外しました。`);
    if (deadApp.length) lst.push(`${deadApp.map(nm).join('・')}は、${refW}（${wa(refDate)}）の時点で死亡しているので、一覧図には記載しますが、申出人・作成者（相続人）の候補には出していません。`);
    if (au0.type === 'kin' && !io.authorKin) must.push('作成者（相続人）が選ばれていません。');
    if (au0.type === 'kin' && io.authorKin && !au0.addr) must.push(`作成者（${au0.name}）の住所が入力されていません。一覧図の作成者欄と、委任状の代理人の住所に使います。人物の「住所」に入力してください。`);
    if (au0.type === 'kin') lst.push('作成者を相続人の中から選んだときは、資格を「（親族）」と記載します。その者が申出人の親族（民法725条）であることを確認してください。委任による代理人は、申出人の親族又は戸籍法10条の2第3項に掲げる者（弁護士・司法書士・土地家屋調査士・税理士・社会保険労務士・弁理士・海事代理士・行政書士）に限られます（不動産登記規則247条2項2号）。');
    if (au0.type === 'pro' && !au0.qual) must.push('作成者の資格（弁護士・司法書士・土地家屋調査士・税理士・社会保険労務士・弁理士・海事代理士・行政書士）を選んでください。申出人以外の者が委任を受けて作成・申出をするときは、申出人の親族か、これらの資格者に限られます（不動産登記規則247条2項2号、戸籍法10条の2第3項）。');
    if (au0.type === 'pro' && !au0.name) must.push('作成者の氏名が入力されていません。');
    ininWarn.forEach(t => must.push(t));
    if (!io.applicant) must.push('申出人が選ばれていません。一覧図には申出人の記名が必要です（不動産登記規則247条3項1号）。申出人を選んでください' + (io.selfAuthor ? '（「作成者は申出人」の転記も、申出人を選ぶと行われます）。' : '。'));
    if (!ichiranAuthor(io).addr && au0.type !== 'kin') must.push('作成者の住所が入力されていません。法務局の記載例では、作成者は作成した日を記載し、自身の住所を記載の上、記名します。');
    const exL = legal && !legal.error ? (legal.estates.find(e => e.key === io.dec) || { excluded: [], heirs: [] }) : { excluded: [], heirs: [] };
    const renL = exL.excluded.filter(x => /放棄/.test(x.reason) && est.heirs.some(h => h.id === x.id)).map(x => nm(x.id));
    if (renL.length) lst.push(`相続放棄をした ${renL.join('・')} も、戸籍の記載に基づき相続人として記載しています。一覧図の写しには「相続放棄に関しては、本書面に記載されない」旨が付記されます。相続手続では、相続放棄申述受理証明書を併せて提出します。`);
    const kesL = exL.excluded.filter(x => /欠格/.test(x.reason) && est.heirs.some(h => h.id === x.id)).map(x => nm(x.id));
    if (kesL.length) lst.push(`相続欠格は戸籍に記載されないため、${kesL.join('・')} も相続人として記載しています。相続手続では、欠格を証する書面が別に必要です。`);
    const haiL = est.excluded.filter(x => /廃除/.test(x.reason)).map(x => nm(x.id));
    if (haiL.length) lst.push(`推定相続人から廃除された ${haiL.join('・')} は記載していません（廃除は戸籍に記載されます。平成29年4月17日法務省民二第292号通達）。`);
    const later = est.heirs.filter(h => { const d = res.F.death(h.id); return d && res.F.relDeath(h.id, est.T) === 1; }).map(h => nm(h.id));
    if (later.length) lst.push(`${later.join('・')} は被相続人より後に死亡していますが、相続開始の時の相続人として記載し、死亡の年月日は記載していません。その者の相続については、別に一覧図を作ります（上の「被相続人」で選べます）。`);
    if (decs.length > 1 && io.dec === decs[0]) lst.push(`数次相続があるため、${decs.slice(1).map(d => nm(d) + (E.isInkyoKey(d) ? '（隠居による家督相続）' : '')).join('・')} についても、それぞれ一覧図を作ります。`);
    if (pairable && !io.pair) lst.push(`${nm(pid)}については、隠居による家督相続と死亡による遺産相続の両方が生じています。原則として、1枚目に隠居による家督相続、2枚目に死亡による遺産相続の一覧図を作り、各一覧図に「1／2」「2／2」と書きます（法務局の記載例）。「隠居と死亡を2枚で作る」にチェックすると2枚で出力します。相続手続をとる財産が専ら隠居による家督相続で承継されている場合などは、死亡による遺産相続の一覧図は省略できます。`);
    if (est.inkyo) lst.push('隠居による家督相続の一覧図では、被相続人の欄に最後の住所は書かず、本籍は隠居時の本籍（又は最後の本籍）とし、死亡の年月日に代えて隠居の年月日を書きます。相続人の続柄には家督相続人である旨を併記します（法務局の記載例）。');
    if (!est.inkyo && !personOf(io.dec).address) lst.push('被相続人の最後の住所が入力されていません（一覧図の必要的記載事項です。不動産登記規則247条1項1号）。');
    else if (au0.type === 'self' && io.applicant && !personOf(io.applicant).address) lst.push('申出人の住所が入力されていないため、作成者の住所は空欄です（人物の「住所」に入力すると転記されます）。');
    if (io.zoku === 'ko') lst.push('続柄を「子」「配偶者」等とした一覧図は、相続税の申告など利用できない手続があります。');
    else lst.push('続柄（長男・二女等）は、入力された出生日・性別・父母から自動で付けています。戸籍の記載と照合し、違うときは人物の「続柄（説明図用）」を入力してください（第1次相続の被相続人との続柄に限り反映します）。');
    (est.warnings || []).forEach(w => lst.push(w));
    notes.innerHTML = must.map(t => `<div class="warn">⚠ ${esc(t)}</div>`).join('') + (lst.length ? `<ul class="notes">${lst.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
  }
  function personOf(id) { return P(id) || {}; }
  // 委任状：法務局の様式（委任状（Word））による。代理人は作成者（選択時）、委任者は申出人
  function renderInin(est, F) {
    const io = state.ichiran, box = $('#ininBox'), pr = $('#ininPrint'), warn = [];
    if (!io.inin) { box.innerHTML = ''; pr.innerHTML = ''; return warn; }
    const au = ichiranAuthor(io), app = P(io.applicant) || {}, dp = P(est.decId) || {};
    const agent = au.type !== 'self' && io.ininAgent !== false ? { addr: au.addr, name: au.type === 'pro' ? au.label : au.name } : { addr: '', name: '' };
    const dd = F.death(est.decId);
    const decAddr = (!est.inkyo && dp.address) ? dp.address : (dp.honseki || dp.address || '');
    const dateLabel = dd ? '死亡年月日' : '隠居年月日', dateVal = dd ? wa(dd.date) : (est.inkyo ? wa(est.T.date) : '');
    const copies = String(io.ininCopies || '').trim();
    const L = (lab, v) => `<div class="ul">${lab}　${esc(v)}</div>`;
    const html = `<div class="inin-page"><div class="inin-t">委　任　状</div>
      <p>（代理人）</p>
      <div class="ind3">${L('住　所', agent.addr)}${L('氏　名', agent.name)}</div>
      <p class="mt">私は、上記の者に対し、以下の被相続人の相続に係る次の権限を委任する。</p>
      <div class="hang">
        <p>１　法定相続情報一覧図を作成すること</p>
        <p>２　法定相続情報一覧図の保管及び一覧図の写しの交付の申出をすること</p>
        <p class="ind1">（希望する法定相続情報一覧図の写しの交付通数　${copies ? esc(copies) : '　　　'}　通）</p>
        <p>３　法定相続情報一覧図の写し及び返却される添付書面を受領すること</p>
        <p>４　上記１から３までのほか、法定相続情報一覧図の保管及び一覧図の写しの交付の申出に関して必要な一切の権限</p>
      </div>
      <div class="ind2 mt"><p>被相続人の最後の住所（又は本籍）</p><div class="ul">${esc(decAddr)}</div>
      <p>被相続人の氏名</p><div class="ul">${esc(dp.name || '')}</div>
      <p>${dateLabel}</p><div class="ul">${esc(dateVal)}</div></div>
      <p class="mt2">令和　　年　　月　　日</p>
      <p class="ind9">（委任者）</p>
      <div class="ind12">${L('住　所', app.address || '')}${L('氏　名', io.ininName ? (app.name || '') : '')}</div></div>`;
    box.innerHTML = html; pr.innerHTML = html;
    if (!io.applicant) warn.push('委任状：委任者（申出人）が選ばれていません。');
    else if (!app.address) warn.push('委任状：委任者（申出人）の住所が入力されていません。人物の「住所」に入力してください。');
    if (au.type !== 'self' && io.ininAgent !== false && !au.addr) warn.push('委任状：代理人（作成者）の住所が空欄です。');
    return warn;
  }

  // ===== 法定相続情報一覧図の保管及び交付の申出書（法務局の別記第1号様式と同じ項目・配置。不動産登記規則247条2項） =====
  const MO_PURPOSE = [['fudosan', '不動産登記'], ['yokin', '預貯金の払戻し'], ['sozokuzei', '相続税の申告'], ['nenkin', '年金等手続'], ['other', 'その他']];
  const MO_KIND = [['honseki', '被相続人の本籍地'], ['jusho', '被相続人の最後の住所地'], ['app', '申出人の住所地'], ['fudosan', '被相続人名義の不動産の所在地']];
  function moState() {
    const io = state.ichiran;
    if (!io.mo || typeof io.mo !== 'object') io.mo = {};
    const m = io.mo;
    for (const [k, v] of Object.entries({ on: false, re: false, date: '', purposes: [], purposeOther: '', copies: '', delivery: '', fudosan: '', fudosanText: '', kinds: [], kyoku: '', shikyoku: '', kk: '', sk: '', auto: true, agentRel: '', agentTel: '', lgName: '', lgAddr: '', lgTel: '' })) if (!(k in m)) m[k] = Array.isArray(v) ? [] : v;
    if (!m.copies && io.ininCopies) m.copies = io.ininCopies;
    if (!Array.isArray(m.purposes)) m.purposes = []; if (!Array.isArray(m.kinds)) m.kinds = [];
    return m;
  }
  // 代理人：作成者が相続人（親族）・資格者代理人なら委任による代理人（申出人の委任による代理人は親族又は戸籍法10条の2第3項に掲げる者に限る：不動産登記規則247条2項2号）。
  // 法定代理人（未成年者の親権者等）によるときは、その氏名・住所・連絡先を入力する
  function moAgent(io, m) {
    if (m.agentRel === 'houtei') {
      // 入力がなければ、申出人の成年後見人・未成年後見人として入力された者を使う
      const w = (P(io.applicant) || {}).ward, q = w && ['kouken', 'mikou'].includes(w.type) ? (w.rep ? P(w.rep) : w) : null;
      const rr = q ? wardRepOf(w) : null, auto = rr ? rr.name + (rr.corp && rr.repName ? `（代表者 ${[rr.repTitle, rr.repName].filter(Boolean).join(' ')}）` : '') : '';
      return { rel: 'houtei', name: m.lgName || auto, addr: m.lgAddr || (q && q.address) || '', tel: m.lgTel || (q && q.tel) || '' };
    }
    if (m.agentRel === 'none') return null;
    const au = ichiranAuthor(io);
    if (au.type === 'self') return null;
    return { rel: 'inin', name: au.type === 'pro' ? au.label : au.name, addr: au.addr, tel: m.agentTel };
  }
  // 申出先の候補：被相続人の本籍地・最後の住所地、申出人の住所地を管轄する登記所（不動産登記規則247条1項）。
  // 被相続人名義の不動産の所在地は、このアプリでは入力しないので、法務局・支局等を手で入力する
  let moSeq = 0;
  async function moCands(est, m) {
    const seq = ++moSeq, box = $('#mo-cands'); if (!box) return;
    const dp = P(est.decId) || {}, app = P(state.ichiran.applicant) || {};
    const src = [['honseki', '被相続人の本籍地', est.inkyo ? (dp.honseki || '') : (dp.honseki || ''), ''], ['jusho', '被相続人の最後の住所地', est.inkyo ? '' : (dp.address || ''), est.inkyo ? '' : (dp.zip || '')], ['app', '申出人の住所地', app.address || '', app.zip || '']];
    const res = [];
    for (const [k, label, a, z] of src) res.push({ k, label, a, r: (a || z) ? await toukiFor(a, z) : null });
    if (seq !== moSeq || !document.body.contains(box)) return;
    const pick = (k, o) => { Object.assign(m, { kinds: [k], kyoku: o.b.replace(/(地方)?法務局$/, ''), kk: o.b.match(/(地方)?法務局$/)[0], shikyoku: o.sub, sk: o.kind, auto: true }); save(); renderIchiran(); };
    const cur = o => m.kk && m.kyoku + m.kk === o.b && m.shikyoku === o.sub;
    box.innerHTML = `<b>管轄の登記所</b>（法務局及び地方法務局の支局及び出張所設置規則・登記事務委任規則による。選ぶと申出先と種別に入ります）` + res.map(({ k, label, a, r }, i) => `<div class="mo-cand">${esc(label)}：${!a && !(r && r.city) ? '<span class="muted">住所が入力されていません</span>' : !r || !r.city ? `${esc(a)} <span class="muted">（市区町村が分かりません）</span>` : `${esc(r.pref + r.city)} ` + (r.list.length ? r.list.map((o, j) => `<button type="button" class="mo-pick${cur(o) && m.kinds.includes(k) ? ' on' : ''}" data-i="${esc(i)}" data-j="${esc(j)}">${esc(o.name)}</button>${o.note ? `<span class="muted">（${esc(o.note)}${o.sure ? '' : '。住所から判定できないので確認してください'}）</span>` : ''}`).join(' ') : '<span class="muted">（登記所が見つかりません）</span>')}</div>`).join('') + `<div class="mo-cand muted">被相続人名義の不動産の所在地：不動産の所在地を管轄する登記所を下の欄に入力してください。</div>${ZD.touki ? `<p class="hint">登記所の対応表は、e-Gov 法令 API で${esc(ZD.touki.got)}に取得した法務局及び地方法務局の支局及び出張所設置規則（${esc(ZD.touki.src.settei.by)}による改正（${esc(wa(ZD.touki.src.settei.date))}施行）まで）・登記事務委任規則（${esc(ZD.touki.src.inin.by)}による改正（${esc(wa(ZD.touki.src.inin.date))}施行）まで）から作っています。その後の改正（登記所の統廃合等）は反映していないので、法務局ホームページの「管轄のご案内」でも確認してください。</p>` : ''}`;
    box.querySelectorAll('.mo-pick').forEach(btn => { btn.onclick = () => { const x = res[+btn.dataset.i]; pick(x.k, x.r.list[+btn.dataset.j]); }; });
    // 自動の選択：種別が本籍地・最後の住所地・申出人の住所地の一つだけで、その登記所が一つに決まるときは、法務局・支局等を入れる
    if (m.auto && m.kinds.length === 1) {
      const x = res.find(y => y.k === m.kinds[0]), o = x && x.r && x.r.list.length && x.r.list[0].sure && x.r.list.length === 1 ? x.r.list[0] : null;
      if (o && !cur(o)) pick(x.k, o);
    }
  }
  function renderMoushide(est, res) {
    const io = state.ichiran, m = moState(), box = $('#moBox'), pr = $('#moPrint'), form = $('#ic-moform'), warn = [];
    $('#ic-mo').checked = !!m.on; form.hidden = !m.on; $('#ic-moprint').hidden = !m.on;
    // 再交付の申出では一覧図を提出しない（不動産登記規則247条7項は同条3項1号を準用しない）ので、一覧図の印刷・SVG保存は出さない
    $('#ic-print').hidden = $('#ic-svg').hidden = !!(m.on && m.re); $('#ic-moprint').textContent = m.on && m.re ? '再交付の申出書を印刷・PDF' : '申出書を印刷・PDF';
    if (!m.on) { box.innerHTML = ''; pr.innerHTML = ''; form.innerHTML = ''; return warn; }
    const ag = moAgent(io, m), auT = ichiranAuthor(io).type;
    const cbs = (cls, list, sel) => list.map(([v, l]) => `<label class="chk"><input type="checkbox" class="${esc(cls)}" value="${esc(v)}" ${sel.includes(v) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
    // 再交付の申出は、当初の申出をした者が、その申出に係る登記所（一覧図が保管されている登記所）にする（不動産登記規則247条7項）ので、申出先の種別は一つだけ選ぶ
    if (m.re && m.kinds.length > 1) m.kinds = [m.kinds[0]];
    // 必要書類一覧で一覧図の写しを取得済みにし、当初の申出の記録（申出人・申出先の登記所）を入力しているときは、その登記所を申出先にする（種別・管轄の候補から選ぶ必要はない）
    const rec = m.re ? icRec(est.key) : null, ro = rec && splitOffice(rec.icOffice), recApp = rec && rec.icApp ? rec.icApp : '';
    if (ro) Object.assign(m, ro, { auto: false });
    const recAlive = recApp && !deadOn(recApp, parseDate(m.date) || today());
    const kindSel = m.re
      ? MO_KIND.map(([v0, l]) => `<label class="chk"><input type="radio" name="mo-kdr" class="mo-kd" value="${esc(v0)}" ${m.kinds[0] === v0 ? 'checked' : ''}> ${esc(l)}</label>`).join('')
      : cbs('mo-kd', MO_KIND, m.kinds);
    form.innerHTML = `<div class="grid2">
      <label class="span-all">申出書の種類<select id="mo-re"><option value="" ${m.re ? '' : 'selected'}>法定相続情報一覧図の保管及び交付の申出書（初めての申出）</option><option value="1" ${m.re ? 'selected' : ''}>法定相続情報一覧図の再交付の申出書</option></select></label>
      ${m.re ? `<p class="hint span-all">再交付の申出は、当初の申出をした者が、その申出をした登記所（法定相続情報一覧図が保管されている登記所）にしかできません（不動産登記規則247条7項）。再交付の申出では、一覧図や戸籍等を提出しません（同項は同条3項1号から5号まで・4項を準用しない）ので、一覧図の印刷・SVG保存のボタンは表示しません。${ro ? '申出人には当初の申出人を選んでください。申出先は、必要書類一覧に記録した保管登記所によります。' : `申出人には当初の申出人を選び、下の「申出先登記所の種別」で当初の申出のときの種別を<b>一つだけ</b>選んで、管轄の登記所の候補の中から、<b>法定相続情報一覧図が保管されている登記所</b>（一覧図の写しの認証文に記載された登記所）を選んでください。${rec ? '' : '必要書類一覧で一覧図の写しを取得済みにして当初の申出人・申出先の登記所を記録しておくと、申出先が自動で入り、申出人が当初の申出人かを確認できます。'}`}</p>
` : ''}
      ${rec ? `<div class="span-all mo-rec"><b>必要書類一覧の記録</b>（${esc(decLabel(est.key))}の法定相続情報一覧図の写し）　当初の申出人：${esc(recApp ? nm(recApp) : '（未入力）')}　保管登記所：${esc(rec.icOffice || '（未入力）')}${rec.icDate ? '　写しの作成：' + esc(wa(rec.icDate)) : ''}${recAlive && recApp !== io.applicant ? ' <button type="button" id="mo-recapp">申出人を当初の申出人にする</button>' : ''}<br><small class="muted">記録は必要書類一覧の「法定相続情報一覧図の写し」の行で変更できます。</small></div>` : ''}
      <label>${m.re ? '再交付申出年月日' : '申出年月日'}（空欄なら今日）<input id="mo-date" value="${esc(m.date)}" placeholder="例：令和8年12月10日"></label>
      <label>申出人の連絡先（人物の電話番号）<input value="${esc((P(io.applicant) || {}).tel || '')}" disabled></label>
      <label>代理人<select id="mo-arel"><option value="" ${!m.agentRel ? 'selected' : ''}>${esc(auT === 'self' ? 'なし（申出人本人）' : '一覧図の作成者（委任による代理人）')}</option>${auT !== 'self' ? `<option value="none" ${m.agentRel === 'none' ? 'selected' : ''}>なし（申出人本人が申出をする）</option>` : ''}<option value="houtei" ${m.agentRel === 'houtei' ? 'selected' : ''}>法定代理人（親権者・成年後見人等）</option></select></label>
      ${m.agentRel === 'houtei' ? `<label>法定代理人の氏名（法人のときは代表者も）<input id="mo-lgname" value="${esc(m.lgName)}" placeholder="空欄なら入力済みの後見人"></label><label class="span-all">法定代理人の住所<input id="mo-lgaddr" value="${esc(m.lgAddr)}"></label><label>法定代理人の連絡先<input id="mo-lgtel" value="${esc(m.lgTel)}" inputmode="tel"></label>` : auT !== 'self' && m.agentRel !== 'none' ? `<label>代理人の連絡先<input id="mo-atel" value="${esc(m.agentTel)}" inputmode="tel"></label>` : ''}
      <div class="span-all"><b>利用目的</b> ${cbs('mo-pu', MO_PURPOSE, m.purposes)}<input id="mo-puo" value="${esc(m.purposeOther)}" placeholder="その他の内容" size="20"></div>
      <label>必要な写しの通数<input id="mo-copies" value="${esc(m.copies)}" size="3" inputmode="numeric"></label>
      <label>交付方法<select id="mo-deliv"><option value="">（選択）</option><option value="madoguchi" ${m.delivery === 'madoguchi' ? 'selected' : ''}>窓口で受取</option><option value="yuso" ${m.delivery === 'yuso' ? 'selected' : ''}>郵送</option></select></label>
      ${m.re ? '' : `<label>被相続人名義の不動産<select id="mo-fd"><option value="">（選択）</option><option value="yes" ${m.fudosan === 'yes' ? 'selected' : ''}>有</option><option value="no" ${m.fudosan === 'no' ? 'selected' : ''}>無</option></select></label>
      <label class="span-all">不動産所在事項又は不動産番号（有の場合）<textarea id="mo-fdt" rows="2" ${m.fudosan === 'yes' ? '' : 'disabled'}>${esc(m.fudosanText)}</textarea></label>`}
      ${ro ? '<p class="hint span-all">申出先は、記録した保管登記所です（申出先登記所の種別を選ぶ必要はありません）。</p>' : `<div class="span-all"><b>申出先登記所の種別</b>${m.re ? '（一つだけ。当初の申出のときの種別）' : ''} ${kindSel}</div>
      <div class="span-all" id="mo-cands"><span class="muted">管轄の登記所を調べています…</span></div>`}
      <label>申出先：（地方）法務局<input id="mo-kyoku" value="${esc(m.kyoku + (ro && m.kk ? m.kk : ''))}" placeholder="例：大阪" size="10" ${ro ? 'disabled' : ''}></label>
      <label>支局・出張所<input id="mo-shi" value="${esc(m.shikyoku + (ro ? m.sk : ''))}" placeholder="例：北大阪（空欄なら本局）" size="12" ${ro ? 'disabled' : ''}></label>
    </div><p class="hint">申出先は、被相続人の本籍地・最後の住所地、申出人の住所地、又は被相続人を表題部所有者・所有権の登記名義人とする不動産の所在地を管轄する登記所です（不動産登記規則247条1項）。代理人によって申出をするときは、申出人の法定代理人か、その委任による代理人（親族又は戸籍法10条の2第3項に掲げる者）に限られます（同条2項2号）。郵送の場合、送付先は申出人（又は代理人）の表示欄の住所（事務所）となります（様式の注記。同項7号）。代理人によって申出をするときは、代理人の権限を証する書面（委任状、法定代理人なら親権者であることが分かる戸籍謄本・後見登記等の登記事項証明書など）を添付します（同条3項7号）。${m.re ? '再交付の申出にも、申出人の氏名・住所を確認できる公的書類と、代理人の権限を証する書面の規定が準用されます（同条7項・3項6号・7号）。申出書は、法務局が公開している再交付の申出書の様式の項目と配置によります。' : '申出書は、規則上の様式ではなく法務局が公開している様式（別記第1号様式）の項目と配置によります。'}</p>`;
    const up = () => {
      const g = q => $(q); const pv = { agentRel: m.agentRel, fudosan: m.fudosan, kyoku: m.kyoku, shikyoku: m.shikyoku, kinds: m.kinds.join() };
      Object.assign(m, { re: g('#mo-re').value === '1', date: g('#mo-date').value.trim(), agentRel: g('#mo-arel').value, purposes: $$('.mo-pu').filter(c => c.checked).map(c => c.value), purposeOther: g('#mo-puo').value.trim(), copies: g('#mo-copies').value.trim(), delivery: g('#mo-deliv').value, kinds: ro ? m.kinds : $$('.mo-kd').filter(c => c.checked).map(c => c.value), kyoku: ro ? m.kyoku : g('#mo-kyoku').value.trim(), shikyoku: ro ? m.shikyoku : g('#mo-shi').value.trim() });
      if (g('#mo-fd')) Object.assign(m, { fudosan: g('#mo-fd').value, fudosanText: g('#mo-fdt').value });
      // 法務局・支局等の名を手で変えたときは、自動の選択をやめ、様式の「（地方）法務局」「支局・出張所」のまま書く
      if (m.kyoku !== pv.kyoku || m.shikyoku !== pv.shikyoku) Object.assign(m, { kk: '', sk: '', auto: false });
      else if (m.kinds.join() !== pv.kinds) m.auto = true;
      if (g('#mo-atel')) m.agentTel = g('#mo-atel').value.trim();
      if (g('#mo-lgname')) Object.assign(m, { lgName: g('#mo-lgname').value.trim(), lgAddr: g('#mo-lgaddr').value.trim(), lgTel: g('#mo-lgtel').value.trim() });
      save(); renderIchiran();
    };
    form.querySelectorAll('input:not([disabled]),select,textarea').forEach(e => { e.onchange = up; });
    if ($('#mo-recapp')) $('#mo-recapp').onclick = () => { io.applicant = recApp; save(); renderIchiran(); };
    moCands(est, m);
    // 様式
    const dp = P(est.decId) || {}, app = P(io.applicant) || {}, F = res.F;
    const dd = F.death(est.decId), bd = birthEv(est.decId)?.date || '';
    const h = est.heirs.find(x => x.id === io.applicant);
    const zoku = h ? ichiranZoku(h, est.decId, F, io.zoku) : io.applicantVia ? `${decLabel(io.applicantVia)}の相続人（相続人の地位の承継者）` : '';
    const v = t => `<span class="mo-v">${esc(t || '')}</span>`;
    const cb = on => `<span class="mo-cb">${on ? '☑' : '☐'}</span>`;
    const decAddr = (!est.inkyo && dp.address) ? dp.address : '';
    const noCell = '　　　　－　　　　－'; // 法定相続情報番号は登記所が記入する欄（申出人は記入しない）
    const html = `<div class="mo-page${m.re ? ' mo-re' : ''}">${m.re ? '' : '<div class="mo-form">別記第１号様式</div>'}
      <div class="mo-title">${m.re ? '法定相続情報一覧図の再交付の申出書' : '法定相続情報一覧図の保管及び交付の申出書'}</div>
      ${m.re ? '' : '<div class="mo-ho">（補完年月日　令和　　年　　月　　日）</div>'}
      <table class="mo-t">
        <tr><th>${m.re ? '再交付申出年月日' : '申出年月日'}</th><td>${v(m.date || wa(today()))}</td><td class="mo-nol">法定相続情報番号</td><td class="mo-nov">${noCell}</td></tr>
        <tr><th>被相続人の表示</th><td colspan="3">氏　　名　${v(dp.name)}<br>最後の住所　${v(decAddr)}<br>生年月日　${v(bd ? wa(bd) : '　　　　年　　月　　日')}<br>死亡年月日　${v(dd ? wa(dd.date) : '　　　　年　　月　　日')}${est.inkyo ? `<span class="mo-small">（隠居年月日 ${esc(wa(est.T.date))}）</span>` : ''}</td></tr>
        <tr><th>申出人の表示</th><td colspan="3">住所　${v(app.address)}<br>氏名　${v(app.name)}<br>連絡先　${v(app.tel || '　　　－　　　－　　　')}<br>被相続人との続柄　（${v(zoku || '　　　　　　　　')}）</td></tr>
        <tr><th>代理人の表示</th><td colspan="3">住所（事務所）　${v(ag ? ag.addr : '')}<br>氏名　${v(ag ? ag.name : '')}<br>連絡先　${v(ag && ag.tel ? ag.tel : '　　　－　　　－　　　')}<br>申出人との関係　　${cb(ag && ag.rel === 'houtei')}法定代理人　　${cb(ag && ag.rel === 'inin')}委任による代理人</td></tr>
        <tr><th>利用目的</th><td colspan="3">${cb(m.purposes.includes('fudosan'))}不動産登記　　${cb(m.purposes.includes('yokin'))}預貯金の払戻し　${cb(m.purposes.includes('sozokuzei'))}相続税の申告<br>${cb(m.purposes.includes('nenkin'))}年金等手続　<span class="mo-small">※年金等手続の給付対象者は、法定相続人に限られません。各手続において一覧図の写し以外で必要となる書類はあらかじめ提出先機関におたずねください。</span><br>${cb(m.purposes.includes('other'))}その他（${v(m.purposes.includes('other') ? m.purposeOther : '　　　　　　　　　　　　　　　　')}）</td></tr>
        <tr><th class="mo-wrap">必要な写しの通数・交付方法</th><td colspan="3">${v(m.copies || '　　')}通　（　${cb(m.delivery === 'madoguchi')}窓口で受取　${cb(m.delivery === 'yuso')}郵送　）<br><span class="mo-small">※郵送の場合、送付先は申出人（又は代理人）の表示欄にある住所（事務所）となる。</span></td></tr>
        ${m.re ? '' : `<tr><th class="mo-wrap">被相続人名義の不動産の有無</th><td colspan="3"><div class="mo-fd"><div>${cb(m.fudosan === 'yes')}有<br>${cb(m.fudosan === 'no')}無</div><div class="mo-sep"><span class="mo-small">（有の場合、不動産所在事項又は不動産番号を以下に記載する。）</span><br>${esc(m.fudosan === 'yes' ? m.fudosanText : '').replace(/\n/g, '<br>')}</div></div></td></tr>
        <tr><th class="mo-wrap">申出先登記所の種別</th><td colspan="3">${cb(m.kinds.includes('honseki'))}被相続人の本籍地　　${cb(m.kinds.includes('jusho'))}被相続人の最後の住所地<br>${cb(m.kinds.includes('app'))}申出人の住所地　　　${cb(m.kinds.includes('fudosan'))}被相続人名義の不動産の所在地</td></tr>`}
      </table>
      <div class="mo-decl">${m.re ? '　上記通数の法定相続情報一覧図の写しの再交付を申出します。交付を受けた一覧図の写しについては、被相続人の死亡に起因する相続手続及び年金等手続においてのみ使用し、その他の用途には使用しません。３か月以内に一覧図の写しを受け取らない場合は、廃棄して差し支えありません。' : '　上記被相続人の法定相続情報一覧図を別添のとおり提出し、上記通数の一覧図の写しの交付を申出します。交付を受けた一覧図の写しについては、被相続人の死亡に起因する相続手続及び年金等手続においてのみ使用し、その他の用途には使用しません。<br>　申出の日から３か月以内に一覧図の写し及び返却書類を受け取らない場合は、廃棄して差し支えありません。'}
        <div class="mo-to">${m.kk ? v(m.kyoku + m.kk) + (m.shikyoku ? v(m.shikyoku + m.sk) : '') : `${m.kyoku ? v(m.kyoku) : '　　　　　　'}（地方）法務局　${m.shikyoku ? v(m.shikyoku) : '　　　　　　'}支局・出張所`}　　　　宛</div></div>
      ${m.re ? '' : `<div class="mo-rcv">※受領確認書類<span class="mo-small">（不動産登記規則第２４７条第６項の規定により返却する書類に限る。）</span><br>戸籍（個人）全部事項証明書（　　通）、除籍事項証明書（　　通）　戸籍謄本（　　通）<br>除籍謄本（　　通）、改製原戸籍謄本（　　通）　戸籍の附票の写し（　　通）<br>戸籍の附票の除票の写し（　　通）　住民票の写し（　　通）、住民票の除票の写し（　　通）</div>`}
      <div class="mo-office"><table>${m.re ? '<tr><td>受領</td><td>確認</td><td>交付</td></tr><tr><td></td><td></td><td></td></tr>' : '<tr><td>受領</td><td>確認１</td><td>確認２</td><td>スキャナ・入力</td><td>交付</td></tr><tr><td></td><td></td><td></td><td></td><td></td></tr>'}</table><table><tr><td>受取</td></tr><tr><td></td></tr></table></div></div>`;
    box.innerHTML = html; pr.innerHTML = html;
    if (est.inkyo) warn.push('申出書：隠居による家督相続の一覧図です。様式には「死亡年月日」欄しかないため、隠居年月日を括弧書きで併記しています。記載方法を申出先の登記所に確認してください。');
    if (!app.tel) warn.push('申出書：申出人の連絡先（電話番号）が入力されていません（不動産登記規則247条2項1号）。人物の「電話番号」に入力してください。');
    if (ag && !ag.tel) warn.push('申出書：代理人の連絡先が入力されていません（同項2号）。');
    if (ag && ag.rel === 'houtei' && !ag.name) warn.push('申出書：法定代理人の氏名が入力されていません。');
    {
      const w = app.ward, iso = parseDate(state.doc.created || '') || today(), age = ageOn(birthEv(io.applicant)?.date || '', iso);
      if (w && ['kouken', 'mikou'].includes(w.type) && m.agentRel !== 'houtei') warn.push(`申出書：申出人（${app.name}）は${WARD_L[w.type]}として入力されています。法定代理人によって申出をするときは「代理人」で「法定代理人」を選んでください（不動産登記規則247条2項2号）。`);
      else if (!w && age !== null && age < 18 && m.agentRel !== 'houtei') warn.push(`申出書：申出人（${app.name}）は未成年者です。親権者等の法定代理人によって申出をするときは「代理人」で「法定代理人」を選んでください（同号）。`);
    }
    if (!m.purposes.length) warn.push('申出書：利用目的を選んでください（同項3号）。');
    if (!m.copies) warn.push('申出書：必要な写しの通数が入力されていません（同項4号）。');
    if (m.re) {
      // 申出先：記録した保管登記所があればそれによる。記録がないか読み取れないときは、種別を一つ選び、管轄の登記所の候補から保管登記所を選ぶ
      if (rec && rec.icOffice && !ro) warn.push(`申出書（再交付）：必要書類一覧に記録した登記所名「${rec.icOffice}」を、法務局と支局・出張所に分けられません。「大阪法務局北出張所」「神戸地方法務局」のように入力してください。`);
      if (!ro) {
        if (m.kinds.length !== 1) warn.push('申出書（再交付）：申出先登記所の種別を一つ選び、法定相続情報一覧図が保管されている登記所を選んでください（不動産登記規則247条7項）。');
        if (!m.kyoku) warn.push('申出書（再交付）：申出先（法定相続情報一覧図が保管されている登記所）を入力してください。');
      }
      // 申出人：再交付の申出ができるのは、当初の申出（同条1項）をした者に限られる（同条7項）
      if (!recApp) warn.push(`申出書（再交付）：再交付の申出ができるのは、当初の申出をした者に限られます（不動産登記規則247条7項）。申出人（${app.name || '未選択'}）が当初の申出人であることを確認してください。${rec ? '' : '必要書類一覧で一覧図の写しを取得済みにし、当初の申出人を記録すると、ここで確認できます。'}`);
      else if (!recAlive) warn.push(`申出書（再交付）：当初の申出人（${nm(recApp)}）は死亡しています。再交付の申出ができるのは当初の申出をした者に限られる（不動産登記規則247条7項）ので、再交付の申出はできません。当初の申出人の相続人等は、相続人の地位を相続により承継した者として改めて保管及び交付の申出（同条1項）をすることが考えられます。申出先の登記所に確認してください。`);
      else if (io.applicant !== recApp) warn.push(`申出書（再交付）：申出人（${app.name || '未選択'}）は、記録した当初の申出人（${nm(recApp)}）と異なります。再交付の申出ができるのは当初の申出をした者に限られます（不動産登記規則247条7項）。`);
      // 保存期間：法定相続情報一覧図つづり込み帳は作成の年の翌年から5年間（同規則28条の2第6号）。経過後は一覧図が保管されておらず、再交付を受けられないことがある
      if (rec && rec.icDate && (parseDate(m.date) || today()) > icKeepEnd(rec.icDate)) warn.push(`申出書（再交付）：一覧図の写しの作成（${wa(rec.icDate)}）から、法定相続情報一覧図つづり込み帳の保存期間（作成の年の翌年から5年間。不動産登記規則28条の2第6号）を経過している可能性があります。保管登記所に確認し、保管されていないときは改めて保管及び交付の申出（同規則247条1項）をしてください。`);
      return warn;
    }
    if (!m.fudosan) warn.push('申出書：被相続人名義の不動産の有無を選んでください。');
    if (m.fudosan === 'yes' && !m.fudosanText.trim()) warn.push('申出書：被相続人名義の不動産の不動産所在事項又は不動産番号を入力してください（同項5号）。');
    if (!m.kinds.length) warn.push('申出書：申出先登記所の種別を選んでください（同条1項）。');
    if (m.kinds.includes('fudosan') && m.fudosan !== 'yes') warn.push('申出書：申出先登記所の種別で「被相続人名義の不動産の所在地」を選んでいますが、被相続人名義の不動産が「有」になっていません。');
    if (!m.kyoku) warn.push('申出書：申出先の法務局を入力してください。');
    return warn;
  }
  // ===== 必要書類一覧 =====
  // 取得済みの一覧図の写しに相続人の住所が記載されているか（必要書類一覧で選ぶ。未選択なら一覧図タブの「相続人の住所」の設定）
  // 一覧図の写しの記録（当初の申出人・申出先の登記所・写しの作成年月日）。再交付の申出は、当初の申出をした者が、その申出に係る登記所にする（不動産登記規則247条7項）ので、
  // 再交付の申出書で申出先を補い、申出人が当初の申出人か、申出先が保管登記所かを確かめるのに使う。取得済みにしたものだけ
  const icRec = K => { const r = state.koseki[`${K}:iccopy`]; return r && r.status === 'got' ? r : null; };
  // 当初の申出人の候補：その相続の相続人と、相続人の地位を相続により承継した者（同条1項）
  function icAppCands(resK, K) {
    const est = resK && !resK.error && resK.estates.find(e => e.key === K); if (!est) return [];
    const out = est.heirs.map(h => ({ id: h.id, label: nm(h.id) }));
    est.heirs.forEach(h => {
      if (!h.subsequent) return;
      const sub = resK.estates.find(e => e.key === (h.subsequentInkyo ? E.inkyoKey(h.id) : h.id)); if (!sub) return;
      sub.heirs.forEach(x => { if (!out.some(y => y.id === x.id)) out.push({ id: x.id, label: `${nm(x.id)}（${decLabel(sub.key)}の${E.isInkyoKey(sub.key) ? '家督相続人' : '相続人'}）` }); });
    });
    return out;
  }
  // 登記所名（例「大阪法務局北出張所」「神戸地方法務局」）を、申出書の「（地方）法務局」と「支局・出張所」に分ける
  function splitOffice(str) {
    const t = String(str || '').replace(/[\s　]+/g, '').replace(/（支局・出張所）$/, '');
    const m = t.match(/^(.+?)(（地方）法務局|地方法務局|法務局)(.*)$/); if (!m) return null;
    const r = m[3].replace(/本局$/, '').match(/^(.*?)(支局|出張所)?$/);
    return { kyoku: m[1], kk: m[2] === '（地方）法務局' ? '' : m[2], shikyoku: r[1], sk: r[1] ? (r[2] || '') : '' };
  }
  // 申出書に入力した申出先を、登記所名の文字列にする（法務局・支局等を手で入力したときは、地方法務局かどうか分からないので「（地方）法務局」のまま）
  const officeOf = m => !m.kyoku ? '' : m.kk ? m.kyoku + m.kk + m.shikyoku + m.sk : `${m.kyoku}（地方）法務局${m.shikyoku ? m.shikyoku + '（支局・出張所）' : ''}`;
  // 法定相続情報一覧図つづり込み帳の保存期間は、作成の年の翌年から5年間（不動産登記規則28条の2第6号）。写しの作成の年を目安にする
  const icKeepEnd = iso => iso ? `${+iso.slice(0, 4) + 5}-12-31` : '';
  const icAddrOf = K => { const v = (state.koseki[`${K}:iccopy`] || {}).icAddr; return typeof v === 'boolean' ? v : !!state.ichiran.addr; };
  function buildKoseki(res, resC, resK) {
    const F = res.F; const items = []; const seen = new Set();
    let cat = 'legal'; // legal：法定相続分の確認に必要／concrete：具体的事情を踏まえる場合に追加で必要
    const add = (key, pid, title, purpose, extra) => { extra = Object.assign({ cat }, extra || {}); if (seen.has(key)) { const it = items.find(i => i.key === key); if (it && purpose && !it.purposes.includes(purpose)) it.purposes.push(purpose); return; } seen.add(key); items.push(Object.assign({ key, pid, title, purposes: purpose ? [purpose] : [] }, extra || {})); };
    res.estates.forEach((est, i) => {
      const X = est.decId, xn = nm(X);
      const tag = i === 0 ? '' : `（第${i + 1}次相続）`;
      if (est.presumptive) add(`${X}:b2now`, X, `${xn}の出生から現在までの戸籍（除籍・改製原戸籍）謄本`, '推定相続人（子・配偶者等）の確定');
      else if (est.inkyo) { const ie = inkyoEv(X), ia = ie && birthEv(X)?.date ? ageOn(birthEv(X).date, ie.date) : null; add(`${X}:b2i`, X, `${xn}の出生から隠居までの戸籍（除籍・改製原戸籍）謄本（隠居及び家督相続の記載のあるもの）`, `隠居による家督相続${tag}の家督相続人の確定` + (ia !== null && ia < 60 ? `（隠居の時に満${ia}歳なので特別隠居〔明治民法753条〕等と考えられます。裁判所の許可の裁判書等は保存期間を経過しているのが通常なので、隠居の事実は戸籍の隠居の記載で確認します）` : ''), { b2d: true }); }
      else {
        const dc = deathEv(X)?.cause;
        add(`${X}:b2d`, X, `${xn}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本` + (dc === 'shisso' || dc === 'kinan' ? '（失踪宣告の記載のあるもの）' : dc === 'nintei' ? '（認定死亡による死亡の記載のあるもの）' : ''), `被相続人${tag}の相続人（子・配偶者）の確定`, { b2d: true });
      }
      // 最後の住所：登記簿上の住所との同一性のほか、相続放棄の申述（裁判所の標準的な添付書類）でも必要なので、死亡した被相続人ごとに必須とする
      // （隠居による家督相続では、隠居者が死亡しているときにその最後の住所を確認する）
      if (!est.presumptive && deathEv(X)) add(`${X}:jumin`, X, `${xn}の住民票の除票又は戸籍の附票の写し`, `最後の住所の確認${tag}（登記簿上の住所との同一性の確認、相続放棄の申述（裁判所の標準的な添付書類「被相続人の住民票除票又は戸籍附票」）など）`);
      est.excluded.forEach(x => {
        if (/代襲原因/.test(x.reason)) add(`${x.id}:b2d`, x.id, `${nm(x.id)}の出生から死亡までの戸籍（除籍・改製原戸籍）謄本`, `被代襲者${nm(x.id)}の代襲相続人（子）の確定${tag}`, { b2d: true });
        else if (/先に死亡|同時死亡|開始前に死亡/.test(x.reason)) add(`${x.id}:death`, x.id, `${nm(x.id)}の死亡の記載のある戸籍（除籍）謄本`, `${nm(x.id)}が相続開始前に死亡していることの確認${tag}`);
        if (/放棄/.test(x.reason) && !x.saiten) add(`${x.id}:houki:${X}`, x.id, `${nm(x.id)}の相続放棄申述受理証明書（亡${xn}の相続）`, '相続放棄の確認（家庭裁判所で取得）', { court: true });
        if (/欠格/.test(x.reason)) add(`${x.id}:kesshaku:${X}`, x.id, `${nm(x.id)}の相続欠格を証する書面（確定判決謄本又は欠格者作成の証明書等）`, '欠格事由の確認', { court: true });
        if (/廃除/.test(x.reason)) add(`${x.id}:haijo:${X}`, x.id, `${nm(x.id)}の廃除の記載のある戸籍謄本`, '推定相続人の廃除の確認');
      });
      (est.saiten || []).forEach(sv => {
        if (sv.full) add(`${sv.via}:b2d`, sv.via, `${nm(sv.via)}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本`, `${nm(sv.via)}の相続人（再転相続人）の確定${tag}`, { b2d: true });
        sv.persons.forEach(pid => add(`${pid}:houki:${X}:${sv.via}`, pid, `${nm(pid)}の相続放棄申述受理証明書（亡${xn}の相続。亡${nm(sv.via)}の相続人（再転相続人）としてのもの）`, '再転相続人による相続放棄の確認（家庭裁判所で取得）', { court: true }));
      });
      if (est.order === 2 || est.order === 3) {
        // 先順位者不存在の確認
        F.parentsAt(X, est.T.date).forEach(pp => {
          if (est.order === 3) add(`${pp.id}:b2d`, pp.id, `${nm(pp.id)}（${pp.kind === 'adopt' ? '養親' : P(pp.id)?.sex === 'F' ? '母' : P(pp.id)?.sex === 'M' ? '父' : '親'}）の出生から死亡までの戸籍（除籍・改製原戸籍）謄本`, `兄弟姉妹の確定${tag}`, { b2d: true });
          if (F.relDeath(pp.id, est.T) !== 1) add(`${pp.id}:death`, pp.id, `${nm(pp.id)}の死亡の記載のある戸籍（除籍）謄本`, `直系尊属の死亡の確認${tag}`);
        });
        if (est.order === 3) add(`${X}:gp`, X, `${xn}の祖父母（直系尊属）の死亡の記載のある戸籍（除籍）謄本`, `第2順位の相続人がいないことの確認${tag}（祖父母を入力していない場合も要確認）`);
      }
    });
    res.final.forEach(f => {
      if (f.noHeir) return;
      add(`${f.id}:current`, f.id, `${nm(f.id)}の現在の戸籍謄本（又は抄本）`, '相続人であること・相続開始時に生存していたことの確認');
      const w = (P(f.id) || {}).ward;
      if (wardReg(w)) add(`${f.id}:ward`, f.id, wardDocTitle(f.id), `${nm(f.id)}は${WARD_L[w.type]}なので、${WARD_R[w.type]}の権限（代理・同意）の確認（遺産分割・登記の申請等）`, { doc: true });
      const wr = wardRepOf(w);
      if (wr && wr.corp && wr.name) add(`${f.id}:wardrep`, f.id, corpDocTitle(wr.name, `${nm(f.id)}の${WARD_R[w.type]}`), `${WARD_R[w.type]}が法人なので、その代表者の確認`, { doc: true });
    });
    // ここから下は、具体的事情（遺言・遺産分割等）を踏まえる場合に追加で必要になるもの
    cat = 'concrete';
    const legalDec = new Set(res.estates.map(e => e.decId));
    if (resC && !resC.error) resC.estates.forEach(est => {
      if (!legalDec.has(est.decId) && !est.presumptive) add(`${est.decId}:b2d`, est.decId, `${nm(est.decId)}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本`, `${nm(est.decId)}の相続人の確定（具体的事情を踏まえると${nm(est.decId)}が取得者となるため）`, { b2d: true });
    });
    if (resC && !resC.error) resC.estates.forEach(est => {
      const c = est.concrete; if (!c) return;
      const X = est.decId, xn = nm(X);
      c.docs.forEach(d => {
        if (d === 'will') {
          add(`${X}:will`, X, `亡${xn}の遺言書（公正証書遺言の正本・謄本、法務局保管の遺言書情報証明書、又は検認を経た自筆証書遺言）`, '遺言による相続分の指定・遺贈等の確認', { court: false, doc: true });
          if (kosekiStatus(state.koseki[`${X}:will`]) === 'lost') add(`${X}:kenchosho`, X, `亡${xn}の遺言書の検認調書の謄写（家庭裁判所の事件記録。家事事件手続法211条・47条1項）`, '検認を経た自筆証書遺言を紛失したときの遺言の内容の確認', { court: true, doc: true });
        }
        if (d === 'final:gutai') add(`${X}:gutai`, X, `亡${xn}の相続に関する特別受益・寄与分の資料（贈与の資料、寄与分の協議書又は審判書等）`, '具体的相続分の確認', { doc: true });
        if (d === 'joto') add(`${X}:joto`, X, `亡${xn}の相続に関する相続分譲渡証書及び譲渡人の印鑑証明書`, '相続分の譲渡の確認', { doc: true });
        if (d === 'final:kyogi') add(`${X}:kyogi`, X, `亡${xn}の遺産分割協議書（共同相続人全員の記名押印）及び各人の印鑑証明書`, '遺産分割による取得の確認', { doc: true });
        if (d === 'final:chotei') add(`${X}:chotei`, X, `亡${xn}の遺産分割調停調書の謄本`, '遺産分割による取得の確認', { court: true, doc: true });
        if (d === 'final:shinpan') add(`${X}:shinpan`, X, `亡${xn}の遺産分割審判書の謄本及び確定証明書`, '遺産分割による取得の確認', { court: true, doc: true });
      });
    });
    const legalFinal = new Set(res.final.map(f => f.id));
    if (resC && !resC.error) resC.final.forEach(f => { if (!legalFinal.has(f.id) && !f.noHeir) add(`${f.id}:jumin`, f.id, P(f.id)?.corp ? corpDocTitle(nm(f.id)) : `${nm(f.id)}の住民票の写し`, P(f.id)?.corp ? '相続人以外の取得者（法人）の名称・主たる事務所・代表者の証明' : '相続人以外の取得者（受遺者・譲受人等）の住所等の証明'); });
    // 法定相続情報一覧図の保管及び写しの交付の申出（不動産登記規則247条）に必要なもの。
    // 一覧図は戸籍の記載だけに基づく（相続放棄・欠格は反映しない）ので、戸籍の記載だけで計算した結果（resK）から求める。
    // 既にある行には印（ic：どの被相続人の一覧図に必要か）を付け、ない行は「一覧図のみ」として加える
    cat = 'ichiran';
    // 一覧図の写しで代えられる書類（icCover：キー→その一覧図の被相続人）：一覧図に記載された事項（被相続人の出生から死亡まで・相続開始時の相続人）の確認のための戸籍。
    // 被相続人より後に死亡した相続人の死亡（一覧図には記載されない）や、申出人が相続人の地位を承継したことの証明は含めない
    const icCover = new Map();
    // 相続人の住民票：その者を相続人として記載した一覧図（住所の記載があるもの）の写しで、相続登記の住所を証する情報に代えられる（不動産登記規則37条の3第2項）
    const juminCover = new Map(); // 相続人の id → その者を相続人として記載する一覧図（被相続人のキー）
    const coverAdd = (key, X) => { if (!icCover.has(key)) icCover.set(key, new Set()); icCover.get(key).add(X); };
    const icAdd = (key, pid, title, purpose, X, cover = true) => {
      if (!seen.has(key)) add(key, pid, title, purpose);
      const it = items.find(i => i.key === key);
      it.ic = it.ic || []; if (!it.ic.includes(X)) it.ic.push(X);
      if (cover && /:(b2d|b2i|death|current|gp|haijo)$/.test(key)) coverAdd(key, X);
    };
    if (resK && !resK.error) {
      const FK = resK.F;
      resK.estates.filter(e => !e.presumptive).forEach(est => {
        const X = est.decId, xn = nm(X), K = est.key, dl = decLabel(K);
        if (est.inkyo) icAdd(`${X}:b2i`, X, `${xn}の出生から隠居までの戸籍（除籍・改製原戸籍）謄本（隠居及び家督相続の記載のあるもの）`, `${dl}の法定相続情報一覧図（不動産登記規則247条3項2号）`, K);
        else icAdd(`${X}:b2d`, X, `${xn}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本`, `${dl}の法定相続情報一覧図（不動産登記規則247条3項2号）`, K);
        if (!est.inkyo) icAdd(`${X}:jumin`, X, `${xn}の住民票の除票（取得できないときは戸籍の附票の写し）`, `${dl}の最後の住所の確認（法定相続情報一覧図。不動産登記規則247条3項3号）`, K);
        // 被相続人の最後の住所は一覧図に必ず記載される（不動産登記規則247条1項1号）ので、住民票除票も一覧図の写しで代わり得る
        if (!est.inkyo) coverAdd(`${X}:jumin`, K);
        est.excluded.forEach(x => {
          // 相続開始前に死亡した者（代襲なし）・廃除された者は一覧図に記載されないが、一覧図が相続人を確定しているので、その確認のための戸籍も一覧図の写しで代えられる
          if (/先に死亡|同時死亡|開始前に死亡/.test(x.reason)) coverAdd(`${x.id}:death`, K);
          if (/廃除/.test(x.reason)) coverAdd(`${x.id}:haijo:${X}`, K);
          if (/代襲原因/.test(x.reason)) icAdd(`${x.id}:b2d`, x.id, `${nm(x.id)}の出生から死亡までの戸籍（除籍・改製原戸籍）謄本`, `被代襲者${nm(x.id)}（法定相続情報一覧図。不動産登記規則247条3項2号）`, K);
        });
        est.heirs.forEach(h => {
          const hn = nm(h.id);
          if (FK.death(h.id)) {
            // 被相続人より後に死亡した相続人：死亡の記載のある戸籍（出生から死亡までの戸籍を集めるときはそれで足りる）
            if (seen.has(`${h.id}:b2d`) || resK.estates.some(e => e.decId === h.id)) icAdd(`${h.id}:b2d`, h.id, `${hn}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本`, `${dl}の相続人${hn}の確認（法定相続情報一覧図。不動産登記規則247条3項4号）`, K, false);
            else icAdd(`${h.id}:death`, h.id, `${hn}の死亡の記載のある戸籍（除籍）謄本`, `${dl}の相続人${hn}が${dl}の死亡後に死亡したことの確認（法定相続情報一覧図。不動産登記規則247条3項4号）`, K, false);
          } else {
            icAdd(`${h.id}:current`, h.id, `${hn}の現在の戸籍謄本（又は抄本）`, `${dl}の相続人であることの確認（法定相続情報一覧図。不動産登記規則247条3項4号）`, K);
            juminCover.set(h.id, (juminCover.get(h.id) || []).concat([K]));
            if (state.ichiran.addr) icAdd(`${h.id}:jumin`, h.id, `${hn}の住民票の写し（又は戸籍の附票）`, '一覧図に記載する相続人の住所の証明（法定相続情報一覧図。不動産登記規則247条4項）', K);
          }
        });
        if (est.order === 2 || est.order === 3) {
          // 兄弟姉妹・直系尊属が相続人となる場合：被相続人の親等に係る戸除籍謄本等が求められることがある（法務局の案内）
          const why = '直系尊属・兄弟姉妹が相続人となる場合の確認（法定相続情報一覧図。法務局の案内）';
          FK.parentsAt(X, est.T.date).forEach(pp => {
            if (est.order === 3) icAdd(`${pp.id}:b2d`, pp.id, `${nm(pp.id)}の出生から死亡までの戸籍（除籍・改製原戸籍）謄本`, why, K);
            if (FK.relDeath(pp.id, est.T) !== 1) icAdd(`${pp.id}:death`, pp.id, `${nm(pp.id)}の死亡の記載のある戸籍（除籍）謄本`, why, K);
          });
          if (est.order === 3) icAdd(`${X}:gp`, X, `${xn}の祖父母（直系尊属）の死亡の記載のある戸籍（除籍）謄本`, why, K);
        }
      });
      // 申出人が相続人の地位を相続により承継した者（数次相続の相続人）であるときは、これを証する書面（同項5号）。
      // 中身は、死亡した相続人の死亡の記載のある戸籍（その相続人の相続人の確定のための出生から死亡までの戸籍）と申出人の戸籍なので、戸籍の列挙に含める
      const io = state.ichiran, ests = resK.estates.filter(e => !e.presumptive);
      const est = ests.find(e => e.key === io.dec) || ests[0];
      if (est && io.applicant && !est.heirs.some(h => h.id === io.applicant)) {
        const X = est.decId, K = est.key, dl = decLabel(K), an = nm(io.applicant);
        const subKey = h => h.subsequentInkyo ? E.inkyoKey(h.id) : h.id;
        const via = est.heirs.find(h => h.subsequent && (resK.estates.find(e => e.key === subKey(h)) || { heirs: [] }).heirs.some(x => x.id === io.applicant));
        if (via) {
          const vn = nm(via.id), why5 = `申出人${an}が${decLabel(subKey(via))}の${via.subsequentInkyo ? '家督相続人' : '相続人'}として${dl}の相続人の地位を承継したことの証明（法定相続情報一覧図。不動産登記規則247条3項5号）`;
          const vk = `${via.id}:${via.subsequentInkyo ? 'b2i' : 'b2d'}`;
          icAdd(vk, via.id, via.subsequentInkyo ? `${vn}の出生から隠居までの戸籍（除籍・改製原戸籍）謄本（隠居及び家督相続の記載のあるもの）` : `${vn}の出生から死亡までの連続した戸籍（除籍・改製原戸籍）謄本`, why5, K, false);
          if (FK.death(io.applicant)) icAdd(`${io.applicant}:death`, io.applicant, `${an}の死亡の記載のある戸籍（除籍）謄本`, why5, K, false);
          else icAdd(`${io.applicant}:current`, io.applicant, `${an}の現在の戸籍謄本（又は抄本）`, why5, K, false);
          const it = items.find(i => i.key === vk); if (it && !it.purposes.includes(why5)) it.purposes.push(why5);
          const it2 = items.find(i => i.key === `${io.applicant}:current`); if (it2 && !it2.purposes.includes(why5)) it2.purposes.push(why5);
        }
      }
    }
    // 交付を受けた法定相続情報一覧図の写し（被相続人ごと。数次相続はそれぞれ）。取得済みにすると、遺言書検認申立書・相続放棄申述書の添付書類で、
    // その一覧図に記載された事項の確認のための戸籍を一覧図の写しに代えられる（裁判所ウェブサイトの各手続の案内。申立先の家庭裁判所に確認）
    cat = 'iccopy';
    if (resK && !resK.error) resK.estates.filter(e => !e.presumptive).forEach(est => add(`${est.key}:iccopy`, est.decId, `${decLabel(est.key)}の法定相続情報一覧図の写し（法務局で交付を受けたもの）`, '取得済みにすると、遺言書の検認・相続放棄の申述の添付書類で、この一覧図に記載された事項（被相続人の出生から死亡まで・相続開始時の相続人）の確認のための戸籍を、一覧図の写しに代えることができます。相続放棄では、被相続人の一覧図の写しに最後の住所が必ず記載される（不動産登記規則247条1項1号）ので、被相続人の住民票除票も省略します（家庭裁判所の案内では「戸籍に代えて法定相続情報一覧図の写しを提出できる場合がある」とされているにとどまるので、申立先の家庭裁判所の運用を確認してください）。相続登記では、一覧図の写し又は法定相続情報番号（11桁）の提供で、相続を証する情報（一覧図に相続人の住所が記載されていれば、その住所を証する情報も）に代えられます（不動産登記規則37条の3）'));
    items.forEach(it => { const c = icCover.get(it.key); if (c) it.icCover = [...c]; });
    // 相続人の住民票の写し：法定相続情報一覧図に住所を記載する相続人は、一覧図の申出に必要な書類（不動産登記規則247条4項）として上で挙げている。
    // 相続登記・遺産分割調停をする場合に必要なものとして別枠にまとめる（一覧図に必要なものは「一覧図」の印のまま）。
    // 一覧図に住所を記載しない場合や、相続放棄等により一覧図では扱わない者も、この別枠で挙げる
    cat = 'touki';
    const J1 = '相続登記で登記名義人となる相続人の住所の証明（不動産登記令別表30の項添付情報欄ハ。不動産を取得する相続人の分だけ）';
    const J2 = '遺産分割調停の申立て（裁判所の標準的な添付書類「相続人全員の住民票又は戸籍附票」）';
    res.final.forEach(f => {
      if (f.noHeir || P(f.id)?.corp) return;
      const key = `${f.id}:jumin`, it = items.find(i => i.key === key);
      if (it && it.ic) { [J1, J2].forEach(j => { if (!it.purposes.includes(j)) it.purposes.push(j); }); it.cat = 'touki'; return; }
      add(key, f.id, `${nm(f.id)}の住民票の写し（又は戸籍の附票）`, J1); add(key, f.id, '', J2);
    });
    // 法定相続情報一覧図の写しを取得済みにしたときは、その一覧図を作るために必要となった戸籍等（一覧図で代替可能となり得るもの）を、
    // 収集・管理の優先度に合わせて最後の区分にまとめる。
    // ただし、同じ書類が他の被相続人の一覧図（数次相続）にも必要なとき（「一覧図」の印が複数）は、その一覧図の写しも取得済みでなければ
    // まだ必要なので、元の区分に残す（必要となる一覧図・代替できる一覧図のすべてが取得済みのときだけまとめる）
    const icGot = K => (state.koseki[`${K}:iccopy`] || {}).status === 'got';
    items.forEach(it => {
      if (!(it.icCover || []).length) return;
      const need = [...new Set([...(it.ic || []), ...it.icCover])];
      if (need.every(icGot)) { it.cat = 'icsub'; it.icSub = need; }
    });
    // 相続人の住民票の写し：その者を相続人として記載し、相続人の住所の記載がある一覧図の写しを取得済みにしていて、
    // ほかの一覧図の申出（「一覧図」の印）にもう必要でなければ、一覧図で代替可能となり得るものにまとめる。
    // 遺産分割調停など裁判所の手続では、手続の種類や裁判所の運用により住民票を求められることがあるので、目的欄に注記する
    items.forEach(it => {
      const m = it.key.match(/^(.+):jumin$/); if (!m || it.cat !== 'touki') return;
      const ks = (juminCover.get(m[1]) || []).filter(K => icGot(K) && icAddrOf(K));
      if (!ks.length || !(it.ic || []).every(icGot)) return;
      it.cat = 'icsub'; it.icSub = ks;
      it.purposes.push(`${ks.map(K => decLabel(K)).join('・')}の法定相続情報一覧図の写し（相続人の住所の記載あり）を取得済み：相続登記では、一覧図の写し又は法定相続情報番号の提供で住所を証する情報に代えられる（不動産登記規則37条の3第2項）。遺産分割調停など裁判所の手続では、手続の種類や裁判所の運用を確認すること`);
    });
    const ORD = { legal: 0, concrete: 1, ichiran: 2, iccopy: 3, touki: 4, icsub: 5 };
    return items.map((it, i) => Object.assign(it, { i })).sort((a, b) => (a.cat === b.cat ? a.i - b.i : ORD[a.cat] - ORD[b.cat]));
  }
  const KS = { todo: '未取得', got: '取得済', haiki: '廃棄・滅失（交付不能）', na: '不要' };
  const KS_ALL = Object.assign({}, KS, { lost: '紛失' });
  // 状況の選択肢：廃棄・滅失（保存期間の経過等による交付不能）があり得るのは戸籍・除籍・住民票の除票等だけ。遺言書は「紛失」、家庭裁判所の証明書・登記事項証明書・協議書等は取得済か否かだけ
  const isKosekiDoc = it => /:(b2d|b2i|b2now|death|current|gp|haijo)$/.test(it.key) || (/:jumin$/.test(it.key) && !P(it.pid)?.corp);
  const ksFor = it => /:iccopy$/.test(it.key) ? { na: '利用しない', got: '取得済' } : isKosekiDoc(it) ? KS : /:will$/.test(it.key) ? { todo: KS.todo, got: KS.got, lost: '紛失', na: KS.na } : { todo: KS.todo, got: KS.got, na: KS.na };
  // 連続した戸籍の1通ごとの種類
  const KK = { cur: '現在戸籍', joseki: '除籍', kaisei_h: '改製原戸籍（平成改製）', kaisei_s: '改製原戸籍（昭和改製）', kaisei: '改製原戸籍', old: '旧法戸籍（明治・大正式）', other: 'その他' };
  const isChain = key => /:(b2d|b2i|b2now)$/.test(key);
  function guessKind(t) {
    if (/改製原/.test(t)) return /平成/.test(t) ? 'kaisei_h' : /昭和/.test(t) ? 'kaisei_s' : 'kaisei';
    if (/明治|大正|旧法/.test(t)) return 'old';
    if (/除籍/.test(t)) return 'joseki';
    if (/現在/.test(t)) return 'cur';
    return 'other';
  }
  // 1通ずつ入力していればその集計から行全体の状況を決める
  function kosekiStatus(k) {
    const parts = (k && k.parts) || [];
    if (!parts.length) return (k && k.status) || 'todo';
    const st = parts.map(x => x.status || 'todo').filter(v => v !== 'na');
    if (!st.length) return 'na';
    if (st.includes('todo')) return 'todo';
    return st.includes('haiki') ? 'haiki' : 'got';
  }
  // 相続放棄申述受理証明書の行には、相続放棄の申述事件の事件番号（「令和○年（家）第○号」）を入力できる
  const isHoukiKey = key => /:houki:/.test(key);
  const CASE_ERAS = ['令和', '平成', '昭和'];
  const caseOk = c => !!(c && c.y && c.n);
  const caseStr = c => caseOk(c) ? `${c.era || '令和'}${c.y}年（家）第${c.n}号` : '';
  const caseNum = t => zen2han(t).replace(/[^0-9元]/g, '');
  function partsFromHist(pid) {
    return String((P(pid) || {}).honsekiHist || '').split('\n').map(t => t.trim()).filter(Boolean).map(t => ({ kind: guessKind(t), text: t, status: 'todo', memo: '' }));
  }
  function renderKoseki() {
    const res = compute('legal'); const el = $('#kosekiBody');
    if (!res || res.error) { el.innerHTML = '<p class="muted">被相続人を選択してください。</p>'; return; }
    const resK = ichiranCompute();
    const icDecs = resK && !resK.error ? resK.estates.filter(e => !e.presumptive).map(e => e.key) : [];
    const allItems = buildKoseki(res, compute('concrete'), resK);
    const icOnly = !!state.view.kosekiIc && icDecs.length > 0;
    const items = icOnly ? allItems.filter(it => it.ic) : allItems;
    const cnt = { todo: 0, got: 0, haiki: 0, na: 0, lost: 0 };
    const stOf = it => { const st = kosekiStatus(state.koseki[it.key]), o = ksFor(it); return Object.prototype.hasOwnProperty.call(o, st) ? st : (o.todo ? 'todo' : 'na'); };
    items.forEach(it => { cnt[stOf(it)]++; });
    const nCat = { legal: 0, concrete: 0, ichiran: 0, iccopy: 0, touki: 0, icsub: 0 }; allItems.forEach(it => nCat[it.cat]++);
    const nIc = allItems.filter(it => it.ic).length;
    const CAT = { legal: '法定相続分', concrete: '具体的事情', ichiran: '一覧図のみ', iccopy: '一覧図の写し', touki: '登記・調停', icsub: '一覧図で代替' };
    const SEP = { icsub: 'ここから下は、法定相続情報一覧図で代替可能となり得るもの（取得済みにした一覧図の写しを作るために必要となった戸籍等と、住所の記載がある一覧図の写しで代わり得る相続人の住民票。手続によっては一覧図の写しに代えて提出できます。提出先の運用、特に裁判所では手続の種類や裁判所の運用を確認してください）', iccopy: 'ここから下は、交付を受けた法定相続情報一覧図の写し（被相続人ごと。取得済みにすると、遺言書の検認・相続放棄の申述の添付書類で、戸籍に代えることができます）', concrete: 'ここから下は、具体的事情を踏まえる場合に追加で必要なもの', ichiran: 'ここから下は、法定相続情報一覧図の申出にだけ必要なもの（戸籍の記載だけで判断するため、相続放棄をした者等も含む）', touki: 'ここから下は、相続登記・遺産分割調停をする場合に必要なもの（「一覧図」の印があるものは、一覧図に相続人の住所を記載するときは、法定相続情報一覧図の申出にも必要）' };
    const icLabel = it => icDecs.length > 1 ? '一覧図：' + it.ic.slice().sort((a, b) => icDecs.indexOf(a) - icDecs.indexOf(b)).map(decLabel).join('・') : '一覧図';
    let h = `<p class="summary">${icOnly ? '法定相続情報一覧図の申出に必要なもの ' : '全'}${items.length}件：未取得 ${cnt.todo}／取得済 ${cnt.got}／廃棄・滅失あり ${cnt.haiki}／不要 ${cnt.na}${cnt.lost ? `／紛失 ${cnt.lost}` : ''}</p>`;
    h += `<div class="kcat-legend"><span class="kcat-sw cat-legal">${esc(CAT.legal)}</span> 法定相続分（相続人の範囲と割合）の確認に必要なもの ${nCat.legal}件　<span class="kcat-sw cat-concrete">${esc(CAT.concrete)}</span> 具体的事情（遺言・遺産分割・相続分の譲渡等）を踏まえて取得者を確認する場合に追加で必要なもの ${nCat.concrete}件${nCat.ichiran ? `　<span class="kcat-sw cat-ichiran">${esc(CAT.ichiran)}</span> 法定相続情報一覧図の申出にだけ必要なもの ${nCat.ichiran}件` : ''}${nCat.iccopy ? `　<span class="kcat-sw cat-iccopy">${esc(CAT.iccopy)}</span> 交付を受けた法定相続情報一覧図の写し（取得済みにすると検認・相続放棄で戸籍に代えられます） ${nCat.iccopy}件` : ''}${nCat.touki ? `　<span class="kcat-sw cat-touki">${esc(CAT.touki)}</span> 相続登記・遺産分割調停をする場合に必要なもの ${nCat.touki}件` : ''}${nCat.icsub ? `　<span class="kcat-sw cat-icsub">${esc(CAT.icsub)}</span> 法定相続情報一覧図で代替可能となり得るもの ${nCat.icsub}件` : ''}`
      + (icDecs.length ? `<br><span class="kic-tag">一覧図</span> 法定相続情報一覧図の保管及び写しの交付の申出（不動産登記規則247条）に必要なもの ${nIc}件${icDecs.length > 1 ? '（数次相続では被相続人ごとに一覧図を作るので、どの被相続人の一覧図に必要かを示します）' : ''}<label class="chk noprint kic-only"><input type="checkbox" id="kosekiIc" ${icOnly ? 'checked' : ''}> 法定相続情報一覧図の申出に必要なものだけ表示</label>` : '')
      + `<br><small class="muted">左端の線は取得状況（灰：未取得、緑：取得済、橙：廃棄・滅失あり、赤：紛失、点線：不要）</small></div>`;
    if (icDecs.length) h += `<p class="kic-note"><small>法定相続情報一覧図の申出には、「一覧図」の印の書類のほか、申出人の氏名・住所を確認できる公的書類（運転免許証・マイナンバーカード表面の写しに原本と相違ない旨を記載して記名したもの、住民票記載事項証明書等。不動産登記規則247条3項6号）、代理人による申出のときは委任状等の代理人の権限を証する書面（同項7号）が必要です。相続人の戸籍謄抄本は、被相続人の死亡日以後の証明日のものを用意します。兄弟姉妹が相続人となる場合などは、被相続人の親等に係る戸除籍謄本等が求められることがあります（法務局の案内）。共通する書類は、同じ申出人が同じ登記所に同時に申し出るときは1通で足ります。</small></p>`;
    if (!nCat.concrete && !icOnly) h += '<p class="muted"><small>「具体的事情」タブで遺言・遺産分割等を入力すると、追加で必要な書類を色分けして表示します。</small></p>';
    h += `<table class="tbl koseki"><thead><tr><th>書類</th><th>目的</th><th>本籍等</th><th>状況・メモ</th></tr></thead><tbody>`;
    items.forEach((it, idx) => {
      if (idx > 0 && it.cat !== items[idx - 1].cat && SEP[it.cat]) h += `<tr class="kcat-sep cat-${esc(it.cat)}"><td colspan="4">${esc(SEP[it.cat])}</td></tr>`;
      const p = P(it.pid) || {}; const k = state.koseki[it.key] || {};
      const parts = k.parts || [];
      const st = stOf(it), KSi = ksFor(it);
      const chain = isChain(it.key);
      const bd = birthEvFrom(it.pid);
      const old = chain && bd && bd < '1926-12-25';
      let stat;
      if (chain && parts.length) {
        const c = { todo: 0, got: 0, haiki: 0, na: 0 }; parts.forEach(x => c[x.status || 'todo']++);
        stat = `<div class="kp-sum">${esc(String(parts.length))}通：取得済 ${c.got}／未取得 ${c.todo}${c.haiki ? `／<b>廃棄・滅失 ${c.haiki}</b>` : ''}${c.na ? `／不要 ${c.na}` : ''}</div>
          <table class="kparts"><tbody>${parts.map((x, i) => `<tr class="st-${esc(x.status || 'todo')}">
            <td><select class="kp-kind" data-k="${esc(it.key)}" data-i="${esc(String(i))}">${Object.entries(KK).map(([v, l]) => `<option value="${esc(v)}" ${v === x.kind ? 'selected' : ''}>${l}</option>`).join('')}</select>
              <input class="kp-text" data-k="${esc(it.key)}" data-i="${esc(String(i))}" value="${esc(x.text || '')}" placeholder="本籍・筆頭者"></td>
            <td><select class="kp-st" data-k="${esc(it.key)}" data-i="${esc(String(i))}">${Object.entries(KS).map(([v, l]) => `<option value="${esc(v)}" ${v === (x.status || 'todo') ? 'selected' : ''}>${l}</option>`).join('')}</select>
              <input class="kp-memo" data-k="${esc(it.key)}" data-i="${esc(String(i))}" value="${esc(x.memo || '')}" placeholder="メモ（請求先・取得日等）"></td>
            <td><button type="button" class="kp-del" data-k="${esc(it.key)}" data-i="${esc(String(i))}" title="この1通を削除" aria-label="この1通を削除">×</button></td></tr>`).join('')}</tbody></table>`;
      } else {
        stat = `<select data-k="${esc(it.key)}" class="ks">${Object.entries(KSi).map(([v, l]) => `<option value="${esc(v)}" ${v === st ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      }
      if (chain) stat += `<div class="kp-btns"><button type="button" class="kp-add" data-k="${esc(it.key)}">＋ 戸籍を1通追加</button>${p.honsekiHist ? ` <button type="button" class="kp-hist" data-k="${esc(it.key)}">本籍の変遷から取り込む</button>` : ''}</div>`
        + (parts.length ? '' : '<small class="muted">一部の除籍・改製原戸籍だけが廃棄・滅失しているときは、1通ずつ入力して状況を付けてください。</small>');
      h += `<tr class="st-${esc(st)} cat-${esc(it.cat)}"><td><span class="kcat-tag">${esc(CAT[it.cat])}</span>${it.ic && (it.cat !== 'ichiran' || icDecs.length > 1) ? `<span class="kic-tag">${esc(icLabel(it))}</span>` : ''}${esc(it.title)}${it.court ? '<br><small class="muted">（市区町村ではなく家庭裁判所・判決等）</small>' : ''}${/:iccopy$/.test(it.key) ? `<br><label class="chk"><input type="checkbox" class="kicaddr" data-k="${esc(it.key)}" ${icAddrOf(it.key.replace(/:iccopy$/, '')) ? 'checked' : ''}> 相続人の住所の記載あり</label>` : ''}${isHoukiKey(it.key) ? (() => { const c = k.caseNo || {}; return `<div class="kcase">事件番号 <select class="kc-era" data-k="${esc(it.key)}" aria-label="元号">${CASE_ERAS.map(x => `<option ${x === (c.era || '令和') ? 'selected' : ''}>${x}</option>`).join('')}</select><input class="kc-y" data-k="${esc(it.key)}" value="${esc(c.y || '')}" size="3" inputmode="numeric" aria-label="年">年（家）第<input class="kc-n" data-k="${esc(it.key)}" value="${esc(c.n || '')}" size="7" inputmode="numeric" aria-label="番号">号<br><small class="muted">入力すると、遺言書検認申立書の添付書類欄で、この事件で提出済みのはずの戸籍を除き「（その余の）添付書類は、この事件で提出済み」と記載します。</small></div>`; })() : ''}${old && st !== 'haiki' ? '<br><small class="hint">古い除籍・改製原戸籍は保存期間の経過により廃棄されている場合があります。</small>' : ''}</td>
        <td><small>${it.purposes.map(esc).join('<br>')}</small></td>
        <td><small>${it.doc ? '' : (p.honseki ? '本籍 ' + esc(p.honseki) : '') + (p.honsekiHist && !parts.length ? '<br>' + esc(p.honsekiHist).replace(/\n/g, '<br>') : '')}</small></td>
        <td>${stat}
          ${/:iccopy$/.test(it.key) ? `<label class="kicno-w"><small>法定相続情報番号（メモ）</small><input class="kicno" data-k="${esc(it.key)}" value="${esc(k.icNo || '')}" placeholder="11桁の番号" size="16"></label>` : ''}
          ${/:iccopy$/.test(it.key) && st === 'got' ? (() => { const K0 = it.key.replace(/:iccopy$/, ''), cands = icAppCands(resK, K0), mo = state.ichiran.mo || {}, canCopy = state.ichiran.dec === K0 && mo.on && !mo.re && (mo.kyoku || state.ichiran.applicant);
            return `<div class="kicrec"><small><b>当初の申出の記録</b>（再交付の申出書で、申出人・申出先の確認に使います）</small>
            <label><small>申出人</small><select class="kicapp" data-k="${esc(it.key)}"><option value="">（未入力）</option>${cands.map(c => `<option value="${esc(c.id)}" ${c.id === k.icApp ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}${k.icApp && !cands.some(c => c.id === k.icApp) ? `<option value="${esc(k.icApp)}" selected>${esc(nm(k.icApp) || '（不明）')}</option>` : ''}</select></label>
            <label><small>申出先の登記所（一覧図の保管登記所）</small><input class="kicoff" data-k="${esc(it.key)}" value="${esc(k.icOffice || '')}" placeholder="例：大阪法務局北出張所"></label>
            <label><small>写しの作成年月日（認証文の日付）</small><input class="kicdate" data-k="${esc(it.key)}" value="${esc(k.icDate ? wa(k.icDate) : '')}" placeholder="例：令和8年10月5日" size="14"></label>
            ${canCopy ? `<button type="button" class="kicfrom" data-k="${esc(it.key)}">一覧図タブの申出書の申出人・申出先を入れる</button>` : ''}</div>`; })() : ''}
          <input class="km" data-k="${esc(it.key)}" value="${esc(k.memo || '')}" placeholder="${esc(parts.length ? 'この書類全体のメモ' : 'メモ（請求先・取得日等）')}">
          ${st === 'haiki' ? `<div class="haiki">${parts.length ? '廃棄・滅失により交付を受けられない除籍・改製原戸籍について、' : ''}市区町村長の「除籍等の謄本を交付することができない」旨の証明書（いわゆる廃棄証明書・告知書）を取得してください。相続登記では、戸籍・残存する除籍等の謄本に加えこの証明書があれば足り、「他に相続人はない」旨の相続人全員の証明書は不要です（平成28年3月11日法務省民二第219号通達。明治5年式戸籍（壬申戸籍）を除く）。</div>` : ''}${st === 'lost' ? `<div class="haiki">遺言書を紛失したときは、遺言の内容を他の資料で確認することになります。公正証書遺言は公証役場で謄本の交付を受けられ、法務局に保管されている自筆証書遺言は遺言書情報証明書の交付を受けられます。検認を経た自筆証書遺言は、検認の調書（家事事件手続法211条）を含む家庭裁判所の事件記録の謄写等を請求できます（同法47条1項。当事者以外は利害関係の疎明と家庭裁判所の許可が必要。記録の保存期間を経過していることもあります）。必要書類一覧に「検認調書の謄写」を加えています。</div>` : ''}</td></tr>`;
    });
    h += '</tbody></table>';
    h += `<div class="note">ℹ 出生から死亡までの戸籍は、通常、現在戸籍（除籍）・改製原戸籍・転籍前の除籍など複数通に分かれます。廃棄・滅失しているのは保存期間を経過した古い除籍・改製原戸籍の一部であることが多いため、1通ずつ取得状況を付けられます。除籍簿・改製原戸籍簿の保存期間は当該年度の翌年から150年（戸籍法施行規則5条4項）。廃棄済みの部分は、残存する戸籍・除籍等で相続人を確定できるかを確認し、廃棄証明書を添付します。戸籍に記載されている者又はその配偶者・直系尊属・直系卑属は、磁気ディスクで調製された戸籍・除籍の謄本を本籍地以外の指定市町村長にも請求できます（戸籍法120条の2第1項1号・10条1項）。</div>`;
    el.innerHTML = h;
    const K = key => (state.koseki[key] = state.koseki[key] || { status: 'todo', memo: '' });
    const part = e => (K(e.dataset.k).parts || [])[+e.dataset.i];
    if ($('#kosekiIc')) $('#kosekiIc').onchange = e => { state.view.kosekiIc = e.target.checked; save(); renderKoseki(); };
    $$('.ks').forEach(s => s.onchange = () => { K(s.dataset.k).status = s.value; save(); renderKoseki(); });
    $$('.km').forEach(s => s.onchange = () => { K(s.dataset.k).memo = s.value; save(); });
    // 法定相続情報番号：アプリでは使わないメモ。相続登記では、一覧図の写しに代えて法定相続情報番号（11桁）を提供することで、相続を証する情報（一覧図に住所が記載されていれば住所を証する情報も）の提供に代えられる（不動産登記規則37条の3）
    $$('.kicno').forEach(s => s.onchange = () => { K(s.dataset.k).icNo = zen2han(s.value).trim().slice(0, 40); s.value = K(s.dataset.k).icNo; save(); });
    $$('.kicapp').forEach(s => s.onchange = () => { K(s.dataset.k).icApp = s.value; save(); });
    $$('.kicoff').forEach(s => s.onchange = () => { K(s.dataset.k).icOffice = s.value.replace(/[\s　]+/g, '').slice(0, 60); s.value = K(s.dataset.k).icOffice; s.classList.toggle('need', !!s.value && !splitOffice(s.value)); save(); });
    $$('.kicdate').forEach(s => s.onchange = () => { const d = parseDate(s.value.trim()); K(s.dataset.k).icDate = d || ''; if (d) s.value = wa(d); s.classList.toggle('need', !!s.value.trim() && !d); save(); });
    $$('.kicfrom').forEach(b => b.onclick = () => { const k = K(b.dataset.k), mo = moState(); if (state.ichiran.applicant) k.icApp = state.ichiran.applicant; if (mo.kyoku) k.icOffice = officeOf(mo); save(); renderKoseki(); });
    $$('.kicaddr').forEach(c => c.onchange = () => { K(c.dataset.k).icAddr = c.checked; save(); renderKoseki(); });
    $$('.kc-era, .kc-y, .kc-n').forEach(s => s.onchange = () => { const k = K(s.dataset.k); const c = k.caseNo = k.caseNo || { era: '令和', y: '', n: '' }; if (s.classList.contains('kc-era')) c.era = s.value; else { c[s.classList.contains('kc-y') ? 'y' : 'n'] = s.classList.contains('kc-y') ? caseNum(s.value) : caseNum(s.value).replace(/元/g, ''); s.value = c[s.classList.contains('kc-y') ? 'y' : 'n']; } save(); });
    $$('.kp-kind').forEach(s => s.onchange = () => { const x = part(s); if (x) x.kind = s.value; save(); });
    $$('.kp-text').forEach(s => s.onchange = () => { const x = part(s); if (x) x.text = s.value; save(); });
    $$('.kp-memo').forEach(s => s.onchange = () => { const x = part(s); if (x) x.memo = s.value; save(); });
    $$('.kp-st').forEach(s => s.onchange = () => { const x = part(s); if (x) x.status = s.value; save(); renderKoseki(); });
    $$('.kp-del').forEach(b => b.onclick = () => { const k = K(b.dataset.k); (k.parts || []).splice(+b.dataset.i, 1); if (k.parts && !k.parts.length) delete k.parts; save(); renderKoseki(); });
    $$('.kp-add').forEach(b => b.onclick = () => {
      const k = K(b.dataset.k); if (!k.parts) k.parts = [];
      if (k.parts.length >= 30) { notify('1つの書類に入力できるのは30通までです。'); return; }
      k.parts.push({ kind: 'other', text: '', status: 'todo', memo: '' }); save(); renderKoseki();
    });
    $$('.kp-hist').forEach(b => b.onclick = () => {
      const k = K(b.dataset.k); if (!k.parts) k.parts = [];
      const have = new Set(k.parts.map(x => x.text));
      const add = partsFromHist(b.dataset.k.split(':')[0]).filter(x => !have.has(x.text));
      if (!add.length) { notify('取り込む行がありません（入力済みの行と同じです）。'); return; }
      k.parts.push(...add.slice(0, 30 - k.parts.length)); save(); renderKoseki();
    });
  }
  function birthEvFrom(id) { return birthEv(id)?.date || ''; }

  // ===== 時期別ルール =====
  function renderRules() {
    const rows = [
      ['明治31.7.16〜昭和22.5.2', '明治民法', '戸主の死亡：家督相続（単独。第一種法定家督相続人は970条の順序：親等→男→嫡出→嫡出・庶子は私生子に先んずる→年長）／家族の死亡：遺産相続 直系卑属→配偶者→直系尊属→戸主（994条・996条）', '直系卑属がいないとき単独（996条）', '2分の1（庶子・私生子。1004条）', '（兄弟姉妹は遺産相続人でない）', '遺産相続：直系卑属が代襲（995条・1005条）／家督相続：974条', '放棄分は他の相続人の相続分に応じて帰属（1039条2項）。法定家督相続人は放棄不可（1020条）'],
      ['昭和22.5.3〜昭和22.12.31', '応急措置法', '直系卑属→直系尊属→兄弟姉妹、配偶者は常に（8条）', '1/3・1/2・2/3', '2分の1（7条2項→明治民法1004条）', '区別なし', '直系卑属のみ（兄弟姉妹の代襲なし：最判昭43.11.22）', '他の相続人の相続分に応じて帰属（7条2項→明治民法1039条2項）'],
      ['昭和23.1.1〜昭和37.6.30', '昭和22年改正民法', '同上', '1/3・1/2・2/3', '2分の1', '2分の1', '子・兄弟姉妹とも直系卑属が代襲（再代襲あり）', '放棄分は他の相続人の相続分に応じて帰属（旧939条2項・最判昭42.5.30）'],
      ['昭和37.7.1〜昭和55.12.31', '昭和37年改正民法', '子→直系尊属→兄弟姉妹、配偶者は常に', '1/3・1/2・2/3', '2分の1', '2分の1', '子：代襲・再代襲（被相続人の直系卑属に限る）／兄弟姉妹：再代襲あり', '初めから相続人とならなかったものとみなす（939条）'],
      ['昭和56.1.1〜平成25.9.4', '昭和55年改正民法', '同上', '1/2・2/3・3/4', '2分の1（平成13.7.1以後開始分は最大決平25.9.4により同等として扱われ得る）', '2分の1', '兄弟姉妹の代襲は子（甥姪）まで', '同上'],
      ['平成25.9.5〜', '平成25年改正後（現行）', '同上', '1/2・2/3・3/4', '同等', '2分の1', '同上', '同上'],
    ];
    $('#rulesBody').innerHTML = `<table class="tbl rules"><thead><tr><th>相続開始日</th><th>適用法令</th><th>相続人</th><th>配偶者の相続分<br><small>（卑属・尊属・兄弟姉妹と共同）</small></th><th>嫡出でない子</th><th>半血兄弟姉妹</th><th>代襲相続</th><th>相続放棄</th></tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i === 0 ? ' class="nowrap"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <h4>根拠（一次資料）</h4><ul class="src">
      ${['P1', 'P1K', 'P2', 'P3', 'P4', 'P5', 'P6', 'P5X'].map(k => `<li>${esc(E.BASIS[k])}</li>`).join('')}
      <li>同時死亡の推定（32条の2）、代襲（887条2項・3項）、配偶者（890条）、相続分（900条・901条）、放棄（939条）、特別養子（817条の9）、縁組・離縁（727条・729条・809条）は現行民法の条文による。</li>
      <li>戸籍の廃棄：除籍簿の保存期間150年（戸籍法施行規則5条4項）。除籍等が滅失等している場合の相続登記（平成28年3月11日法務省民二第219号通達）。</li></ul>
      <p class="muted">条文の出典：現行法は e-Gov 法令検索（Lawzilla 経由で確認）。改正法・附則は衆議院「制定法律」掲載の公布時本文（昭和22年法律第222号、昭和37年法律第40号、昭和55年法律第51号）、平成25年法律第94号は法務省掲載の法律本文。応急措置法は同法本文（昭和22年法律第74号）。明治民法（明治31年法律第9号）は名古屋大学「日本研究のための歴史情報 法令データベース」掲載の公布時本文（原本は国立公文書館所蔵の御署名原本）。判例は裁判所ウェブサイト掲載の裁判要旨・本文。</p>`;
  }

  // ===== データ =====
  function sample() {
    const s = emptyState();
    const add = (name, sex, o = {}) => { const id = uid('p'); s.persons.push(Object.assign({ id, name, sex, zokugara: '', honseki: '', address: '', toukiAddress: '', honsekiHist: '', note: '' }, o)); return id; };
    const ev = (type, date, o) => s.events.push(Object.assign({ id: uid('e'), type, date }, o));
    const taro = add('甲野太郎', 'M', { honseki: '大阪府大阪市北区西天満二丁目1番', address: '大阪府大阪市北区西天満二丁目1番10号', honsekiHist: '大阪府大阪市北区西天満二丁目1番 筆頭者 甲野太郎（除籍）\n大阪府大阪市北区西天満二丁目1番 筆頭者 甲野太郎（改製原戸籍）\n兵庫県神戸市中央区○○町3番 筆頭者 甲野一（除籍）' });
    const hana = add('甲野花子', 'F', { address: '大阪府大阪市北区西天満二丁目1番10号', honseki: '大阪府大阪市北区西天満二丁目1番' });
    const ichi = add('甲野一郎', 'M', { zokugara: '長男', address: '大阪府豊中市○○町1番1号' });
    const yoshi = add('甲野良子', 'F');
    const susu = add('甲野進', 'M', { address: '大阪府豊中市○○町1番1号', honseki: '大阪府豊中市○○町1番' });
    const natsu = add('甲野夏美', 'F', { address: '東京都千代田区○○一丁目2番3号', honseki: '大阪府豊中市○○町1番' });
    const haru = add('乙山春子', 'F', { zokugara: '長女', address: '京都府京都市左京区○○町5番地', honseki: '京都府京都市左京区○○町5番地' });
    const ume = add('丙川梅子', 'F');
    const jiro = add('丙川次郎', 'M', { zokugara: '男', address: '奈良県奈良市○○町2番地', honseki: '奈良県奈良市○○町2番地' });
    const sabu = add('甲野三郎', 'M', { zokugara: '養子', address: '大阪府大阪市北区西天満二丁目1番10号', honseki: '大阪府大阪市北区西天満二丁目1番' });
    ev('birth', '1930-03-01', { child: taro, legit: 'auto' }); ev('birth', '1933-04-02', { child: hana, legit: 'auto' });
    ev('marriage', '1955-04-01', { a: taro, b: hana });
    ev('birth', '1956-06-01', { child: ichi, father: taro, mother: hana, legit: 'auto' });
    ev('birth', '1959-08-15', { child: haru, father: taro, mother: hana, legit: 'auto' });
    ev('birth', '1940-02-01', { child: ume, legit: 'auto' });
    ev('birth', '1965-05-05', { child: jiro, father: taro, mother: ume, legit: 'auto' });
    ev('ninchi', '1965-06-01', { child: jiro, parent: taro });
    ev('birth', '1970-01-20', { child: sabu, legit: 'auto' });
    ev('adoption', '1990-03-01', { child: sabu, parents: [taro, hana], special: false });
    ev('birth', '1958-01-10', { child: yoshi, legit: 'auto' });
    ev('marriage', '1983-10-10', { a: ichi, b: yoshi });
    ev('birth', '1985-02-02', { child: susu, father: ichi, mother: yoshi, legit: 'auto' });
    ev('birth', '1987-07-07', { child: natsu, father: ichi, mother: yoshi, legit: 'auto' });
    ev('death', '1993-08-01', { person: ichi });
    ev('death', '1998-05-20', { person: taro });
    ev('houki', '1998-07-01', { person: haru, decedent: taro });
    ev('death', '2021-02-10', { person: hana });
    // 甲野三郎の家族と死亡（数次相続の3人目）
    const fuyu = add('甲野冬子', 'F', { address: '大阪府大阪市北区西天満二丁目1番10号' });
    const santa = add('甲野三太', 'M', { address: '大阪府大阪市北区西天満二丁目1番10号', honseki: '大阪府大阪市北区西天満二丁目1番' });
    ev('birth', '1972-03-03', { child: fuyu, legit: 'auto' });
    ev('marriage', '1995-05-05', { a: sabu, b: fuyu });
    ev('birth', '1998-09-09', { child: santa, father: sabu, mother: fuyu, legit: 'auto' });
    ev('death', '2024-06-01', { person: sabu });
    // 甲野三太の家族：三太と妻桜は同じ事故で死亡（同時死亡の推定）し、長女五月（未成年）には祖母甲野冬子が未成年後見人に選任された（数次相続の4人目）
    const sakura = add('甲野桜', 'F', { address: '大阪府大阪市北区西天満二丁目1番10号' });
    const satsuki = add('甲野五月', 'F', { zokugara: '長女', address: '大阪府大阪市北区西天満二丁目1番10号', honseki: '大阪府大阪市北区西天満二丁目1番' });
    ev('birth', '1999-04-04', { child: sakura, legit: 'auto' });
    ev('marriage', '2015-06-06', { a: santa, b: sakura });
    ev('birth', '2016-05-05', { child: satsuki, father: santa, mother: sakura, legit: 'auto' });
    ev('death', '2025-08-10', { person: santa, seq: 1 });
    ev('death', '2025-08-10', { person: sakura, seq: 1 });
    s.persons.find(p => p.id === satsuki).ward = { type: 'mikou', rep: fuyu, since: '2026-10-15', name: '', kana: '', zip: '', tel: '', address: '', corp: false, repTitle: '', repName: '', dairi: false };
    // 丙川次郎は成年被後見人（成年後見人は弁護士）
    s.persons.find(p => p.id === jiro).ward = { type: 'kouken', rep: '', name: '弁護士 丁野一郎', kana: 'チョウノイチロウ', zip: '530-0047', tel: '06-0000-0000', address: '大阪府大阪市北区西天満三丁目1番1号', corp: false, repTitle: '', repName: '', dairi: false };
    const hikari = add('社会福祉法人ひかり会', '', { third: true, corp: true, repTitle: '理事長', repName: '庚山五郎', address: '大阪府大阪市中央区○○一丁目1番1号' });
    s.rootId = taro;
    // 甲野太郎の公正証書遺言（平成9年1月10日付け）：ひかり会に10分の1を包括遺贈し、長男一郎に遺産の5分の1を相続させる（相続分の指定。一郎が先に死亡したときはその子に相続させる旨の条項あり）。残りは遺産分割協議
    s.adjust[taro] = { items: [
      { person: hikari, share: '1/10', basis: 'hokatsu', memo: '平成9年1月10日付け公正証書遺言' },
      { person: ichi, share: '1/5', basis: 'shitei', memo: '同遺言「遺産の5分の1を長男一郎に相続させる。一郎が先に死亡したときはその子に相続させる」', daishu: 'yes' },
      { person: hana, share: '1/2', basis: 'kyogi', memo: '平成11年3月1日付け遺産分割協議' },
      { person: sabu, share: '1/10', basis: 'kyogi', memo: '同協議' },
      { person: jiro, share: '1/10', basis: 'kyogi', memo: '同協議' }],
      notes: ['大阪市北区西天満二丁目1番の土地・建物 → 甲野花子（同遺産分割協議）'] };
    // 甲野花子の相続：乙山春子が相続分を甲野三郎に譲渡（令和3年5月1日）
    s.adjust[hana] = { items: [
      { person: sabu, share: '1/3', basis: 'heir', memo: '' },
      { person: sabu, share: '1/3', basis: 'joto', memo: '令和3年5月1日、乙山春子から相続分の譲渡' },
      { person: susu, share: '1/6', basis: 'heir', memo: '' },
      { person: natsu, share: '1/6', basis: 'heir', memo: '' }], notes: [] };
    // 甲野三郎の相続：自筆証書遺言で相続分を指定（妻冬子5分の3、子三太10分の3）し、孫五月に10分の1を包括遺贈
    s.adjust[sabu] = { items: [
      { person: fuyu, share: '3/5', basis: 'shitei', memo: '令和5年1月10日付け自筆証書遺言' },
      { person: santa, share: '3/10', basis: 'shitei', memo: '同遺言' },
      { person: satsuki, share: '1/10', basis: 'hokatsu', memo: '同遺言（孫五月に10分の1を包括遺贈）' }], notes: [] };
    // 甲野三太の相続：自筆証書遺言で妻桜と長女五月に2分の1ずつ相続させるとしていたが、桜は三太と同時に死亡したので（同時死亡の推定：民法32条の2）、
    // 桜への相続分の指定は効力を生じず（桜は相続人とならない）、その部分は法定相続により唯一の相続人である五月に帰属し、結局五月が全部を取得する
    s.adjust[santa] = { items: [
      { person: sakura, share: '1/2', basis: 'shitei', memo: '令和7年3月3日付け自筆証書遺言', daishu: 'no' },
      { person: satsuki, share: '1/2', basis: 'shitei', memo: '同遺言' }], notes: [] };
    // 説明図の計算方法：既定のとおり、具体的事情が入力されている相続はすべて具体的事情を考慮して計算する（相続ごとに法定相続に切り替えられる）
    s.diagram = Object.assign({}, s.diagram, { showShare: true, calc: { '*': 'concrete' } });
    // 甲野太郎の出生から死亡までの戸籍：父甲野一の除籍だけが廃棄済みという例
    s.koseki[`${taro}:b2d`] = { status: 'todo', memo: '', parts: [
      { kind: 'joseki', text: '大阪府大阪市北区西天満二丁目1番 筆頭者 甲野太郎', status: 'got', memo: '' },
      { kind: 'kaisei_s', text: '大阪府大阪市北区西天満二丁目1番 筆頭者 甲野太郎', status: 'got', memo: '' },
      { kind: 'old', text: '兵庫県神戸市中央区○○町3番 筆頭者 甲野一', status: 'haiki', memo: '神戸市中央区から廃棄証明書を取得' }] };
    // 甲野太郎の法定相続情報一覧図の写しは交付を受けており、その申出に必要な戸籍等もすべて取得済みという例
    // （必要書類一覧では、亡甲野花子等の一覧図にも必要なものを除き「一覧図で代替」の区分にまとまる）
    const got = (key, memo) => { s.koseki[key] = Object.assign(s.koseki[key] || {}, { status: 'got', memo }); };
    got(`${taro}:iccopy`, '大阪法務局北出張所で交付を受けた（3通）');
    Object.assign(s.koseki[`${taro}:iccopy`], { icApp: susu, icOffice: '大阪法務局北出張所', icDate: '2026-11-20' });
    got(`${taro}:jumin`, '大阪市北区役所で住民票の除票を取得');
    got(`${ichi}:b2d`, '大阪市北区役所・豊中市役所で取得');
    got(`${hana}:b2d`, '大阪市北区役所で取得');
    got(`${sabu}:b2d`, '大阪市北区役所で取得');
    got(`${susu}:current`, '豊中市役所で取得');
    got(`${natsu}:current`, '豊中市役所で取得');
    got(`${haru}:current`, '京都市左京区役所で取得');
    got(`${jiro}:current`, '奈良市役所で取得');
    got(`${susu}:jumin`, '豊中市役所で取得');
    got(`${natsu}:jumin`, '千代田区役所で取得');
    got(`${haru}:jumin`, '京都市左京区役所で取得');
    got(`${jiro}:jumin`, '奈良市役所で取得');
    s.doc = { author: '', created: '' };
    return s;
  }
  // サンプルの一覧。complex は既定の複雑な事例、それ以外は法務局「主な法定相続情報一覧図の様式及び記載例」の事例に沿ったもの（人名・住所等は架空）
  const SAMPLES = [
    ['complex', '複雑な事例（数次相続・代襲・相続放棄・嫡出でない子・養子・同時死亡・遺言・成年後見・未成年後見等）'],
    ['spouseKids', '法務局の記載例：配偶者・子'],
    ['illegit', '法務局の記載例：配偶者・子（嫡出でない子を含む。平成13年6月30日以前の開始）'],
    ['manyKids', '法務局の記載例：配偶者・子（子が多い場合）'],
    ['kidsOnly', '法務局の記載例：子のみ'],
    ['spouseParent', '法務局の記載例：配偶者・父母の一方'],
    ['spouseParents', '法務局の記載例：配偶者・父母'],
    ['spouseSiblings', '法務局の記載例：配偶者・兄弟姉妹'],
    ['halfSiblings', '法務局の記載例：配偶者・兄弟姉妹（父母の一方のみを同じくする者を含む）'],
    ['daishu', '法務局の記載例：代襲相続'],
    ['saidaishu', '法務局の記載例：再代襲'],
    ['kadoku', '法務局の記載例：家督相続（明治民法・戸主の死亡）'],
    ['inkyo', '法務局の記載例：隠居による家督相続と死亡による遺産相続（明治民法）'],
    ['adopt', '法務局の記載例：配偶者・子（養子を含む）'],
  ];
  // サンプルの住所の郵便番号（同梱の郵便番号データで引いたもの。○○の部分は架空なので、町域が分からない住所は市区町村の郵便番号）
  const SAMPLE_ZIP = [['大阪府大阪市北区西天満', '530-0047'], ['大阪府大阪市中央区', '539-0000'], ['大阪府豊中市', '560-0000'], ['京都府京都市左京区', '606-0000'], ['奈良県奈良市', '630-0000'], ['東京都千代田区', '100-0000']];
  function fillSampleZip(s) { s.persons.forEach(p => { const z = p.address && SAMPLE_ZIP.find(([a]) => p.address.startsWith(a)); if (z) p.zip = z[1]; }); return s; }
  function sampleOf(key) { return fillSampleZip(key && key !== 'complex' && SAMPLES.some(x => x[0] === key) ? simpleSample(key) : sample()); }
  function simpleSample(key) {
    const s = emptyState();
    const add = (name, sex, o = {}) => { const id = uid('p'); s.persons.push(Object.assign({ id, name, sex, zokugara: '', honseki: '', address: '', toukiAddress: '', honsekiHist: '', note: '' }, o)); return id; };
    const ev = (type, date, o) => s.events.push(Object.assign({ id: uid('e'), type, date }, o));
    const ADDR = n => `大阪府大阪市中央区○○町${n}丁目${n}番${n}号`;
    const birth = (id, date, f, m) => ev('birth', date, Object.assign({ child: id, legit: 'auto' }, f ? { father: f } : {}, m ? { mother: m } : {}));
    const old = key === 'kadoku' || key === 'inkyo';
    const dec = add('乙野太郎', 'M', { honseki: '大阪府大阪市中央区○○町一丁目1番', address: ADDR(1) });
    let app = '';
    const spouse = (date, born) => { const w = add('乙野花子', 'F', { address: ADDR(1) }); birth(w, born || '1952-05-05'); ev('marriage', date, { a: dec, b: w }); return w; };
    const kid = (name, sex, date, f, m, n) => { const k = add(name, sex, { address: ADDR(n || 2) }); birth(k, date, f, m); return k; };
    if (['spouseParent', 'spouseParents', 'spouseSiblings', 'halfSiblings'].includes(key)) {
      // 子のない被相続人：父母（・兄弟姉妹）
      const fa = add('乙野一男', 'M', { address: ADDR(3) }), mo = add('乙野和子', 'F', { address: ADDR(3) });
      birth(fa, '1948-02-02'); birth(mo, '1950-03-03');
      if (key === 'halfSiblings') {
        // 父の前婚の子（父のみを同じくする兄）
        const ex = add('丙田幸子', 'F'); birth(ex, '1949-09-09');
        ev('marriage', '1970-04-01', { a: fa, b: ex });
        kid('乙野一郎', 'M', '1972-07-07', fa, ex, 4);
        ev('divorce', '1975-03-31', { a: fa, b: ex });
      }
      ev('marriage', '1977-04-01', { a: fa, b: mo });
      if (key === 'spouseSiblings') kid('乙野一郎', 'M', '1978-06-06', fa, mo, 4);
      birth(dec, '1980-01-10', fa, mo);
      if (key === 'spouseSiblings' || key === 'halfSiblings') kid('乙野春子', 'F', '1983-08-08', fa, mo, 5);
      if (key === 'spouseSiblings') kid('乙野二郎', 'M', '1986-10-10', fa, mo, 6);
      app = spouse('2008-11-11', '1982-12-12');
      if (key === 'spouseParent') ev('death', '2015-04-04', { person: fa });
      if (key === 'spouseSiblings' || key === 'halfSiblings') { ev('death', '2015-04-04', { person: fa }); ev('death', '2020-09-30', { person: mo }); }
      ev('death', '2024-03-01', { person: dec });
    } else if (old) {
      // 明治民法：戸主の死亡による家督相続（第一種法定家督相続人）
      birth(dec, '1880-01-10');
      const w = add('乙野ハナ', 'F'); birth(w, '1885-05-05'); ev('marriage', '1903-04-01', { a: dec, b: w });
      app = kid('乙野一郎', 'M', '1905-06-06', dec, w);
      kid('乙野二郎', 'M', '1908-08-08', dec, w, 3);
      kid('乙野ハル', 'F', '1910-10-10', dec, w, 4);
      if (key === 'inkyo') {
        // 長男が子のないまま先に死亡 → 隠居により二男が家督相続人。隠居者の死亡は家族の死亡として遺産相続
        const ichi = s.persons.find(x => x.name === '乙野一郎').id;
        s.persons.find(x => x.id === ichi).address = '';
        ev('death', '1920-08-08', { person: ichi });
        ev('death', '1928-02-02', { person: w });
        ev('inkyo', '1932-04-01', { person: dec, kadokuHeir: '' });
        ev('death', '1941-05-05', { person: dec });
        app = s.persons.find(x => x.name === '乙野二郎').id;
      } else ev('death', '1935-04-01', { person: dec, koshu: true, kadokuHeir: '' });
    } else {
      birth(dec, key === 'saidaishu' ? '1930-01-10' : '1950-01-10');
      const w = spouse(key === 'saidaishu' ? '1955-04-01' : '1975-04-01', key === 'saidaishu' ? '1933-05-05' : '1952-05-05');
      app = w;
      if (key === 'illegit') {
        app = kid('乙野一郎', 'M', '1977-06-06', dec, w);
        const um = add('丙山梅子', 'F'); birth(um, '1955-02-02');
        const j = kid('丙山次郎', 'M', '1980-07-07', null, um, 3);
        ev('ninchi', '1981-01-15', { child: j, parent: dec });
        ev('death', '2000-05-01', { person: dec });
      } else if (key === 'manyKids') {
        ['一郎', '春子', '二郎', '夏子', '三郎', '秋子', '四郎', '冬子'].forEach((n, i) => kid('乙野' + n, n.endsWith('郎') ? 'M' : 'F', `${1976 + i * 2}-0${(i % 9) + 1}-15`, dec, w, i + 2));
        ev('death', '2024-03-01', { person: dec });
      } else if (key === 'kidsOnly') {
        app = kid('乙野一郎', 'M', '1977-06-06', dec, w);
        kid('乙野春子', 'F', '1979-09-09', dec, w, 3);
        ev('death', '2015-02-01', { person: w });
        ev('death', '2024-03-01', { person: dec });
      } else if (key === 'daishu') {
        const ichi = kid('乙野一郎', 'M', '1977-06-06', dec, w);
        kid('乙野春子', 'F', '1979-09-09', dec, w, 3);
        const yo = add('乙野良子', 'F'); birth(yo, '1978-03-03'); ev('marriage', '2003-05-05', { a: ichi, b: yo });
        kid('乙野健', 'M', '2005-04-04', ichi, yo, 4); kid('乙野彩', 'F', '2008-08-08', ichi, yo, 4);
        ev('death', '2020-10-10', { person: ichi });
        ev('death', '2024-03-01', { person: dec });
      } else if (key === 'saidaishu') {
        const ichi = kid('乙野一郎', 'M', '1956-06-06', dec, w);
        kid('乙野春子', 'F', '1959-09-09', dec, w, 3);
        const yo = add('乙野良子', 'F'); birth(yo, '1958-03-03'); ev('marriage', '1980-05-05', { a: ichi, b: yo });
        const ken = kid('乙野健', 'M', '1982-04-04', ichi, yo, 4);
        const mi = add('乙野美和', 'F'); birth(mi, '1984-02-02'); ev('marriage', '2008-06-06', { a: ken, b: mi });
        kid('乙野翔', 'M', '2010-01-01', ken, mi, 5); kid('乙野葵', 'F', '2012-12-12', ken, mi, 5);
        ev('death', '2010-10-10', { person: ichi });
        ev('death', '2018-03-03', { person: ken });
        ev('death', '2019-01-20', { person: w });
        ev('death', '2024-03-01', { person: dec });
        app = s.persons.find(x => x.name === '乙野春子').id;
      } else if (key === 'adopt') {
        kid('乙野一郎', 'M', '1977-06-06', dec, w); kid('乙野春子', 'F', '1979-09-09', dec, w, 3);
        const sb = kid('乙野三郎', 'M', '1982-02-02', null, null, 4);
        ev('adoption', '2005-04-01', { child: sb, parents: [dec, w], special: false });
        ev('death', '2024-03-01', { person: dec });
      } else {
        // spouseKids
        kid('乙野一郎', 'M', '1977-06-06', dec, w); kid('乙野春子', 'F', '1979-09-09', dec, w, 3);
        ev('death', '2024-03-01', { person: dec });
      }
    }
    s.rootId = key === 'inkyo' ? E.inkyoKey(dec) : dec;
    s.ichiran = Object.assign({}, s.ichiran, { dec: s.rootId, applicant: app, selfAuthor: true, authorType: 'self', pair: key === 'inkyo' });
    s.doc = { author: '', created: '' };
    return s;
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ===== 描画 =====
  // ===== 遺言書検認申立書（裁判所の様式と同じレイアウトで作る。様式のファイルは持たない） =====
  // 遺言書の検認：民法1004条。管轄は相続を開始した地を管轄する家庭裁判所（家事事件手続法209条1項）
  function knState() {
    // 同じオブジェクトを返す（フォームの再描画をしない更新でも、bindKennin が持つ参照と state.kennin を一致させる）
    if (!state.kennin || typeof state.kennin !== 'object') state.kennin = {};
    const k = state.kennin;
    for (const [key, v] of Object.entries({ court: '', date: '', applicant: '', qual: '1', count: '1', seal: '', sealBy: '', sealOther: '', keep: '', keepDate: '', keepOther: '', place: '', notes: '', att1: '', att2: '', signName: true, useIc: false, certRecv: '', extra: [], exclude: [], appManual: {} })) if (!(key in k)) k[key] = Array.isArray(v) ? [] : v;
    if (!k.appManual || typeof k.appManual !== 'object') k.appManual = {};
    if (!k.rep || typeof k.rep !== 'object') k.rep = repBlank(); if (!Array.isArray(k.rep.ids)) k.rep.ids = []; if (!k.rep.manual) k.rep.manual = repBlank().manual;
    if (!Array.isArray(k.extra)) k.extra = []; if (!Array.isArray(k.exclude)) k.exclude = [];
    return k;
  }
  // 申立人：人物から選ぶか、遺言書の保管者で人物に登録していない者は直接入力（k.applicant === '__manual'）
  const KN_MANUAL = '__manual';
  const knApp = k => k.applicant === KN_MANUAL ? Object.assign({ name: '', kana: '', honseki: '', zip: '', address: '', tel: '' }, k.appManual) : (P(k.applicant) || {});
  const knAppBirth = k => k.applicant === KN_MANUAL ? (parseDate(k.appManual.birth || '') || '') : (birthEv(k.applicant)?.date || '');
  // 申立人の法定代理人（申立日〔空欄なら今日〕の時点で未成年者・成年被後見人等のとき）
  const knRep = k => { const iso = parseDate(k.date || '') || today(); return !k.applicant ? { reps: [], need: false, minor: false, consent: '', cands: [], ward: '' } : k.applicant === KN_MANUAL ? repInfo('', k.rep, iso, parseDate(k.appManual.birth || '') || '') : repInfo(k.applicant, k.rep, iso); };
  const eraOf = iso => { const m = /^(明治|大正|昭和|平成|令和)(元|\d+)年(\d+)月(\d+)日$/.exec(wa(iso)); return m ? { era: m[1], y: m[2], m: m[3], d: m[4] } : null; };
  // 相続人等目録：申立て時点の入力による相続人（数次相続では相続人の相続人）と受遺者
  function knParties(k) {
    const dec = E.baseId(state.rootId);
    const res = compute('legal'); if (!res || res.error) return { list: [], res };
    const est = res.estates[0], out = [];
    res.final.filter(f => !f.noHeir && !f.share.isZero()).forEach(f => {
      // 続柄は、遺言者に最も近い経路（直接の相続人ならその続柄）で書く
      const route = (f.routes.slice().sort((x, y) => x.route.length - y.route.length)[0] || { route: [dec] }).route;
      const last = route[route.length - 1];
      const e2 = res.estates.find(e => e.key === last) || est;
      const h = e2.heirs.find(x => x.id === f.id);
      const zk = h ? ichiranZoku(h, e2.decId, res.F, 'koseki') : '';
      const via = route.slice(1).map(x => decLabel(x) + 'の').join('');
      out.push({ id: f.id, kind: route.length > 1 ? '相続人' : '相続人', zoku: via + zk, auto: true });
    });
    // 受遺者（具体的事情タブで包括受遺者等として入力した者）
    const adj = (state.adjust || {})[dec];
    ((adj && adj.items) || []).forEach(x => { if (x.person && P(x.person) && (x.basis === 'hokatsu' || (P(x.person).third && x.basis !== 'joto')) && !out.some(o => o.id === x.person)) out.push({ id: x.person, kind: '受遺者', zoku: P(x.person).third ? '' : '', auto: true }); });
    k.extra.forEach(x => { if (x.person && P(x.person) && !out.some(o => o.id === x.person)) out.push({ id: x.person, kind: x.kind || '受遺者', zoku: '', auto: false }); });
    const list = out.filter(o => !k.exclude.includes(o.id)).map(o => Object.assign(o, { label: o.id === k.applicant && o.kind === '相続人' ? '申立人兼相続人' : (o.id === k.applicant ? '申立人兼' + o.kind : o.kind) }));
    return { list, all: out, res };
  }
  // 相続放棄をした者の、遺言者（被相続人）との関係：配偶者・第1順位（子・代襲者）・第2順位（直系尊属）・第3順位（兄弟姉妹・おいめい）。
  // via は代襲者のときの被代襲者（本来の相続人）
  function knRenPos(F, D, x, date) {
    if (F.spouseAt(D, date) === x) return { order: 0, via: [] };
    const upTo = (id, hit, depth, path) => { if (depth > 6) return null; for (const p of F.parentsAt(id, date)) { if (hit(p.id)) return path; const r = upTo(p.id, hit, depth + 1, [p.id, ...path]); if (r) return r; } return null; };
    const d = upTo(x, id => id === D, 0, []); if (d) return { order: 1, via: d };
    const asc = (id, depth) => depth <= 6 && F.parentsAt(id, date).some(p => p.id === x || asc(p.id, depth + 1));
    if (asc(D, 0)) return { order: 2, via: [], parent: F.parentsAt(D, date).some(p => p.id === x) };
    const dps = new Set(F.parentsAt(D, date).map(p => p.id));
    const isSib = id => id !== D && F.parentsAt(id, date).some(p => dps.has(p.id));
    if (isSib(x)) return { order: 3, via: [] };
    const n = upTo(x, isSib, 0, []); if (n !== null) { const sib = F.parentsAt(n[0] || x, date).find(p => isSib(p.id)); return { order: 3, via: sib ? [sib.id, ...n] : n }; }
    return null;
  }
  // 相続放棄の申述人 x が添付する（はずの）戸籍：裁判所ウェブサイト「相続の放棄の申述」の標準的な添付書類（申述人の順位ごと）。
  // 必要書類一覧の行（items）のキー -> 'full'（全部）| 'death'（死亡の記載のあるものだけ）。申述人自身の戸籍謄本・被相続人の住民票除票等は含めない
  function renounceDocs(F, dec, x, date, items) {
    const pos = knRenPos(F, dec, x, date); if (!pos) return null;
    const keys = new Set(items.map(it => it.key)), map = new Map();
    const mark = (key, how) => { if (keys.has(key) && map.get(key) !== 'full') map.set(key, how); };
    const isDesc = id => { const up = (y, depth) => depth <= 6 && F.parentsAt(y, date).some(p => p.id === dec || up(p.id, depth + 1)); return up(id, 0); };
    const viaDeath = () => pos.via.forEach(v => { mark(`${v}:death`, 'full'); mark(`${v}:b2d`, 'death'); });
    if (pos.order <= 1) { mark(`${dec}:b2d`, 'death'); viaDeath(); }
    else {
      mark(`${dec}:b2d`, 'full');
      items.forEach(it => { if (/:(b2d|death)$/.test(it.key) && it.pid !== dec && it.pid !== x && isDesc(it.pid)) mark(it.key, 'full'); });
      if (pos.order === 3 || !pos.parent) F.parentsAt(dec, date).forEach(pp => mark(`${pp.id}:death`, 'full'));
      if (pos.order === 3) { mark(`${dec}:gp`, 'full'); viaDeath(); }
    }
    return { pos, map };
  }
  // 法定相続情報一覧図の写しで代えられる戸籍：キー→一覧図の被相続人（必要書類一覧で「一覧図の写し」を取得済みにしたもの）
  const icGotAny = () => Object.entries(state.koseki || {}).some(([key, v]) => /:iccopy$/.test(key) && v && v.status === 'got');
  function icCoverMap(res) {
    const out = new Map(); if (!res || res.error) return out;
    const resK = ichiranCompute(); if (!resK || resK.error) return out;
    const got = K => (state.koseki[`${K}:iccopy`] || {}).status === 'got';
    buildKoseki(res, null, resK).forEach(it => {
      const cv = it.icCover || [];
      // 相続人の現在の戸籍は、慎重に、その者が相続人となっている相続（数次相続を含む）すべての一覧図の写しが取得済みのときだけ代える。
      // 一つの一覧図が直接証明するのは、その被相続人の相続人であることだけなので
      if (/:current$/.test(it.key)) { if (cv.length && cv.every(got)) out.set(it.key, cv[0]); return; }
      const K = cv.find(got); if (K) out.set(it.key, K);
    });
    return out;
  }
  const IC_CUR_NOTE = '相続人の現在の戸籍は、その者が相続人となっている相続（数次相続を含む）すべての一覧図の写しを取得済みにしたときだけ代えます（一つの一覧図が直接証明するのは、その被相続人の相続人であることだけなので、慎重な扱いにしています）。';
  const icLabel1 = K => `${decLabel(K)}の法定相続情報一覧図の写し`;
  // 一覧図の写しを、相続の順（第1次相続から）に並べる
  const icSort = list => { const r = ichiranCompute(), ord = r && !r.error ? r.estates.map(e => e.key) : []; return list.slice().sort((a, b) => ord.indexOf(a) - ord.indexOf(b)); };
  // 遺言書検認申立書の添付書類。必要書類一覧（法定相続分の確認に必要な戸籍）から作り、
  // 同じ遺言者（被相続人）についての相続放棄の申述事件の事件番号が入力されていれば、その事件で提出済みのはずの戸籍を除く
  // （裁判所ウェブサイトの「相続の放棄の申述」の標準的な添付書類〔申述人の順位ごと〕による）
  function knAttach(res, dec) {
    const out = { cases: [], used: [], lines: [], none: false, deducted: new Map(), icUsed: [] };
    if (!res || res.error) return out;
    // 法定相続情報一覧図の写しで戸籍に代える（検認タブで選んだとき）
    const cov = state.kennin && state.kennin.useIc ? icCoverMap(res) : new Map();
    const covered = key => { const K = cov.get(key); if (K && !out.icUsed.includes(K)) out.icUsed.push(K); return !!K; };
    const est = res.estates[0], F = res.F, date = est.T.date;
    const items = buildKoseki(res, null, null).filter(it => it.cat === 'legal');
    const byKey = new Map(items.map(it => [it.key, it]));
    // 遺言者の相続についての相続放棄の申述事件（事件番号が入力されているもの）
    const houki = items.filter(it => isHoukiKey(it.key) && it.key.split(':')[2] === dec && caseOk((state.koseki[it.key] || {}).caseNo));
    houki.forEach(it => { const c = caseStr(state.koseki[it.key].caseNo); if (!out.cases.includes(c)) out.cases.push(c); });
    const ded = out.deducted; // key -> 'full'（全部提出済み）| 'death'（死亡の記載のあるものだけ提出済み）
    const mark = (key, how) => { if (!byKey.has(key)) return false; if (ded.get(key) !== 'full') ded.set(key, how); return true; };
    houki.filter(it => it.key.split(':').length === 3).forEach(it => {
      const rd = renounceDocs(F, dec, it.pid, date, items); if (!rd) return;
      let hit = false;
      rd.map.forEach((how, key) => { hit = mark(key, how) || hit; });
      const c = caseStr(state.koseki[it.key].caseNo); if (hit && !out.used.includes(c)) out.used.push(c);
    });
    // 通数：1通ずつ入力していれば（不要・廃棄滅失を除いた）その数、連続した戸籍で未入力なら空欄、その他は1通
    const ks = key => state.koseki[key] || {};
    const cnt = key => { const parts = (ks(key).parts || []).filter(x => x.status !== 'na' && x.status !== 'haiki'); return ks(key).parts && ks(key).parts.length ? parts.length : isChain(key) ? '' : 1; };
    const lineOf = (it, label) => {
      if (kosekiStatus(ks(it.key)) === 'na') return null;
      if (covered(it.key)) return null;
      const how = ded.get(it.key);
      if (how === 'full') return null;
      let n = cnt(it.key);
      if (how === 'death') { if (n !== '') { n -= 1; if (n <= 0) return null; } label = label.replace(/（出生から死亡までのもの）$/, '（出生から死亡までのもの。死亡の記載のあるものを除く）').replace(/謄本$/, '謄本（死亡の記載のあるものを除く）'); }
      return { label, n, key: it.key };
    };
    const d = byKey.get(`${dec}:b2d`);
    const l1 = d ? lineOf(d, '遺言者の戸（除）籍謄本（全部事項証明書）（出生から死亡までのもの）') : null;
    if (l1) { l1.main = 1; out.lines.push(l1); }
    const heirs0 = items.filter(it => /:current$/.test(it.key) && kosekiStatus(ks(it.key)) !== 'na'), heirs = heirs0.filter(it => !covered(it.key));
    if (heirs.length) out.lines.push({ label: heirs.length < heirs0.length ? '相続人（法定相続情報一覧図の写しで代えない者）の戸籍謄本（全部事項証明書）' : '相続人全員の戸籍謄本（全部事項証明書）', n: heirs.length, main: 2 });
    items.forEach(it => {
      if (it.key === `${dec}:b2d` || /:current$/.test(it.key) || !/:(b2d|b2i|death|gp|haijo)$/.test(it.key)) return;
      const l = lineOf(it, it.title); if (l) out.lines.push(l);
    });
    // 出生から死亡までの戸籍を添付するときは、同じ者の「死亡の記載のある戸籍」はその中にあるので重ねて書かない
    out.lines = out.lines.filter(l => !(l.key && /:death$/.test(l.key) && out.lines.some(m => m.key === l.key.replace(/:death$/, ':b2d'))));
    out.icUsed = icSort(out.icUsed);
    if (out.icUsed.length) out.lines.unshift(...out.icUsed.map(K => ({ label: icLabel1(K), n: 1, ic: K })));
    out.none = !out.lines.length;
    return out;
  }
  // 戸籍以外の添付書類：申立人の後見登記等の登記事項証明書、法定代理人・法人の当事者の代表者事項証明書等
  function knExtra(k, list) {
    const out = [], r = knRep(k);
    if (k.applicant && k.applicant !== KN_MANUAL && r.ward && r.ward !== 'mikou' && r.need) out.push({ label: '申立人の後見登記等の登記事項証明書', n: 1 });
    repDocs(r).forEach(t => out.push({ label: t, n: 1 }));
    const ap = k.applicant && k.applicant !== KN_MANUAL ? P(k.applicant) : null;
    if (ap && ap.corp && !list.some(o => o.id === ap.id)) out.push({ label: corpDocTitle(ap.name, '申立人'), n: 1 });
    list.forEach(o => { const q = P(o.id); if (q && q.corp) out.push({ label: corpDocTitle(q.name, o.label || o.kind), n: 1 }); });
    return out;
  }
  // 検認タブに出す、添付書類の説明
  function knAttInfo(dec) {
    const att = knAttach(compute('legal'), dec);
    const ext = knExtra(knState(), knParties(knState()).list);
    let h = `<b>添付書類</b>（必要書類一覧から作ります）<ul class="kn-attl">${att.lines.concat(ext).map(l => `<li>${esc(l.label)}　${esc(l.n === '' ? '（通数未入力）' : l.n + '通')}</li>`).join('') || '<li>（必要書類一覧から添付する戸籍はありません）</li>'}</ul>`;
    if (att.icUsed.length) h += `<div>${esc(att.icUsed.map(icLabel1).join('、'))}に記載された事項（被相続人の出生から死亡まで・相続開始時の相続人）の確認のための戸籍は、一覧図の写しに代えています。一覧図に記載されない事項（被相続人より後に死亡した相続人の死亡、相続放棄により相続人となった者など）の戸籍は、引き続き添付します。${IC_CUR_NOTE}裁判所ウェブサイトの案内では、戸籍に代えて法定相続情報一覧図の写しを提出できる場合があるとされているにとどまるので、一覧図の写しを戸籍に代えて使うことについては、申立先の家庭裁判所の運用を確認してください。</div>`;
    else if (state.kennin && state.kennin.useIc) h += `<div class="warn">⚠ 「法定相続情報一覧図の写しで戸籍に代える」を選んでいますが、${icGotAny() ? '一覧図の写しで代えられる戸籍がありません' : '必要書類一覧で「一覧図の写し」を取得済みにしたものがありません'}。</div>`;
    // 管轄（相続が開始した地＝遺言者の最後の住所地）の確認：遺言者の一覧図の写しには最後の住所が記載されるが、提出しないときは住民票除票等を求められることがある
    h += att.icUsed.includes(dec)
      ? `<p class="hint">遺言者の法定相続情報一覧図の写しには最後の住所が必ず記載される（不動産登記規則247条1項1号）ので、管轄（相続が開始した地を管轄する家庭裁判所。家事事件手続法209条1項、民法883条）の確認にも使えると考えられます（申立先の家庭裁判所の運用を確認してください）。</p>`
      : `<p class="hint">遺言者の住民票除票又は戸籍附票は、裁判所ウェブサイトの検認の標準的な添付書類には挙げられていませんが、法定相続情報一覧図の写し（最後の住所が記載される）を提出しないときは、管轄（相続が開始した地を管轄する家庭裁判所。家事事件手続法209条1項、民法883条）の調査のために提出を求められることがあります。</p>`;
    if (att.used.length) h += `<div>${esc(att.used.join('、'))}で提出済みのはずの戸籍（${esc([...att.deducted].map(([key, how]) => { const it = buildKoseki(compute('legal'), null, null).find(x => x.key === key); return (it ? it.title : key) + (how === 'death' ? 'のうち死亡の記載のあるもの' : ''); }).join('、'))}）を除き、「${esc(att.lines.length ? 'その余の添付書類' : '添付書類')}は、${esc(att.used.join('、'))}で提出済み」と記載します。</div>`;
    h += `<p class="hint">通数は、必要書類一覧で連続した戸籍を1通ずつ入力していればその数（不要・廃棄滅失を除く）を数えます。同じ書類は1通で足ります（相続人の戸籍が遺言者の戸籍と同じときは、必要書類一覧でその相続人の現在の戸籍を「不要」にすると添付書類から外れます）。相続放棄の申述事件の事件番号を必要書類一覧の相続放棄申述受理証明書の行に入力すると、その事件に添付したはずの戸籍（裁判所ウェブサイトの「相続の放棄の申述」の標準的な添付書類のうち、申述人の順位〔配偶者・子等は被相続人の死亡の記載のある戸籍、直系尊属・兄弟姉妹等は被相続人の出生から死亡までの戸籍等〕に応じたもの）を除いて「提出済み」と記載します。相続放棄の申述も相続が開始した地を管轄する家庭裁判所に申述する（家事事件手続法201条1項）ので、通常は検認と同じ家庭裁判所の事件です。裁判所ウェブサイトの検認の案内には、先行事件で提出済みの書類の扱いの記載はないので（相続の放棄の申述の案内には、先行する相続放棄等の事件で提出済みのものは不要との記載があります）、申立ての際に家庭裁判所に確認してください。</p>`;
    return h;
  }
  // 警告（フォームを作り直さずに更新できるよう分けておく）
  function knWarnHtml(k, dp, dd, list, res) {
    const warn = [];
    if (!dd) warn.push('遺言者（被相続人）の死亡の日が入力されていません。');
    if (!k.applicant) warn.push('申立人を選んでください（遺言書の保管者、又は保管者がない場合に遺言書を発見した相続人。民法1004条1項）。');
    else if (!knApp(k).address) warn.push('申立人の住所が入力されていません。');
    if (k.applicant === KN_MANUAL && !k.appManual.name) warn.push('申立人の氏名が入力されていません。');
    if (k.applicant) { const r = knRep(k); repWarn(r, knApp(k).name || '申立人', false, k.applicant, parseDate(k.date || '') || today()).forEach(t => warn.push(t)); }
    if (!dp.address) warn.push('遺言者の最後の住所が入力されていません（管轄の家庭裁判所の判定にも使います）。');
    const icCov = k.useIc ? icCoverMap(res || compute('legal')) : new Map();
    const todo = buildKoseki(res || compute('legal'), null, null).filter(it => !/:iccopy$/.test(it.key) && !icCov.has(it.key) && kosekiStatus(state.koseki[it.key]) === 'todo');
    if (todo.length) warn.push(`必要書類一覧に未取得の書類が${todo.length}件あります。戸籍の取得が済んでいないと、相続人等が不足している可能性があります（申立て時点で判明している相続人全員と受遺者を記載します）。`);
    if (list.some(o => !(P(o.id) || {}).address)) warn.push('住所が入力されていない相続人等がいます。');
    if (list.length > 6) warn.push(`相続人等が${list.length}人いるので、相続人等目録を続きのページにも出します。`);
    return warn.map(t => `<div class="warn">⚠ ${esc(t)}</div>`).join('');
  }
  // 文字入力の変更では、フォームは作り直さず（入力中のフォーカスやボタンのクリックを失わないよう）、警告と申立書だけを更新する
  function refreshKennin() {
    const k = knState(), dec = E.baseId(state.rootId), dp = P(dec);
    if (!dp || E.isInkyoKey(state.rootId) || !$('#kn-warn')) { renderKennin(); return; }
    const { list, res } = knParties(k);
    $('#kn-warn').innerHTML = knWarnHtml(k, dp, deathEv(dec), list, res);
    $('#knPages').innerHTML = buildKennin(k, list, dec); paginate($('#knPages'), '遺言書検認');
  }
  async function renderKennin() {
    const el = $('#knBody'), k = knState();
    const dec = E.baseId(state.rootId), dp = P(dec);
    if (!dp) { el.innerHTML = '<p class="muted">入力タブで被相続人（遺言者）を選択してください。</p>'; $('#knPages').innerHTML = ''; return; }
    if (E.isInkyoKey(state.rootId)) { el.innerHTML = '<p class="warn">被相続人の選択が「隠居による家督相続」になっています。遺言書の検認は、遺言者の死亡による相続について申し立てます。被相続人の選択を死亡による相続にしてください。</p>'; $('#knPages').innerHTML = ''; return; }
    const dd = deathEv(dec);
    const { list, all, res } = knParties(k);
    // 発見者として申し立てられるのは相続人（民法1004条1項後段）
    // 申立人になれるのは、申立日（空欄なら今日）の時点で生存している者（相続人等目録に載せる者でも、既に死亡している者は申し立てられない）
    const refDate = parseDate(k.date || '') || today();
    const heirIds = all.filter(o => o.kind === '相続人' && !deadOn(o.id, refDate)).map(o => o.id);
    const deadSel = k.applicant && k.applicant !== KN_MANUAL && deadOn(k.applicant, refDate) ? k.applicant : '';
    if (deadSel || (k.qual === '2' && k.applicant && !heirIds.includes(k.applicant))) { k.applicant = ''; save(); }
    const liveOpts = state.persons.filter(p => p.id !== dec && !deadOn(p.id, refDate)).sort((a, b) => (birthEv(a.id)?.date || '9') < (birthEv(b.id)?.date || '9') ? -1 : 1)
      .map(p => `<option value="${esc(p.id)}" ${p.id === k.applicant ? 'selected' : ''}>${esc(p.name)}${birthEv(p.id)?.date ? '（' + esc(wa(birthEv(p.id).date)) + '生）' : ''}</option>`).join('');
    const opts = (sel, arr) => arr.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
    let h = `<div class="grid2 kn-form">
      <label>申立資格<select id="kn-qual">${opts(k.qual, [['1', '1 遺言書の保管者'], ['2', '2 遺言書の発見者']])}</select></label>
      <label>申立人${k.qual === '2' ? '（発見者は相続人に限る）' : ''}<select id="kn-app"><option value="">（選択してください）</option>${k.qual === '2'
        ? heirIds.map(id => `<option value="${esc(id)}" ${id === k.applicant ? 'selected' : ''}>${esc(nm(id))}</option>`).join('')
        : liveOpts + `<option value="${esc(KN_MANUAL)}" ${k.applicant === KN_MANUAL ? 'selected' : ''}>（人物に登録していない者を直接入力）</option>`}</select></label>
      ${k.qual === '1' && k.applicant === KN_MANUAL ? `<fieldset class="span-all kn-man"><legend>申立人（直接入力）</legend><div class="grid2">
        <label>氏名<input id="kn-m-name" value="${esc(k.appManual.name || '')}"></label>
        <label>フリガナ<input id="kn-m-kana" value="${esc(k.appManual.kana || '')}"></label>
        <label>生年月日<input id="kn-m-birth" value="${esc(k.appManual.birth || '')}" placeholder="例：昭和40年5月5日"></label>
        <label>電話番号<input id="kn-m-tel" value="${esc(k.appManual.tel || '')}" inputmode="tel"></label>
        <label class="span-all">本籍<input id="kn-m-honseki" value="${esc(k.appManual.honseki || '')}"></label>
        <div class="row zip-row span-all"><label>郵便番号<input id="kn-m-zip" value="${esc(k.appManual.zip || '')}" size="9" inputmode="numeric"></label><button type="button" id="kn-m-zip2addr">郵便番号から住所</button><button type="button" id="kn-m-addr2zip">住所から郵便番号</button></div>
        <label class="span-all">住所<input id="kn-m-addr" value="${esc(k.appManual.address || '')}"></label></div></fieldset>` : ''}
      ${repUI('kn', k.rep, knRep(k), k.applicant ? (knApp(k).name || '申立人') : '申立人')}
      <label>遺言書の通数<input id="kn-count" value="${esc(k.count)}" size="3" inputmode="numeric"></label>
      <label>申立日（空欄なら今日）<input id="kn-date" value="${esc(k.date)}" placeholder="例：令和8年12月10日"></label>
      <label class="span-all">家庭裁判所（支部を含む）<span class="row"><input id="kn-court" value="${esc(k.court)}" size="24" placeholder="例：大阪家庭裁判所堺支部"><select id="kn-courtsel"></select></span></label>
      <div id="kn-courtinfo" class="span-all hint"></div>
      <label>封印等の状況<select id="kn-seal">${opts(k.seal, [['', '（選択）'], ['1', '1 封印されている'], ['2', '2 封印されていたが相続人が開封した'], ['3', '3 開封されている'], ['4', '4 その他']])}</select></label>
      <label>${k.seal === '2' ? '開封した相続人' : k.seal === '4' ? 'その他（具体的に）' : '（2・4 を選んだときの記載）'}<input id="kn-sealx" value="${esc(k.seal === '2' ? k.sealBy : k.sealOther)}" ${k.seal === '2' || k.seal === '4' ? '' : 'disabled'}></label>
      <label>保管・発見の状況<select id="kn-keep">${opts(k.keep, [['', '（選択）'], ['1', '1 申立人が遺言者から預かり、保管してきた'], ['2', '2 申立人が発見した'], ['3', '3 遺言者が貸金庫に保管していたが、遺言者の死後、申立人が保管している'], ['4', '4 その他']])}</select></label>
      <label>${k.keep === '4' ? 'その他（具体的に）' : '日付（預かった日・発見した日・保管を始めた日）'}<input id="kn-keepx" value="${esc(k.keep === '4' ? k.keepOther : k.keepDate)}" placeholder="${esc(k.keep === '4' ? '' : '例：令和8年11月20日')}"></label>
      <label class="span-all">場所<input id="kn-place" value="${esc(k.place)}" placeholder="例：申立人の自宅金庫"></label>
      <label class="span-all">特記事項・その他<textarea id="kn-notes" rows="2">${esc(k.notes)}</textarea></label>
      <div class="span-all kn-attinfo">${knAttInfo(dec)}</div>
      <label class="chk span-all"><input type="checkbox" id="kn-useic" ${k.useIc ? 'checked' : ''} ${k.useIc || icGotAny() ? '' : 'disabled'}> 法定相続情報一覧図の写しで戸籍に代える（必要書類一覧で「一覧図の写し」を取得済みにしたもの。一覧図に記載されない事項の戸籍は、引き続き添付します）</label>
      <label>添付書類：遺言者の戸（除）籍謄本の通数（空欄なら必要書類一覧から）<input id="kn-att1" value="${esc(k.att1)}" size="3" inputmode="numeric"></label>
      <label>添付書類：相続人全員の戸籍謄本の通数（空欄なら必要書類一覧から）<input id="kn-att2" value="${esc(k.att2)}" size="3" inputmode="numeric"></label>
      <label class="chk span-all"><input type="checkbox" id="kn-sign" ${k.signName ? 'checked' : ''}> 申立人の氏名を記名欄に記載する（押印は別途）</label>
      <label>検認済証明書の受領方法<select id="kn-certrecv"><option value="" ${!k.certRecv ? 'selected' : ''}>未定（受領欄は空欄）</option><option value="kofu" ${k.certRecv === 'kofu' ? 'selected' : ''}>交付（受領欄に申立人を記入）</option><option value="yuso" ${k.certRecv === 'yuso' ? 'selected' : ''}>郵送（受領欄は空欄）</option></select></label>
    </div>`;
    h += `<h3>相続人等目録</h3><table class="tbl"><thead><tr><th>載せる</th><th>区分</th><th>氏名</th><th>続柄</th><th>住所</th></tr></thead><tbody>`;
    all.forEach(o => { const p = P(o.id) || {}; const on = !k.exclude.includes(o.id); h += `<tr${on ? '' : ' class="muted"'}><td><input type="checkbox" class="kn-inc" data-id="${esc(o.id)}" ${on ? 'checked' : ''}></td><td>${esc(on ? (list.find(x => x.id === o.id) || o).label : o.kind)}${o.auto ? '' : ' <button class="link kn-del" data-id="' + esc(o.id) + '">削除</button>'}</td><td>${esc(p.name || '')}</td><td>${esc(o.zoku)}</td><td>${esc(p.address || '')}${p.address ? '' : ' <span class="warn-t">住所未入力</span>'}</td></tr>`; });
    h += `</tbody></table><div class="row"><label>人物を追加<select id="kn-addp"><option value="">（選択）</option>${personOptions('', false, dec)}</select></label><label>区分<select id="kn-addk">${opts('受遺者', [['受遺者', '受遺者'], ['相続人', '相続人']])}</select></label><button id="kn-add">目録に追加</button></div>`;
    h += `<p class="hint">相続人は、入力されている親族関係から、申立て時点の相続人（被相続人より後に死亡した相続人については、その相続人）を載せています。受遺者は、具体的事情タブで包括受遺者として入力した者等です（特定遺贈の受遺者は「人物を追加」で加えてください）。</p>`;
    if (deadSel) h += `<div class="warn">⚠ ${esc(`申立人に選ばれていた${nm(deadSel)}は、${k.date ? '申立日' : '今日'}（${wa(refDate)}）の時点で死亡しているので、申立人にできません。選択を外しました。`)}</div>`;
    h += `<div id="kn-warn">${knWarnHtml(k, dp, dd, list, res)}</div>`;
    h += `<p class="hint">遺言書の検認は、遺言書の保管者（保管者がないときは発見した相続人）が、相続の開始を知った後遅滞なく請求します（民法1004条1項）。公正証書遺言と、法務局で保管されている自筆証書遺言は検認が要りません（同条2項、法務局における遺言書の保管等に関する法律11条）。申立書は、裁判所の「遺言書検認申立書」の様式と同じ項目・配置で作っています。提出前に、管轄の家庭裁判所の最新の様式・必要書類・費用（収入印紙は遺言書1通につき800円等）を確認してください。</p>`;
    el.innerHTML = h;
    // 管轄の候補
    const ci = await courtsFor(dp.address, dp.zip);
    const csel = $('#kn-courtsel');
    if (csel) {
      // 家裁出張所の管内では、出張所（取り扱う場合）と、出張所の区域を管轄区域に含む本庁・支部の両方を選べるようにする
      csel.innerHTML = '<option value="">（管轄の候補から選ぶ）</option>' + ci.list.map(x => `<option value="${esc(x.c)}">${esc(x.c)}${x.n ? '：' + esc(x.n.slice(0, 40)) : ''}</option>` + (x.o ? `<option value="${esc(x.o)}">${esc(x.o)}（出張所で取り扱う場合）${x.n ? '：' + esc(x.n.slice(0, 30)) : ''}</option>` : '')).join('');
      csel.hidden = !ci.list.length;
      if (!k.court && ci.list.length === 1) { k.court = ci.list[0].c; $('#kn-court').value = k.court; save(); }
      const info = !ci.city ? '遺言者の最後の住所（又は郵便番号）から市区町村を特定できないため、管轄の候補を出せません。'
        : !ci.list.length ? `${ci.pref}${ci.city}の管轄は、管轄区域表で見つかりませんでした。`
        : `相続を開始した地（遺言者の最後の住所：${ci.pref}${ci.city}）を管轄する家庭裁判所の候補：${ci.list.map(x => x.c + (x.o ? `（${x.o}の管内）` : '') + (x.n ? `〔${x.n}〕` : '')).join('／')}。${ci.list.length > 1 ? '市区町村の一部の区域ごとに管轄が分かれています。最後の住所がどの区域に当たるか確認してください。' : ''}${ci.list.some(x => x.o) ? `家裁出張所は家庭裁判所が定めた範囲の家事事件の事務を取り扱います（家庭裁判所出張所設置規則2項）。出張所で遺言書の検認を取り扱っていないときは、出張所の区域を管轄区域に含む${ci.list.filter(x => x.o).map(x => x.c).join('・')}に申し立てます。` : ''}（裁判所ウェブサイト「裁判所の管轄区域」の管轄区域表〔市町村名等は${ci.asof}現在の行政区画等による。${ci.got}取得〕をもとにしています。事件の種類等により提出先が異なることがあるので、申立ての際は裁判所に確認してください。）`;
      $('#kn-courtinfo').textContent = info;
    }
    $('#knPages').innerHTML = buildKennin(k, list, dec); paginate($('#knPages'), '遺言書検認');
    bindKennin();
  }
  function bindKennin() {
    const k = knState();
    const up = () => {
      const before = { qual: k.qual, applicant: k.applicant, seal: k.seal, keep: k.keep, date: k.date, useIc: !!k.useIc };
      Object.assign(k, { applicant: $('#kn-app').value, qual: $('#kn-qual').value, count: $('#kn-count').value.trim(), date: $('#kn-date').value.trim(), court: $('#kn-court').value.trim(), seal: $('#kn-seal').value, keep: $('#kn-keep').value, place: $('#kn-place').value, notes: $('#kn-notes').value, att1: $('#kn-att1').value.trim(), att2: $('#kn-att2').value.trim(), signName: $('#kn-sign').checked });
      if ($('#kn-useic')) k.useIc = $('#kn-useic').checked;
      if ($('#kn-certrecv')) k.certRecv = $('#kn-certrecv').value;
      const sx = $('#kn-sealx').value; if (k.seal === '2') k.sealBy = sx; else if (k.seal === '4') k.sealOther = sx;
      const kx = $('#kn-keepx').value; if (k.keep === '4') k.keepOther = kx; else k.keepDate = kx;
      if (k.applicant !== before.applicant) k.rep = repBlank();
      save();
      // 申立資格・申立人・封印等・保管の状況の選択はフォームの形が変わり、申立日は申立人の候補が変わるので作り直す
      if (k.qual !== before.qual || k.applicant !== before.applicant || k.seal !== before.seal || k.keep !== before.keep || k.date !== before.date || !!k.useIc !== before.useIc) renderKennin(); else refreshKennin();
    };
    if ($('#kn-m-name')) {
      const upm = () => { const b0 = k.appManual.birth; k.appManual = { name: $('#kn-m-name').value.trim(), kana: $('#kn-m-kana').value.trim(), birth: $('#kn-m-birth').value.trim(), tel: $('#kn-m-tel').value.trim(), honseki: $('#kn-m-honseki').value.trim(), zip: normZip($('#kn-m-zip').value) ? fmtZip(normZip($('#kn-m-zip').value)) : $('#kn-m-zip').value.trim(), address: $('#kn-m-addr').value.trim() }; $('#kn-m-zip').value = k.appManual.zip; save(); if (b0 !== k.appManual.birth) renderKennin(); else refreshKennin(); };
      ['#kn-m-name', '#kn-m-kana', '#kn-m-birth', '#kn-m-tel', '#kn-m-honseki', '#kn-m-zip', '#kn-m-addr'].forEach(s => { $(s).onchange = upm; });
      $('#kn-m-zip2addr').onclick = async () => { const z = normZip($('#kn-m-zip').value); if (!z) { notify('郵便番号を7桁で入力してください'); return; } const c = await zipToAddr(z); if (!c.length) { notify('この郵便番号は見つかりません'); return; } if (!$('#kn-m-addr').value.trim() || !$('#kn-m-addr').value.startsWith(c[0])) $('#kn-m-addr').value = c.length === 1 ? c[0] : commonPrefix(c); upm(); };
      $('#kn-m-addr2zip').onclick = async () => { const r = await addrToZip($('#kn-m-addr').value.trim()); if (!r) { notify('住所から郵便番号を特定できません'); return; } $('#kn-m-zip').value = fmtZip(r.zip); upm(); };
    }
    ['#kn-app', '#kn-qual', '#kn-count', '#kn-date', '#kn-court', '#kn-seal', '#kn-sealx', '#kn-keep', '#kn-keepx', '#kn-place', '#kn-notes', '#kn-att1', '#kn-att2', '#kn-sign', '#kn-useic', '#kn-certrecv'].forEach(s => { if ($(s)) $(s).onchange = up; });
    bindRep('kn', k.rep, renderKennin, refreshKennin);
    if ($('#kn-courtsel')) $('#kn-courtsel').onchange = () => { if ($('#kn-courtsel').value) { k.court = $('#kn-courtsel').value; $('#kn-court').value = k.court; save(); refreshKennin(); } };
    $$('.kn-inc').forEach(c => c.onchange = () => { const id = c.dataset.id; k.exclude = k.exclude.filter(x => x !== id); if (!c.checked) k.exclude.push(id); save(); renderKennin(); });
    $$('.kn-del').forEach(b => b.onclick = () => { k.extra = k.extra.filter(x => x.person !== b.dataset.id); save(); renderKennin(); });
    if ($('#kn-add')) $('#kn-add').onclick = () => { const id = $('#kn-addp').value; if (!id) return; if (!k.extra.some(x => x.person === id)) k.extra.push({ person: id, kind: $('#kn-addk').value }); k.exclude = k.exclude.filter(x => x !== id); save(); renderKennin(); };
  }
  // 申立書の各ページ（A4縦）。様式の「太枠の中」の項目を埋める
  // ===== 法定代理人（未成年者・成年被後見人等）。遺言書検認申立書・相続放棄申述書で共通 =====
  // 満年齢（基準日 iso の時点。年齢計算ニ関スル法律）
  const ageOn = (birth, iso) => { if (!birth || !iso) return null; const [by, bm, bd] = birth.split('-').map(Number), [y, m, d] = iso.split('-').map(Number); return y - by - ((m < bm || (m === bm && d < bd)) ? 1 : 0); };
  // 法定代理人等の資格。特別代理人は、利益相反行為についてのもの（民法826条・860条。家庭裁判所が選任）と、未成年者・成年被後見人に法定代理人がない場合等のもの（家事事件手続法19条1項。裁判長が選任）がある
  const REP_Q = ['親権者', '未成年後見人', '成年後見人', '保佐人', '補助人', '任意後見人', '特別代理人（民法826条・860条）', '特別代理人（家事事件手続法19条）'];
  const qShort = q => String(q || '').replace(/（.*$/, '');
  const repBlank = () => ({ ids: [], man: false, manual: { qual: '親権者', pid: '', name: '', kana: '', zip: '', address: '', tel: '', corp: false, repTitle: '', repName: '' } });
  const repNorm = (r, obj, str, mid, pick) => { const o = obj(r), m = obj(o.manual); return { ids: (Array.isArray(o.ids) ? o.ids : []).map(mid).filter(Boolean).slice(0, 4), man: !!o.man, manual: { qual: m.qual === '特別代理人' ? REP_Q[6] : pick(m.qual, REP_Q, '親権者'), pid: mid(m.pid), name: str(m.name, 100), kana: str(m.kana, 100), zip: str(m.zip, 10), address: str(m.address, 300), tel: str(m.tel, 30), corp: !!m.corp, repTitle: str(m.repTitle, 50), repName: str(m.repName, 100) } }; };
  // 親権者の候補：基準日に生存している父母。養子は養親（と養親の配偶者である実親）（民法818条2項・3項）
  function parentCands(pid, iso) {
    let F; try { F = E.makeFacts(state, {}); } catch (e) { return []; }
    const ps = F.parentsAt(pid, iso) || [];
    const ad = ps.filter(x => x.kind === 'adopt').map(x => x.id);
    const list = ad.length ? ps.filter(x => x.kind === 'adopt' || ad.some(a => F.spouseAt(a, iso) === x.id)) : ps;
    const seen = new Set();
    return list.filter(x => !seen.has(x.id) && seen.add(x.id) && !deadOn(x.id, iso)).map(x => ({ id: x.id, kind: x.kind, married: list.some(y => y.id !== x.id && F.spouseAt(x.id, iso) === y.id) }));
  }
  // 申立人・申述人 pid（直接入力の申立人は pid なし・birth を渡す）の法定代理人
  function repInfo(pid, rep, iso, manualBirth) {
    const p = pid ? (P(pid) || {}) : {};
    const birth = pid ? (birthEv(pid)?.date || '') : (manualBirth || '');
    const age = ageOn(birth, iso);
    const r = { age, minor: age !== null && age < 18, ward: (!pid ? '' : (p.ward && p.ward.type) || ''), w: p.ward || null, cands: [], reps: [], need: false, consent: '' };
    const fromP = (q, qual, id) => ({ qual, name: q.name || '', kana: q.kana || '', zip: q.zip || '', address: q.address || '', tel: q.tel || '', id: id || '', corp: !!q.corp, repTitle: q.repTitle || '', repName: q.repName || '' });
    if (r.minor) {
      r.need = true;
      if (pid) r.cands = parentCands(pid, iso);
      rep.ids.filter(id => r.cands.some(c => c.id === id)).forEach(id => r.reps.push(fromP(P(id) || {}, '親権者', id)));
      // 未成年後見人（人物の編集画面で「未成年後見」を入力したとき）
      if (r.w && r.w.type === 'mikou' && !rep.man) { const q = r.w.rep ? P(r.w.rep) : null; const x = q ? fromP(q, '未成年後見人', r.w.rep) : fromP(r.w, '未成年後見人'); if (x.name) r.reps.push(x); }
    } else if (r.w && r.w.type !== 'mikou') {
      if (r.ward === 'kouken' || r.w.dairi) {
        r.need = true;
        if (!rep.man) { const q = r.w.rep ? P(r.w.rep) : null; const x = q ? fromP(q, WARD_R[r.ward], r.w.rep) : fromP(r.w, WARD_R[r.ward]); if (x.name) r.reps.push(x); }
      } else r.consent = r.ward;
    }
    if (rep.man && (r.need || r.consent || r.minor)) { const m = rep.manual, q = m.pid ? P(m.pid) : null; const x = q ? fromP(q, m.qual, m.pid) : Object.assign({ id: '' }, m); if (x.name) r.reps.push(x); }
    return r;
  }
  // 記名押印欄：「本人法定代理人（資格）代理人」。法定代理人がいなければ本人
  function repSign(name, r, self) {
    if (self && self.corp && corpRep(self)) name = `${name}　${corpRep(self)}`;
    if (!r.reps.length) return name || '';
    const by = new Map(); r.reps.forEach(x => { const q = qShort(x.qual); if (!by.has(q)) by.set(q, []); by.get(q).push(x.name + (x.corp && corpRep(x) ? `　${corpRep(x)}` : '')); });
    return `${name || ''}法定代理人` + [...by].map(([q, ns]) => `（${q}）${ns.join('・')}`).join('　');
  }
  // 法定代理人の入力欄
  // 法定代理人について添付するもの：法人なら代表者事項証明書、利益相反の特別代理人なら選任の審判書謄本
  const repDocs = r => r.reps.map(y => y.corp ? corpDocTitle(y.name, `法定代理人（${qShort(y.qual)}）`) : y.qual === REP_Q[6] ? `特別代理人（${y.name}）の選任の審判書謄本` : '').filter(Boolean);
  function repUI(pfx, rep, r, who) {
    if (!r.need && !r.consent && !r.minor) return '';
    const hk = pfx === 'hk';
    let h = `<fieldset class="span-all kn-rep"><legend>法定代理人</legend>`;
    if (r.minor) h += `<p>${esc(who)}は、${r.age}歳の未成年者です（民法4条）。${esc(hk ? '相続の放棄は法定代理人（親権者・未成年後見人）が代理して申述します（民法824条・859条1項、家事事件手続法17条1項・民事訴訟法31条）。' : '申立ては法定代理人（親権者・未成年後見人）がします（家事事件手続法17条1項・民事訴訟法31条）。')}</p>`
      + (r.w && r.w.type === 'mikou' && r.reps.some(x => x.qual === '未成年後見人') && !rep.man ? `<p>人物の編集画面で入力した未成年後見人（${esc(r.reps.find(x => x.qual === '未成年後見人').name)}）を記載します。未成年後見人の選任は未成年者の戸籍に記載されます。</p>` : '')
      + (r.cands.length ? `<div class="row">${r.cands.map(c => `<label class="chk"><input type="checkbox" class="${esc(pfx)}-rp" data-id="${esc(c.id)}" ${rep.ids.includes(c.id) ? 'checked' : ''}> ${esc(nm(c.id))}（${esc(c.kind === 'adopt' ? '養親' : P(c.id)?.sex === 'F' ? '母' : P(c.id)?.sex === 'M' ? '父' : '親')}）を親権者とする</label>`).join('')}</div>` : r.reps.length ? '' : '<p class="hint">生存している父母（養親）が入力されていません。法定代理人を直接入力してください。</p>');
    else if (r.need) h += `<p>${esc(who)}は${esc(WARD_L[r.ward])}です。${esc(r.ward === 'kouken' ? '成年後見人が代理します（民法859条1項、家事事件手続法17条1項・民事訴訟法31条）。' : r.ward === 'nini' ? '任意後見契約で付与された代理権に基づき、任意後見人が代理します（任意後見契約に関する法律2条1号・4号）。' : `${WARD_R[r.ward]}に代理権を付与する旨の審判があるので、${WARD_R[r.ward]}が代理します（民法${r.ward === 'hosa' ? '876条の4第1項' : '876条の9第1項'}）。`)}${esc(r.reps.length && !rep.man ? `人物の編集画面で入力した${WARD_R[r.ward]}（${r.reps[0].name}）を記載します。` : '')}</p>`;
    else if (r.consent) h += `<p>${esc(who)}は${esc(WARD_L[r.ward])}です。本人が${esc(hk ? '申述' : '申し立て')}ます。${esc(hk ? (r.consent === 'hosa' ? '相続の放棄には保佐人の同意が必要なので（民法13条1項6号）、保佐人の同意書を添付します。' : r.consent === 'hojo' ? '補助人の同意を要する旨の審判（民法17条1項）で相続の承認・放棄が同意を要する行為とされているときは、補助人の同意書を添付します。' : '') : '')}${esc(r.consent === 'nini' ? '任意後見契約の代理権目録に含まれるときは、' : '代理権を付与する旨の審判があるときは、')}人物の編集画面でその旨を入力してください。</p>`;
    if (r.need) {
      const m = rep.manual;
      h += `<label class="chk"><input type="checkbox" id="${esc(pfx)}-rman" ${rep.man ? 'checked' : ''}> ${esc(r.minor ? '法定代理人を直接入力する（未成年後見人・特別代理人等、又は人物に登録していない親権者）' : '法定代理人を直接入力する（人物の編集画面の入力に代えて。特別代理人等）')}</label>`;
      if (rep.man) h += `<div class="grid2"><label>資格<select id="${esc(pfx)}-rq">${REP_Q.map(q => `<option ${q === m.qual ? 'selected' : ''}>${esc(q)}</option>`).join('')}</select></label>
        <label>人物から選ぶ（任意）<select id="${esc(pfx)}-rpid"><option value="">（人物に登録していない者は下に入力）</option>${state.persons.filter(q => !deadOn(q.id, today())).map(q => `<option value="${esc(q.id)}" ${q.id === m.pid ? 'selected' : ''}>${esc(q.name)}${q.corp ? '（法人）' : ''}</option>`).join('')}</select></label>
        ${m.pid ? '' : `<label>氏名（法人は名称）<input id="${esc(pfx)}-rn" value="${esc(m.name)}"></label><label>フリガナ<input id="${esc(pfx)}-rk" value="${esc(m.kana)}"></label><label>電話番号<input id="${esc(pfx)}-rt" value="${esc(m.tel)}" inputmode="tel"></label><label>郵便番号<input id="${esc(pfx)}-rz" value="${esc(m.zip)}" size="9" inputmode="numeric"></label><label class="span-all">住所（法人は主たる事務所の所在地）<input id="${esc(pfx)}-ra" value="${esc(m.address)}"></label>
        <label class="chk span-all"><input type="checkbox" id="${esc(pfx)}-rc" ${m.corp ? 'checked' : ''}> 法人（未成年後見人・成年後見人・保佐人・補助人・任意後見人は法人がなることもあります）</label>${m.corp ? `<label>代表者の資格<input id="${esc(pfx)}-rrt" value="${esc(m.repTitle)}" placeholder="例：理事長"></label><label>代表者の氏名<input id="${esc(pfx)}-rrn" value="${esc(m.repName)}"></label>` : ''}`}
        <small class="hint span-all">特別代理人には、親権者・後見人と本人との利益が相反する行為について家庭裁判所が選任するもの（民法826条・860条）と、未成年者・成年被後見人に法定代理人がない場合又は法定代理人が代理権を行うことができない場合に、手続の遅滞により損害が生ずるおそれがあるとき裁判長が選任するもの（家事事件手続法19条1項）があります。法定代理人が法人のときは、その代表者事項証明書を添付書類に加えます。</small></div>`;
    }
    return h + '</fieldset>';
  }
  function bindRep(pfx, rep, rerender, refresh) {
    $$(`.${pfx}-rp`).forEach(c => c.onchange = () => { rep.ids = rep.ids.filter(x => x !== c.dataset.id); if (c.checked) rep.ids.push(c.dataset.id); save(); rerender(); });
    const man = $(`#${pfx}-rman`); if (man) man.onchange = () => { rep.man = man.checked; save(); rerender(); };
    const g = x => $(`#${pfx}-${x}`);
    const up = () => {
      const m = rep.manual, pid0 = m.pid, corp0 = m.corp;
      m.qual = g('rq') ? g('rq').value : m.qual; m.pid = g('rpid') ? g('rpid').value : '';
      if (g('rn')) Object.assign(m, { name: g('rn').value.trim(), kana: g('rk').value.trim(), tel: g('rt').value.trim(), zip: normZip(g('rz').value) ? fmtZip(normZip(g('rz').value)) : g('rz').value.trim(), address: g('ra').value.trim(), corp: g('rc').checked, repTitle: g('rrt') ? g('rrt').value.trim() : m.repTitle, repName: g('rrn') ? g('rrn').value.trim() : m.repName });
      save(); if (m.pid !== pid0 || m.corp !== corp0) rerender(); else refresh();
    };
    ['rq', 'rpid', 'rn', 'rk', 'rt', 'rz', 'ra', 'rc', 'rrt', 'rrn'].forEach(x => { const e = g(x); if (e) e.onchange = up; });
  }
  // 法定代理人についての警告（renounce：相続放棄のときは利益相反も確かめる）
  // 申述人 pid が被相続人 dec の相続を放棄したとき、最終的な取得割合が増える者（法定相続分・具体的事情のどちらかで。新たに相続人となる者を含む）
  function renounceGain(pid, dec, via) {
    const gain = new Set(); if (!pid || !dec || !deathEv(dec)) return gain;
    if (viaList(via).length > 1) {
      // 三重以上の再転相続は計算エンジンに反映できないので、二重の再転相続と同じ考え方（再転相続人の一部が放棄したときは、
      // その分は同じ者の地位を承継した他の再転相続人に帰属し、全員が放棄したときは一つ前の段階の他の承継者に帰属する）でたどる
      gain.multi = true;
      const chain = viaList(via), heirsOfP = v => { const st = evClone(e => e.decedent === v); return heirsOf(st, v, E.makeFacts(st, {})); };
      let cur = pid;
      for (let i = chain.length - 1; i >= 0 && !gain.size; i--) { heirsOfP(chain[i]).filter(h => h !== cur && !deadOn(h, today())).forEach(h => gain.add(h)); cur = chain[i]; }
      if (!gain.size) { const st = evClone(e => e.decedent === dec); heirsOf(st, dec, E.makeFacts(st, {})).filter(h => h !== chain[0] && !deadOn(h, today())).forEach(h => gain.add(h)); }
      return gain;
    }
    const base = JSON.parse(JSON.stringify(state));
    base.events = base.events.filter(e => !(e.type === 'houki' && e.person === pid && e.decedent === dec && (e.via || '') === (via || '')));
    const ren = JSON.parse(JSON.stringify(base)); ren.events.push(Object.assign({ id: 'tmp-houki', type: 'houki', date: deathEv(dec).date, person: pid, decedent: dec }, via ? { via } : {}));
    const run = (st, concrete) => { try { return E.computeAll(st, st.rootId, { baseDate: st.opts.baseDate || today(), illegit2001: st.opts.illegit2001, illegit2001ByDec: st.opts.illegitByDec || {}, concrete, today: today() }); } catch (e) { return null; } };
    [false, true].forEach(c => { const a = run(base, c), b = run(ren, c); if (!a || !b || a.error || b.error) return; const m = new Map(a.final.filter(f => !f.noHeir).map(f => [f.id, f.share])); b.final.forEach(f => { if (f.noHeir || f.id === pid || f.share.isZero()) return; const prev = m.get(f.id); if (!prev || f.share.sub(prev).n > 0n) gain.add(f.id); }); });
    return gain;
  }
  function repWarn(r, who, renounce, pid, iso, via) {
    const w = [];
    if (r.need && !r.reps.length) w.push(r.minor ? `${who}は${r.age}歳の未成年者なので、法定代理人による${renounce ? '申述' : '申立て'}が必要です。法定代理人（親権者等）を選ぶか、直接入力してください。` : `${who}は${WARD_L[r.ward]}なので、${WARD_R[r.ward]}による${renounce ? '申述' : '申立て'}が必要です。${WARD_R[r.ward]}を人物の編集画面で入力するか、直接入力してください。`);
    const nOya = r.reps.filter(x => x.qual === '親権者').length, nMk = r.reps.filter(x => x.qual === '未成年後見人').length;
    // 未成年後見は、親権を行う者がないとき又は親権を行う者が管理権を有しないときに開始し（民法838条1号）、後者の未成年後見人は財産に関する権限のみを有する（868条）。
    // 親権者と未成年後見人が財産に関する権限を共同して行使することはない（父母の共同行使〔824条の2〕の問題ではない）
    if (nOya && nMk) w.push(`親権者と未成年後見人を併記しています。親権者がいるのに未成年後見が開始するのは、親権者が管理権を有しないとき（管理権喪失の審判・管理権の辞任等）で（民法838条1号）、その未成年後見人は財産に関する権限のみを有します（民法868条）。${renounce ? '相続の放棄' : '遺言書の検認の申立て'}は財産に関する行為として未成年後見人が${nMk > 1 ? '' : '単独で'}代理し、管理権を有しない親権者は法定代理人として記載しません（父母の共同行使〔民法824条の2〕の問題ではありません）。親権者の印を外してください。`);
    if (nMk > 1) w.push('未成年後見人が数人あるときは、共同してその権限を行使します（民法857条の2第1項）。財産に関する権限について単独行使・事務分掌の定め（同条3項）があるときは、その定めによります。');
    if (!nMk && r.minor && r.cands.length >= 2 && r.cands.some(c => c.married) && nOya === 1) w.push('父母の婚姻中は父母の双方が親権者で、親権は父母が共同して行います（民法818条2項・824条の2第1項）。一方のみが親権者である場合（離婚後の単独親権等）や他の一方が親権を行うことができない場合を除き、父母の双方を親権者として記載してください。');
    if (renounce && r.reps.length) {
      let res; try { res = compute('legal'); } catch (e) { res = null; }
      const heirs = res && !res.error ? res.estates[0].heirs.map(h => h.id) : [];
      const dec = E.baseId(state.rootId), gain = renounceGain(pid, dec, via);
      if (gain.multi) w.push(`三重以上の再転相続による放棄は取得割合の計算エンジンに反映できないので、二重の再転相続と同じ考え方（放棄した分は、同じ者の地位を承継した他の再転相続人に帰属し、その全員が放棄したときは一つ前の段階の他の承継者に帰属する）で、放棄によって取得が増える者（${[...gain].map(nm).join('・') || 'なし'}）を求めています。利益相反（民法826条・860条）の判断に当たっては、帰属先を確認してください。`);
      // 利益相反は行為の外形で判断する（最判昭和42年4月18日民集21巻3号671頁）。申述人の放棄で取得割合が増える（又は相続人となる）者が代理するとき
      r.reps.filter(x => x.id && gain.has(x.id) && !heirs.includes(x.id)).forEach(x => w.push(`${who}が相続を放棄すると、法定代理人の${x.name}の取得割合が増え、又は${x.name}が（次順位の）相続人となります。このような相続の放棄の代理は、行為の外形からみて${x.name}と${who}との利益が相反するので（民法826条1項・860条。利益相反に当たるかどうかは行為の外形で客観的に判断する：最判昭和42年4月18日民集21巻3号671頁）、特別代理人の選任が必要です。`));
      r.reps.filter(x => x.id && gain.has(x.id)).forEach(x => { const others = [...gain].filter(h => h !== pid && h !== x.id && ((parentCands(h, iso).some(c => c.id === x.id) && (ageOn(birthEv(h)?.date || '', iso) ?? 99) < 18) || ((P(h) || {}).ward && P(h).ward.rep === x.id))); if (others.length) w.push(`${x.name}が法定代理人として代理する他の者（${others.map(nm).join('・')}）の取得割合も、${who}の放棄によって増えます。一方のための特別代理人の選任が必要となります（民法826条2項・860条）。`); });
      const ju = ((state.adjust || {})[dec] || { items: [] }).items.filter(y => y.person === pid && (y.basis === 'hokatsu' || (P(pid) || {}).third));
      if (ju.length) w.push(`${who}は受遺者（${ju.map(y => (y.basis === 'hokatsu' ? '包括遺贈' : '遺贈') + (y.share ? ' ' + y.share : '')).join('・')}）でもあります。相続の放棄と遺贈の放棄は別の問題で（遺贈の放棄は民法986条。包括受遺者は相続人と同一の権利義務を有する：990条）、遺贈が放棄等によって効力を失ったときは受遺者が受けるべきであったものは原則として相続人に帰属します（995条）。法定代理人が相続人であり、又は${who}の放棄によって相続人となるときは、${who}を代理して遺贈を放棄すること（その分は相続人に帰属する）や、特定遺贈であれば相続人が遺贈義務者となることとの関係でも利益が相反し得るので、注意してください。`);
      r.reps.filter(x => x.id && heirs.includes(x.id)).forEach(x => w.push(`法定代理人の${x.name}も相続人で、相続の放棄が入力されていません。共同相続人である親権者・後見人が自らは放棄せずに子・被後見人を代理して放棄するのは利益相反行為に当たり、特別代理人の選任が必要です（民法826条1項・860条）。法定代理人が先に又は同時に自らも放棄するときは、利益相反行為に当たりません（最判昭和53年2月24日民集32巻1号98頁）。`));
      r.reps.filter(x => x.id && !gain.has(x.id)).forEach(x => { const others = heirs.filter(h => h !== pid && h !== x.id && (parentCands(h, iso).some(c => c.id === x.id)) && (ageOn(birthEv(h)?.date || '', iso) ?? 99) < 18); if (others.length) w.push(`${x.name}が親権を行う他の未成年の子（${others.map(nm).join('・')}）も相続人です。一部の子だけを代理して放棄するときは、利益相反行為として特別代理人の選任が必要となることがあります（民法826条2項）。`); });
    }
    if (r.minor || r.ward === 'kouken') if (renounce) w.push(`熟慮期間（3か月）は、法定代理人が${who}のために相続の開始があったことを知った時から起算します（民法917条・915条1項）。`);
    return w;
  }
  // ===== 相続放棄申述書（裁判所の「相続放棄申述書」の様式と同じ項目・配置） =====
  function hkState() {
    if (!state.houki || typeof state.houki !== 'object') state.houki = {};
    const h = state.houki;
    for (const [key, v] of Object.entries({ applicant: '', date: '', court: '', job: '', rel: '', relOther: '', know: '', knowSel: '', knowOther: '', reasons: [], reasonOther: '', signName: true, useIc: false })) if (!(key in h)) h[key] = Array.isArray(v) ? [] : v;
    if (!Array.isArray(h.reasons)) h.reasons = [];
    if (!h.rep || typeof h.rep !== 'object') h.rep = repBlank();
    if (!Array.isArray(h.rep.ids)) h.rep.ids = []; if (!h.rep.manual) h.rep.manual = repBlank().manual;
    return h;
  }
  const HK_REL = ['子', '孫', '配偶者', '直系尊属（父母・祖父母）', '兄弟姉妹', 'おいめい', 'その他'];
  // 申述人の候補（{ id, via }）：被相続人の相続人（相続放棄を入力した者を含む）と、再転相続人（被相続人の相続人 via が
  // 被相続人より後に死亡したときの via の相続人。民法916条）のうち、申述日に生存している者。
  // 熟慮期間の経過（法定単純承認）の有無は入力から分からないので候補からは除かず、注意を出すにとどめる
  function hkCands(dec, iso) {
    const out = [];
    const push = (id, via) => { if (id && P(id) && id !== dec && !out.some(c => c.id === id && c.via === via)) out.push({ id, via }); };
    const st = evClone(e => e.decedent === dec), F = E.makeFacts(st, {});
    const heirs = heirsOf(st, dec, F), dd = deathEv(dec)?.date || '';
    heirs.forEach(id => push(id, ''));
    state.events.filter(e => e.type === 'houki' && e.decedent === dec && !P(e.person)?.third).forEach(e => push(e.person, e.via || ''));
    // 再転相続（三重以上を含む）：死亡した相続人の相続人をたどる。死亡した者の相続を放棄した者はその地位を承継しないので除く
    const walk = (v, chain, depth) => {
      if (depth > 5) return;
      const st2 = evClone(e => e.decedent === v), F2 = E.makeFacts(st2, {}), vd = deathEv(v)?.date || '';
      heirsOf(st2, v, F2).forEach(x => {
        if (chain.includes(x) || x === dec || state.events.some(e => e.type === 'houki' && e.person === x && e.decedent === v && !e.via)) return;
        const c2 = chain.concat([v]);
        push(x, c2.join(','));
        if (deathEv(x) && (deathEv(x).date || '') > vd) walk(x, c2, depth + 1);
      });
    };
    heirs.filter(v => deathEv(v) && (deathEv(v).date || '') > dd).forEach(v => walk(v, [], 1));
    // 第三者への包括遺贈の受遺者（包括遺贈の放棄。民法990条・938条）
    hokatsuThirds(dec).forEach(id => { if (!out.some(c => c.id === id && c.izou)) out.push({ id, via: '', izou: true }); });
    return out.filter(c => !deadOn(c.id, iso));
  }
  const hkKey = c => c.izou ? `${c.id}|#izou` : c.via ? `${c.id}|${c.via}` : c.id;
  const hkSame = (c, h) => c.id === h.applicant && c.via === (h.via || '') && !!c.izou === !!h.izou;
  // 再転相続の経路（via は「被相続人の相続人,その相続人,…」の人物IDをカンマでつないだもの。最後が申述人の直前の者）
  const viaList = via => String(via || '').split(',').filter(Boolean);
  const viaLast = via => viaList(via).slice(-1)[0] || '';
  const viaText = via => viaList(via).map(v => `亡${nm(v)}`).join('の相続人である');
  // 被相続人との関係（1 子 2 孫 3 配偶者 4 直系尊属 5 兄弟姉妹 6 おいめい 7 その他）
  function hkRelAuto(dec, x, via, izou) {
    if (izou && x) return { n: '7', other: '包括受遺者' };
    if (via && x) return { n: '7', other: `${viaText(via)}の相続人（再転相続人）` };
    const dd = deathEv(dec)?.date; if (!dd || !x) return { n: '', other: '' };
    let F; try { F = E.makeFacts(state, {}); } catch (e) { return { n: '', other: '' }; }
    const pos = knRenPos(F, dec, x, dd);
    if (!pos) return { n: '7', other: '' };
    if (pos.order === 0) return { n: '3', other: '' };
    if (pos.order === 1) return pos.via.length === 0 ? { n: '1', other: '' } : pos.via.length === 1 ? { n: '2', other: '' } : { n: '7', other: 'ひ孫' };
    if (pos.order === 2) return { n: '4', other: '' };
    return pos.via.length === 0 ? { n: '5', other: '' } : { n: '6', other: '' };
  }
  // 添付書類：申述人の戸籍謄本と、申述人の順位に応じた戸籍（renounceDocs）。同じ被相続人について先行する相続放棄の申述事件
  // （必要書類一覧に事件番号を入力したもの）で提出済みのものは除く（裁判所ウェブサイト「相続の放棄の申述」の注記）
  function hkAttach(dec, x, r, rep, via, izou) {
    const out = { rows: [], total: '', jumin: true, used: [], extras: [], pos: null, icUsed: [] };
    let res = null; try { res = compute('legal'); } catch (e) { res = null; }
    if (!res || res.error || !x) return out;
    if (izou) {
      // 包括遺贈の放棄：被相続人の死亡の記載のある戸籍、被相続人の住民票除票、遺言書の写し、申述人の住民票の写し（法人は代表者事項証明書）
      const it = buildKoseki(res, null, null).find(y => y.key === `${dec}:b2d`);
      out.rows.push({ label: `${it ? it.title : nm(dec) + 'の戸籍'}のうち死亡の記載のあるもの`, n: 1 });
      out.total = 1;
      out.extras.push('遺言書の写し（公正証書遺言の謄本、遺言書情報証明書、検認調書の謄本等）');
      out.extras.push(P(x)?.corp ? corpDocTitle(nm(x), '申述人') : `${nm(x)}（申述人）の住民票の写し`);
      return out;
    }
    const F = res.F, date = res.estates[0].T.date;
    const items = buildKoseki(res, null, null).filter(it => it.cat === 'legal');
    const byKey = new Map(items.map(it => [it.key, it]));
    // 法定相続情報一覧図の写しで戸籍に代える（相続放棄タブで選んだとき）
    out.icUsed = [];
    const cov = hkState().useIc ? icCoverMap(res) : new Map();
    const covered = key => { const K = cov.get(key); if (K && !out.icUsed.includes(K)) out.icUsed.push(K); return !!K; };
    // 再転相続人は、亡 via の順位に応じた戸籍と、亡 via の死亡（とその相続人であること）の記載のある戸籍
    const rd = renounceDocs(F, dec, viaList(via)[0] || x, date, items) || { map: new Map(), pos: null };
    viaList(via).forEach(v => { if (byKey.has(`${v}:b2d`)) rd.map.set(`${v}:b2d`, 'full'); else if (byKey.has(`${v}:death`)) rd.map.set(`${v}:death`, 'full'); });
    out.pos = rd.pos;
    const pm = new Map();
    items.filter(it => isHoukiKey(it.key) && it.key.split(':').length === 3 && it.key.split(':')[2] === dec && it.pid !== x && caseOk((state.koseki[it.key] || {}).caseNo)).forEach(it => {
      const r2 = renounceDocs(F, dec, it.pid, date, items); if (!r2) return;
      r2.map.forEach((how, key) => { if (pm.get(key) !== 'full') pm.set(key, how); });
      const c = caseStr(state.koseki[it.key].caseNo); if (!out.used.includes(c)) out.used.push(c);
    });
    if (out.used.length) out.jumin = false;
    const ks = key => state.koseki[key] || {};
    const cnt = key => { const parts = (ks(key).parts || []).filter(y => y.status !== 'na' && y.status !== 'haiki'); return ks(key).parts && ks(key).parts.length ? parts.length : isChain(key) ? '' : 1; };
    if (!covered(`${x}:current`)) out.rows.push({ label: `${nm(x)}（申述人）の戸籍謄本`, n: 1 });
    rd.map.forEach((how, key) => {
      const it = byKey.get(key); if (!it || kosekiStatus(ks(key)) === 'na') return;
      if (covered(key)) return;
      const prev = pm.get(key);
      if (prev === 'full' || (prev === 'death' && how === 'death')) return;
      if (how === 'death') { out.rows.push({ label: `${it.title}のうち死亡の記載のあるもの`, n: 1, key }); return; }
      let n = cnt(key), label = it.title;
      if (prev === 'death') { if (n !== '') { n -= 1; if (n <= 0) return; } label += '（死亡の記載のあるものを除く）'; }
      out.rows.push({ label, n, key });
    });
    out.rows = out.rows.filter(l => !(l.key && /:death$/.test(l.key) && out.rows.some(m => m.key === l.key.replace(/:death$/, ':b2d'))));
    out.total = out.rows.some(l => l.n === '') ? '' : out.rows.reduce((a, l) => a + l.n, 0);
    // 被相続人の一覧図の写しには最後の住所が必ず記載される（不動産登記規則247条1項1号）ので、被相続人の住民票除票（又は戸籍附票）も一覧図の写しで代えられると考えられる
    if (hkState().useIc && (state.koseki[`${dec}:iccopy`] || {}).status === 'got') { out.jumin = false; out.juminIc = true; if (!out.icUsed.includes(dec)) out.icUsed.push(dec); }
    out.icUsed = icSort(out.icUsed);
    out.icUsed.forEach(K => out.extras.push(icLabel1(K)));
    if (r.ward && r.ward !== 'mikou' && (r.need || r.consent)) out.extras.push(`${nm(x)}の後見登記等の登記事項証明書`);
    if (r.consent === 'hosa') out.extras.push('保佐人の同意書');
    if (r.consent === 'hojo') out.extras.push('補助人の同意書（同意を要する旨の審判があるとき）');
    repDocs(r).forEach(t => out.extras.push(t));
    return out;
  }
  // 相続の開始を知った日の既定値
  function hkKnowDefault(death, r, by917, via) {
    if (!death) return { text: '', sel: '' };
    // 再転相続人：亡 via からの相続により被相続人の相続人としての地位を承継した事実を知った時（民法916条、最判令和元年8月9日）。既定では空欄にして入力を促す
    if (via === '#izou') return { text: '', sel: '4', other: '包括遺贈があったことを知った日' };
    if (via) return { text: '', sel: '4', other: `亡${nm(viaLast(via))}の相続人としての地位の承継を知った日（民法916条）` };
    if (!by917) return { text: wa(death), sel: '1' };
    // 法定代理人の選任日（人物の編集画面の後見等の「選任日」）
    const since = r.w && (r.w.type === 'mikou' || r.w.type === 'kouken') && r.reps.some(x => x.qual === WARD_R[r.w.type]) ? (r.w.since || '') : '';
    if (since) return since > death ? { text: wa(since), sel: '4', other: `${WARD_R[r.w.type]}選任の日（民法917条）` } : { text: wa(death), sel: '1' };
    if (r.reps.some(x => x.qual === '親権者')) return { text: wa(death), sel: '1' };
    return { text: '', sel: '' };
  }
  async function renderHouki() {
    const el = $('#hkBody'), h = hkState();
    const dec = E.baseId(state.rootId), dp = P(dec);
    if (!dp) { el.innerHTML = '<p class="muted">入力タブで被相続人を選択してください。</p>'; $('#hkPages').innerHTML = ''; return; }
    if (E.isInkyoKey(state.rootId)) { el.innerHTML = '<p class="warn">被相続人の選択が「隠居による家督相続」になっています。被相続人の選択を死亡による相続にしてください。</p>'; $('#hkPages').innerHTML = ''; return; }
    const dd = deathEv(dec);
    if (!dd) { el.innerHTML = '<p class="warn">被相続人が死亡していません（相続の放棄は相続の開始後にします）。</p>'; $('#hkPages').innerHTML = ''; return; }
    const refDate = parseDate(h.date || '') || today();
    const cands = hkCands(dec, refDate);
    const deadSel = h.applicant && deadOn(h.applicant, refDate) ? h.applicant : '';
    if (h.applicant && !cands.some(c => hkSame(c, h))) { h.applicant = ''; h.via = ''; h.izou = false; save(); }
    if (h.izou && h.applicant && !h.will) { const it = (((state.adjust || {})[dec] || {}).items || []).find(y => y.person === h.applicant && y.basis === 'hokatsu'); if (it && it.memo) { h.will = it.memo; save(); } }
    const ra = hkRelAuto(dec, h.applicant, h.via, h.izou);
    const r = h.applicant ? repInfo(h.applicant, h.rep, refDate) : { reps: [], need: false, minor: false, consent: '', cands: [] };
    // 相続の開始を知った日：既定は被相続人の死亡日（経緯は「1 被相続人死亡の当日」）。
    // 申述人が未成年者・成年被後見人のときは、熟慮期間は法定代理人が相続の開始を知った時から起算するので（民法917条）、
    // 未成年後見人・成年後見人の選任日が死亡日より後ならその日を既定とし、法定代理人がいない（分からない）ときは空欄にする
    const by917 = !!h.applicant && (r.minor || r.ward === 'kouken');
    const kDef = hkKnowDefault(dd.date, r, by917, h.izou ? '#izou' : h.via);
    if ((!h.know || h.knowAuto) && (h.know !== kDef.text || (h.knowSelAuto && h.knowSel !== kDef.sel))) { h.know = kDef.text; h.knowAuto = true; if (!h.knowSel || h.knowSelAuto) { h.knowSel = kDef.sel; h.knowSelAuto = true; if (!h.knowOther || h.knowOtherAuto) { h.knowOther = kDef.other || ''; h.knowOtherAuto = !!kDef.other; } } save(); }
    const opts = (sel, arr) => arr.map(([vv, l]) => `<option value="${esc(vv)}" ${vv === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
    let x = `<div class="grid2 kn-form">
      <label class="span-all">申述人（相続を放棄する者）<select id="hk-app"><option value="">（選択してください）</option>${cands.map(c => { const q = hkRelAuto(dec, c.id, c.via, c.izou); return `<option value="${esc(hkKey(c))}" ${hkSame(c, h) ? 'selected' : ''}>${esc(nm(c.id))}${q.n ? `（${c.via || c.izou ? esc(c.izou ? '包括受遺者。包括遺贈の放棄' : q.other) : `被相続人の${esc(q.n === '7' ? (q.other || 'その他') : HK_REL[+q.n - 1])}`}）` : ''}${state.events.some(e => e.type === 'houki' && e.decedent === dec && e.person === c.id && (e.via || '') === c.via) ? (c.izou ? '［包括遺贈の放棄を入力済み］' : '［相続放棄を入力済み］') : ''}</option>`; }).join('')}</select></label>
      ${repUI('hk', h.rep, r, h.applicant ? nm(h.applicant) : '申述人')}
      ${h.izou ? `<label class="span-all">原因となる遺言（申述の趣旨に「○○による包括遺贈を放棄する。」と記載）<input id="hk-will" value="${esc(h.will || '')}" placeholder="例：平成9年1月10日付け公正証書遺言"></label>` : ''}
      <label>申述日（空欄なら今日）<input id="hk-date" value="${esc(h.date)}" placeholder="例：令和8年12月10日"></label>
      <label>申述人の職業<input id="hk-job" value="${esc(h.job)}"></label>
      <label class="span-all">家庭裁判所（支部を含む）<span class="row"><input id="hk-court" value="${esc(h.court)}" size="24" placeholder="例：大阪家庭裁判所堺支部"><select id="hk-courtsel"></select></span></label>
      <div id="hk-courtinfo" class="span-all hint"></div>
      <label>被相続人との関係<select id="hk-rel">${opts(h.rel, [['', `自動（${ra.n ? `${ra.n} ${ra.n === '7' ? (ra.other || 'その他') : HK_REL[+ra.n - 1]}` : '申述人を選ぶと判定'}）`]].concat(HK_REL.map((l, i) => [String(i + 1), `${i + 1} ${l}`])))}</select></label>
      <label>（7 その他を選んだとき）<input id="hk-relx" value="${esc(h.relOther)}"></label>
      <label>相続の開始を知った日${by917 ? '（法定代理人が知った日：民法917条）' : ''}<input id="hk-know" value="${esc(h.know)}" placeholder="例：令和8年10月1日"></label>
      <label>知った経緯<select id="hk-knowsel">${opts(h.knowSel, [['', '（選択）'], ['1', '1 被相続人死亡の当日'], ['2', '2 死亡の通知をうけた日'], ['3', '3 先順位者の相続放棄を知った日'], ['4', '4 その他']])}</select></label>
      <label class="span-all">（4 その他を選んだとき）<input id="hk-knowx" value="${esc(h.knowOther)}" ${h.knowSel === '4' ? '' : 'disabled'}></label>
      <div class="span-all"><b>放棄の理由</b>（当てはまるものをすべて）<div class="row">${['被相続人から生前に贈与を受けている', '生活が安定している', '遺産が少ない', '遺産を分散させたくない', '債務超過のため', 'その他'].map((l, i) => `<label class="chk"><input type="checkbox" class="hk-rs" value="${esc(String(i + 1))}" ${h.reasons.includes(String(i + 1)) ? 'checked' : ''}> ${i + 1} ${esc(l)}</label>`).join('')}</div></div>
      <label class="span-all">（6 その他を選んだとき。具体的に）<textarea id="hk-rsx" rows="2">${esc(h.reasonOther)}</textarea></label>
      <label class="chk span-all"><input type="checkbox" id="hk-sign" ${h.signName ? 'checked' : ''}> 記名押印欄に氏名を記載する（押印は別途）</label>
      <label class="chk span-all"><input type="checkbox" id="hk-useic" ${h.useIc ? 'checked' : ''} ${h.useIc || icGotAny() ? '' : 'disabled'}> 法定相続情報一覧図の写しで戸籍に代える（必要書類一覧で「一覧図の写し」を取得済みにしたもの。一覧図に記載されない事項の戸籍は、引き続き添付します）</label>
      <div class="span-all kn-attinfo" id="hk-attinfo"></div>
    </div><div id="hk-warn"></div>`;
    x += `<p class="hint">相続の放棄をしようとする者は、その旨を家庭裁判所に申述しなければなりません（民法938条）。申述は、自己のために相続の開始があったことを知った時から3か月以内にします（民法915条1項）。申述先は、相続が開始した地（被相続人の最後の住所。民法883条）を管轄する家庭裁判所です（家事事件手続法201条1項）。申述書は、裁判所の「相続放棄申述書」の様式と同じ項目・配置で作っています。収入印紙は申述人1人につき800円分です。提出前に、管轄の家庭裁判所の最新の様式・必要書類・費用を確認してください。</p>`;
    el.innerHTML = x;
    if (deadSel) $('#hk-warn').insertAdjacentHTML('beforebegin', `<div class="warn">⚠ ${esc(`申述人に選ばれていた${nm(deadSel)}は、${h.date ? '申述日' : '今日'}（${wa(refDate)}）の時点で死亡しているので、申述人にできません。選択を外しました。`)}</div>`);
    const ci = await courtsFor(dp.address, dp.zip);
    const csel = $('#hk-courtsel');
    if (csel) {
      csel.innerHTML = '<option value="">（管轄の候補から選ぶ）</option>' + ci.list.map(c => `<option value="${esc(c.c)}">${esc(c.c)}${c.n ? '：' + esc(c.n.slice(0, 40)) : ''}</option>` + (c.o ? `<option value="${esc(c.o)}">${esc(c.o)}（出張所で取り扱う場合）${c.n ? '：' + esc(c.n.slice(0, 30)) : ''}</option>` : '')).join('');
      csel.hidden = !ci.list.length;
      if (!h.court && ci.list.length === 1) { h.court = ci.list[0].c; $('#hk-court').value = h.court; save(); }
      $('#hk-courtinfo').textContent = !ci.city ? '被相続人の最後の住所（又は郵便番号）から市区町村を特定できないため、管轄の候補を出せません。'
        : !ci.list.length ? `${ci.pref}${ci.city}の管轄は、管轄区域表で見つかりませんでした。`
        : `相続が開始した地（被相続人の最後の住所：${ci.pref}${ci.city}）を管轄する家庭裁判所の候補：${ci.list.map(c => c.c + (c.o ? `（${c.o}の管内）` : '') + (c.n ? `〔${c.n}〕` : '')).join('／')}。（裁判所ウェブサイト「裁判所の管轄区域」の管轄区域表〔${ci.got}取得〕をもとにしています。申述の際は裁判所に確認してください。）`;
    }
    refreshHouki();
    bindHouki();
  }
  function hkWarnHtml(h, dec, r, att, refDate) {
    const dp = P(dec) || {}, w = [];
    if (!h.applicant) w.push('申述人を選んでください。');
    else {
      const ap = P(h.applicant) || {};
      if (!ap.address) w.push('申述人の住所が入力されていません。');
      if (!birthEv(h.applicant)?.date && !ap.third) w.push('申述人の生年月日が入力されていません（未成年者かどうかの判定にも使います）。');
      if (h.izou) w.push(`${nm(h.applicant)}は遺言者（被相続人）の包括受遺者です。包括受遺者は相続人と同一の権利義務を有するので（民法990条）、包括遺贈の放棄は、相続の放棄と同じく家庭裁判所に申述してするものと解されています（938条・915条1項）。この申述書は、相続放棄申述書の様式を基に、表題を「包括遺贈放棄申述書」、「被相続人」を「遺言者」とし、申述の趣旨を「（原因となる遺言）による包括遺贈を放棄する。」としています。様式・添付書類は、申述先の家庭裁判所に確認してください。放棄すると、受遺者が受けるべきであったものは相続人に帰属します（995条本文）。${P(h.applicant)?.corp ? '法人のときは、代表者が申述します（記名押印欄に代表者を記載します）。' : ''}`);
      repWarn(r, nm(h.applicant), true, h.applicant, refDate, h.via).filter(t => h.know || !t.includes('民法917条・915条1項')).forEach(t => w.push(t));
      r.reps.forEach(y => { if (!y.address) w.push(`法定代理人（${y.name}）の住所が入力されていません。`); });
      if (h.via && !h.know) w.push(`相続の開始を知った日として、亡${nm(viaLast(h.via))}からの相続により被相続人の相続人としての地位を承継した事実を知った日を入力してください（民法916条）。`);
      else if ((r.minor || r.ward === 'kouken') && !h.know) w.push(`${nm(h.applicant)}は${r.minor ? '未成年者' : '成年被後見人'}なので、熟慮期間は法定代理人が${nm(h.applicant)}のために相続の開始があったことを知った時から起算します（民法917条）。法定代理人が知った日（未成年後見人・成年後見人が選任後に知った日等）を入力してください。`);
      if (h.via) w.push(`${nm(h.applicant)}は、${viaText(h.via)}の相続人として、被相続人の相続を放棄します（再転相続${viaList(h.via).length > 1 ? '。三重以上' : ''}）。これができるのは、${viaList(h.via).map(v => `亡${nm(v)}`).join('・')}がいずれも、その前の相続について承認又は放棄をしないで死亡したときです（熟慮期間の経過〔民法921条2号〕や相続財産の処分〔同条1号〕により単純承認したものとみなされていれば、再転相続人として放棄することはできません）。熟慮期間は、亡${nm(viaLast(h.via))}からの相続により、被相続人の相続人としての地位を自己が承継した事実を知った時から起算します（民法916条、最判令和元年8月9日民集73巻3号293頁）。`);
      if (h.via && ((state.adjust || {})[dec] || { items: [] }).items.some(y => y.person === viaList(h.via)[0] && ['kyogi', 'chotei', 'shinpan'].includes(y.basis))) w.push(`亡${nm(viaList(h.via)[0])}は、被相続人の遺産分割（具体的事情タブ）の当事者として取得者になっています。遺産分割は相続財産の処分に当たり得るので（民法921条1号）、亡${nm(viaList(h.via)[0])}が単純承認したものとみなされていないか確認してください。`);
      const kd = parseDate(h.know || '');
      if (kd) { const [y, m, d] = kd.split('-').map(Number); const lim = new Date(Date.UTC(y, m - 1 + 3, d)); const limIso = lim.toISOString().slice(0, 10); if (refDate > limIso) w.push(`相続の開始を知った日（${wa(kd)}）から3か月を経過しているおそれがあります（民法915条1項）。熟慮期間の起算点・伸長の有無を確認してください。`); if (kd < (deathEv(dec)?.date || '')) w.push('相続の開始を知った日が、被相続人の死亡日より前になっています。'); }
      if (att.rows.some(l => l.n === '')) w.push('必要書類一覧で、連続した戸籍を1通ずつ入力していないものがあるため、戸籍の合計通数を空欄にしています。');
    }
    if (!dp.address) w.push('被相続人の最後の住所が入力されていません（管轄の家庭裁判所の判定にも使います）。');
    return w.map(t => `<div class="warn">⚠ ${esc(t)}</div>`).join('');
  }
  function refreshHouki() {
    const h = hkState(), dec = E.baseId(state.rootId);
    if (!$('#hk-warn')) return;
    const refDate = parseDate(h.date || '') || today();
    const r = h.applicant ? repInfo(h.applicant, h.rep, refDate) : { reps: [], need: false, minor: false, consent: '', cands: [], ward: '' };
    const att = hkAttach(dec, h.applicant, r, h.rep, h.via, h.izou);
    $('#hk-warn').innerHTML = hkWarnHtml(h, dec, r, att, refDate);
    $('#hk-attinfo').innerHTML = `<b>添付書類</b>（必要書類一覧から作ります）<ul class="kn-attl">${att.rows.map(l => `<li>${esc(l.label)}　${esc(l.n === '' ? '（通数未入力）' : l.n + '通')}</li>`).join('') || (h.applicant ? '' : '<li>（申述人を選んでください）</li>')}${att.jumin && h.applicant ? '<li>被相続人の住民票除票又は戸籍附票</li>' : ''}${att.extras.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`
      + (att.icUsed && att.icUsed.length ? `<div>${esc(att.icUsed.map(icLabel1).join('、'))}に記載された事項（被相続人の出生から死亡まで・相続開始時の相続人）の確認のための戸籍（申述人がその一覧図の相続人のときは申述人の戸籍を含む）は、一覧図の写しに代えています。${att.juminIc ? '被相続人の一覧図の写しには最後の住所が必ず記載される（不動産登記規則247条1項1号）ので、被相続人の住民票除票又は戸籍附票も省略しています。' : ''}一覧図に記載されない事項の戸籍は、引き続き添付します。${IC_CUR_NOTE}裁判所ウェブサイトの案内では、戸籍に代えて法定相続情報一覧図の写しを使える場合があるとされているにとどまるので、一覧図の写しを戸籍${att.juminIc ? '・住民票除票' : ''}に代えて使うことについては、申述先の家庭裁判所の運用を確認してください。</div>` : h.useIc && h.applicant && !h.izou ? `<div class="warn">⚠ 「法定相続情報一覧図の写しで戸籍に代える」を選んでいますが、${icGotAny() ? '一覧図の写しで代えられる戸籍がありません' : '必要書類一覧で「一覧図の写し」を取得済みにしたものがありません'}。</div>` : '')
      + (att.used.length ? `<div>同じ被相続人について先行する相続放棄の申述事件（${esc(att.used.join('、'))}）で提出済みのはずの戸籍等（被相続人の住民票除票等を含む）を除き、「その余の添付書類は、${esc(att.used.join('、'))}で提出済み」と記載します（必要書類一覧の相続放棄申述受理証明書の行に入力した事件番号）。</div>` : '')
      + `<p class="hint">裁判所ウェブサイト「相続の放棄の申述」の標準的な添付書類（共通：被相続人の住民票除票又は戸籍附票、申述人の戸籍謄本。申述人の順位に応じて、配偶者・子等は被相続人の死亡の記載のある戸籍〔代襲者は被代襲者の死亡の記載のある戸籍も〕、直系尊属・兄弟姉妹等は被相続人の出生から死亡までの戸籍、死亡している子の戸籍等）によります。同じ書類は1通で足り、同じ被相続人について先行する事件で提出済みのものは不要です。</p>`;
    $('#hkPages').innerHTML = buildHouki(h, dec, r, att);
    paginate($('#hkPages'), h.izou ? '包括遺贈放棄' : '相続放棄');
  }
  function bindHouki() {
    const h = hkState();
    const up = () => {
      const before = { applicant: h.applicant, izou: !!h.izou, via: h.via || '', date: h.date, knowSel: h.knowSel, know: h.know, knowOther: h.knowOther };
      const [apId, apVia] = $('#hk-app').value.split('|');
      if ($('#hk-will')) h.will = $('#hk-will').value.trim();
      Object.assign(h, { applicant: apId || '', via: apVia && apVia !== '#izou' ? apVia : '', izou: apVia === '#izou', date: $('#hk-date').value.trim(), job: $('#hk-job').value.trim(), court: $('#hk-court').value.trim(), rel: $('#hk-rel').value, relOther: $('#hk-relx').value.trim(), know: $('#hk-know').value.trim(), knowSel: $('#hk-knowsel').value, knowOther: $('#hk-knowx').value.trim(), reasons: $$('.hk-rs').filter(c => c.checked).map(c => c.value), reasonOther: $('#hk-rsx').value, signName: $('#hk-sign').checked });
      if (h.applicant !== before.applicant || h.via !== before.via || !!h.izou !== before.izou) { h.will = ''; h.rep = repBlank(); h.knowAuto = true; h.knowSelAuto = true; h.knowOtherAuto = true; h.know = ''; }
      if ($('#hk-useic')) h.useIc = $('#hk-useic').checked;
      if (h.know !== before.know) h.knowAuto = false;
      if (h.knowSel !== before.knowSel) h.knowSelAuto = false;
      if (h.knowOther !== before.knowOther) h.knowOtherAuto = false;
      save();
      if (h.applicant !== before.applicant || h.via !== before.via || !!h.izou !== before.izou || h.date !== before.date || h.knowSel !== before.knowSel) renderHouki(); else refreshHouki();
    };
    ['#hk-will', '#hk-app', '#hk-date', '#hk-job', '#hk-court', '#hk-rel', '#hk-relx', '#hk-know', '#hk-knowsel', '#hk-knowx', '#hk-rsx', '#hk-sign', '#hk-useic'].forEach(q => { if ($(q)) $(q).onchange = up; });
    $$('.hk-rs').forEach(c => c.onchange = up);
    if ($('#hk-courtsel')) $('#hk-courtsel').onchange = () => { if ($('#hk-courtsel').value) { h.court = $('#hk-courtsel').value; $('#hk-court').value = h.court; save(); refreshHouki(); } };
    bindRep('hk', h.rep, renderHouki, refreshHouki);
  }
  function buildHouki(h, dec, r, att) {
    const { o, v, eraBlock, honsekiCell, addrCell, nameCell, zen } = formKit();
    // 包括遺贈の放棄では、被相続人を「遺言者」とし、表題を「包括遺贈放棄申述書」とする
    const DL = h.izou ? '遺言者' : '被相続人';
    const dp = P(dec) || {}, dd = deathEv(dec), ap = h.applicant ? (P(h.applicant) || {}) : {};
    const refDate = parseDate(h.date || '') || today();
    const ra = hkRelAuto(dec, h.applicant, h.via, h.izou);
    const relN = h.rel || ra.n, relO = h.rel ? h.relOther : (h.relOther || ra.other);
    const age = h.applicant ? ageOn(birthEv(h.applicant)?.date || '', refDate) : null;
    const foot = i => `<div class="kn-foot">相続放棄（${zen(i)}／${zen(2)}）</div>`;
    const sign = h.signName && h.applicant ? repSign(ap.name, r, ap) : '';
    // 法定代理人欄：1 親権者 2 後見人 3 その他（具体的に）
    const r1 = r.reps[0] || {}, r2 = r.reps[1] || {};
    // 様式の法定代理人欄：1 親権者、2 後見人（成年後見人）、3 その他（未成年後見人・保佐人・補助人・任意後見人・特別代理人は3を選んで具体的に記載）
    const qn = !r.reps.length ? '' : r1.qual === '親権者' ? '1' : r1.qual === '成年後見人' ? '2' : '3';
    const q3 = qn === '3' ? qShort(r1.qual) + (r1.qual === '保佐人' || r1.qual === '補助人' ? '（代理権付与）' : '') : '';
    const chk = on => `<span class="hk-cb">${on ? '☑' : '□'}</span>`;
    const rows = h.applicant ? [`${chk(att.rows.length > 0)}戸籍（除籍・改製原戸籍）謄本（全部事項証明書）　合計${v(att.total === '' || !att.rows.length ? '' : String(att.total))}通`, `${chk(att.jumin)}${DL}の住民票除票又は戸籍附票`]
      .concat(att.extras.map(t => `${chk(true)}${esc(t)}`)).concat(att.used.length ? [`${chk(true)}その余の添付書類は、${v(att.used.join('、'))}で提出済み`] : []).concat(att.extras.length || att.used.length ? [] : [chk(false)])
      : [`${chk(false)}戸籍（除籍・改製原戸籍）謄本（全部事項証明書）　合計　　通`, `${chk(false)}被相続人の住民票除票又は戸籍附票`, chk(false)];
    const oo = (n, arr) => `<span class="kn-n${arr.includes(String(n)) ? ' kn-o' : ''}">${n}</span>`;
    const kd = parseDate(h.know || ''), ke = kd ? eraOf(kd) : null;
    const page1 = `<div class="kn-page hk-page">
      <div class="kn-top"><div class="kn-uke"><div class="kn-uke-l">受付印</div><div class="kn-uke-b"><div>収入印紙　　　　円</div><div>予納郵便切手　　　　円</div></div></div>
        <div class="kn-topr"><div class="kn-title">${h.izou ? '包 括 遺 贈 放 棄 申 述 書' : '相 続 放 棄 申 述 書'}</div><div class="kn-inshi"><div>（この欄に収入印紙８００円分を貼ってください。）</div><div class="kn-r">（貼った印紙に押印しないでください。）</div></div></div></div>
      <table class="kn-t kn-jun"><tr><td class="w1">準口頭</td><td class="w2"></td><td>関連事件番号　平成・令和　　　年（家　　）第　　　　　　　号</td></tr></table>
      <table class="kn-t kn-thick kn-sig"><tr><td class="kn-court"><div class="kn-ct">${h.court ? v(h.court) : '<span class="kn-sp"></span>家 庭 裁 判 所'}</div><div class="kn-r">御 中</div><div>${esc(h.date || wa(today()))}</div></td><td class="kn-sigl">申　述　人<br><span class="kn-brk">未成年者などの場<br>合は法定代理人</span><br>の 記 名 押 印</td><td class="kn-sign${sign.length > 22 ? ' kn-sign-sm' : ''}">${v(sign)}<span class="kn-in">印</span></td></tr></table>
      <table class="kn-t kn-att hk-att"><tr><td class="w1">添付書類</td><td><div class="hk-attn">（同じ書類は１通で足ります。審理のために必要な場合は追加書類の提出をお願いすることがあります。）</div>${rows.join('<br>')}</td></tr></table>
      <table class="kn-t kn-thick kn-main hk-main kn-blk">
        <tr><th rowspan="4" class="kn-vert">申<br>述<br>人</th><th>本　　籍<br><small>（国　籍）</small></th><td colspan="3">${honsekiCell(ap.honseki)}</td></tr>
        <tr><th>住　　所</th><td colspan="3">${addrCell(ap, true)}</td></tr>
        <tr><th>フリガナ<br>氏　　名</th><td>${nameCell(ap)}</td><td class="kn-bd">${eraBlock(h.applicant ? birthEv(h.applicant)?.date : '', ['昭和', '平成', '令和'], '生')}<div class="hk-age">（${v(age === null ? '' : String(age))}歳）</div></td><td class="hk-job"><div>職業</div>${v(h.job)}</td></tr>
        <tr><th>${DL}<br>との関係</th><td colspan="3"><div class="hk-rel"><span class="kn-k">※</span> <span>${DL}の・・・</span>　${o(1, relN)} 子　${o(2, relN)} 孫　${o(3, relN)} 配偶者　${o(4, relN)} 直系尊属（父母・祖父母）<br><span class="hk-ind"></span>${o(5, relN)} 兄弟姉妹　${o(6, relN)} おいめい　${o(7, relN)} その他（${relN === '7' && relO ? v(relO) : '　　　　　　　　'}）</div></td></tr></table>
      <table class="kn-t kn-thick kn-main hk-main kn-blk">
        <tr><th rowspan="2" class="kn-vert">法<br>定<br>代<br>理<br>人<br>等</th><th rowspan="2" class="hk-rq"><span class="kn-k">※</span><br>${o(1, qn)} 親権者<br>${o(2, qn)} 後見人<br>${o(3, qn)} ${v(q3)}</th><td colspan="3"><div class="hk-lbl">住　所</div>${addrCell(r1, true)}${r2.name && r2.address && r2.address !== r1.address ? `<div class="hk-addr2">（${esc(r2.name)}）〒${v(r2.zip || '')}　${v(r2.address)}${r2.tel ? `　電話 ${v(r2.tel)}` : ''}</div>` : ''}</td></tr>
        <tr><td colspan="3"><div class="hk-two"><div><div class="hk-lbl">フリガナ<br>氏　名</div>${nameCell(r1)}</div><div><div class="hk-lbl">フリガナ<br>氏　名</div>${nameCell(r2)}</div></div></td></tr></table>
      <table class="kn-t kn-thick kn-main hk-main kn-blk">
        <tr><th rowspan="3" class="kn-vert">${h.izou ? '遺<br>言<br>者' : '被<br>相<br>続<br>人'}</th><th>本　　籍<br><small>（国　籍）</small></th><td colspan="3">${honsekiCell(dp.honseki)}</td></tr>
        <tr><th>最後の<br>住　所</th><td colspan="3">${addrCell(dp, false)}</td></tr>
        <tr><th>フリガナ<br>氏　　名</th><td colspan="2">${nameCell(dp)}</td><td class="kn-bd">${eraBlock(dd?.date, ['平成', '令和'], '死亡')}</td></tr>
      </table>
      <div class="kn-note">（注）太枠の中だけ記入してください。　※の部分は、当てはまる番号を〇で囲み、${DL}との関係欄の７、法定代理人欄の３を選んだ場合には、具体的に記載してください。</div>
      ${foot(1)}</div>`;
    const reasons = [`${DL}から生前に贈与を受けている。`, '生活が安定している。', '遺産が少ない。', '遺産を分散させたくない。', '債務超過のため。', 'その他'];
    const page2 = `<div class="kn-page hk-page">
      <table class="kn-t kn-thick"><tr><th class="kn-h">申　　述　　の　　趣　　旨</th></tr><tr><td class="kn-pad hk-shushi${h.izou ? ' hk-shushi-izou' : ''}">${h.izou ? esc(`${h.will || '（遺言）'}による包括遺贈を放棄する。`) : '相 続 の 放 棄 を す る 。'}</td></tr></table>
      <table class="kn-t kn-thick hk-riyu"><tr><th class="kn-h">申　　述　　の　　理　　由</th></tr>
        <tr><td><span class="kn-k">※</span><div class="hk-know">相続の開始を知った日・・・・${ke && ke.era !== '令和' ? v(ke.era) : '令和'}　${v(ke ? ke.y : '')}年${v(ke ? ke.m : '')}月${v(ke ? ke.d : '')}日</div>
          <div class="hk-kgrid"><span>${o(1, h.knowSel)}　${DL}死亡の当日</span><span>${o(3, h.knowSel)}　先順位者の相続放棄を知った日</span><span>${o(2, h.knowSel)}　死亡の通知をうけた日</span><span>${o(4, h.knowSel)}　その他（${h.knowSel === '4' && h.knowOther ? v(h.knowOther) : '　　　　　　　　'}）</span></div></td></tr>
        <tr><th class="kn-h">放　　棄　　の　　理　　由</th></tr>
        <tr><td><span class="kn-k">※</span><div class="hk-rlist">${reasons.map((t, i) => `<div>${oo(i + 1, h.reasons)}　${esc(t)}</div>`).join('')}<div class="hk-other">${esc(h.reasons.includes('6') ? h.reasonOther : '').replace(/\n/g, '<br>')}</div></div></td></tr></table>
      <div class="kn-note">（注）太枠の中だけ記入してください。　※の部分は、当てはまる番号を〇で囲み、申述の理由欄の４、放棄の理由欄の６を選んだ場合には、（　　）内に具体的に記入してください。</div>
      ${foot(2)}</div>`;
    return page1 + page2;
  }
  // 1ページに収まらないときは、枠（申立人・法定代理人等・被相続人等の表）単位で次のページに送り、フッターのページ数を振り直す
  function paginate(box, label) {
    if (!box) return;
    // 印刷範囲は A4 縦（297mm）から上下の余白（12mm・10mm）を除いた275mm。フッター（下から約8mm）にかからないよう約266mmまで
    const MM = 96 / 25.4, LIM = 266 * MM;
    const zen = n => String(n).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
    const hOf = c => c.getBoundingClientRect().height + parseFloat(getComputedStyle(c).marginTop || 0);
    const mbOf = c => parseFloat(getComputedStyle(c).marginBottom || 0);
    [...box.children].filter(e => e.classList.contains('kn-page')).forEach(pg => {
      let cur = pg, guard = 0;
      while (guard++ < 10) {
        const kids = [...cur.children].filter(c => !c.classList.contains('kn-foot'));
        if (!kids.length || kids.every(c => !c.getBoundingClientRect().height)) break; // 表示されていないときは測れない
        let acc = 0, cut = -1;
        for (let i = 0; i < kids.length; i++) { if (acc + hOf(kids[i]) > LIM && i > 0) { cut = i; break; } acc += hOf(kids[i]) + mbOf(kids[i]); }
        if (cut < 0) break;
        // 注記は直前の枠と一緒に送る
        while (cut > 1 && kids[cut].classList.contains('kn-note') && kids[cut - 1].classList.contains('kn-blk')) cut--;
        const np = document.createElement('div'); np.className = cur.className; np.classList.add('kn-cont');
        kids.slice(cut).forEach(c => np.appendChild(c));
        cur.after(np); cur = np;
      }
    });
    const all = [...box.children].filter(e => e.classList.contains('kn-page'));
    all.forEach((pg, i) => { pg.querySelectorAll(':scope > .kn-foot').forEach(f => f.remove()); pg.insertAdjacentHTML('beforeend', `<div class="kn-foot">${esc(label)}（${zen(i + 1)}／${zen(all.length)}）</div>`); });
  }
  // 裁判所の様式を埋める部品（遺言書検認申立書・相続放棄申述書で共通）
  function formKit() {
    const o = (n, sel) => `<span class="kn-n${String(n) === String(sel) ? ' kn-o' : ''}">${esc(String(n))}</span>`;
    const v = t => `<span class="kn-v">${esc(t || '')}</span>`;
    const eraBlock = (iso, eras, suffix) => {
      const e = iso ? eraOf(iso) : null;
      const st = eras.map(x => `<span class="${esc(e && e.era === x ? 'kn-o' : '')}">${x}</span>`).join('');
      const extra = e && !eras.includes(e.era) ? `<span class="kn-v">${esc(e.era)}</span>` : '';
      return `<span class="kn-era">${st}</span>${extra}<span class="kn-ymd">${v(e ? e.y : '')}年${v(e ? e.m : '')}月${v(e ? e.d : '')}日${suffix}</span>`;
    };
    const prefSplit = hs => { const m = /^(東京都|北海道|京都府|大阪府|.{2,3}県)(.*)$/.exec(hs || ''); if (!m) return { name: '', suf: '', rest: hs || '' }; const p = m[1]; return { name: p.slice(0, -1), suf: p.slice(-1), rest: m[2] }; };
    const honsekiCell = hs => { const s = prefSplit(hs); return `<div class="kn-hon">${v(s.name)}<span class="kn-tdfk"><span><b class="${esc(s.suf === '都' ? 'kn-o' : '')}">都</b>　<b class="${esc(s.suf === '道' ? 'kn-o' : '')}">道</b></span><span><b class="${esc(s.suf === '府' ? 'kn-o' : '')}">府</b>　<b class="${esc(s.suf === '県' ? 'kn-o' : '')}">県</b></span></span>${v(s.rest)}</div>`; };
    const addrCell = (p, withTel) => `<div class="kn-zip">〒 ${v(p.zip || '')}${withTel ? `<span class="kn-tel">電話　${v(p.tel || '')}</span>` : ''}</div><div class="kn-addr">${v(p.address || '')}</div><div class="kn-kata">（　　　　　方）</div>`;
    const nameCell = p => `<div class="kn-furi">${v(p.kana || '')}</div><div class="kn-name">${v(p.name || '')}${p.corp && corpRep(p) ? `<span class="kn-corp">${esc(corpRep(p))}</span>` : ''}</div>`;
    const zen = n => String(n).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
    return { o, v, eraBlock, prefSplit, honsekiCell, addrCell, nameCell, zen };
  }
  function buildKennin(k, list, dec) {
    const dp = P(dec) || {}, ap = knApp(k), dd = deathEv(dec);
    const { o, v, eraBlock, honsekiCell, addrCell, nameCell, zen } = formKit();
    const dateTxt = k.date || wa(today()); // 空欄なら今日
    const ct = k.court ? k.court : '';
    // ページ数：申立書2枚＋相続人等目録（6人ごとに1枚）。フッターは「遺言書検認（k／全体）」
    const nList = Math.max(1, Math.ceil(list.length / 6)), total = 2 + nList;
    const foot = i => `<div class="kn-foot">遺言書検認（${zen(i)}／${zen(total)}）</div>`;
    // 添付書類（必要書類一覧から。先行する相続放棄の申述事件で提出済みのはずのものを除く）。関連事件番号欄は空欄のまま
    const att = knAttach(compute('legal'), dec);
    const nOf = l => l.main === 1 && k.att1 ? k.att1 : l.main === 2 && k.att2 ? k.att2 : (l.n === '' ? '' : String(l.n));
    let attLines = att.lines.slice();
    if (!att.used.length && !att.icUsed.length) {
      // 先行事件がなく、一覧図の写しで代えないときは、様式の2行（遺言者の戸籍・相続人全員の戸籍）を必ず出し、ほかに必要な戸籍を続ける
      if (!attLines.some(l => l.main === 1)) attLines.unshift({ label: '遺言者の戸（除）籍謄本（全部事項証明書）（出生から死亡までのもの）', n: '', main: 1 });
      if (!attLines.some(l => l.main === 2)) attLines.splice(1, 0, { label: '相続人全員の戸籍謄本（全部事項証明書）', n: '', main: 2 });
    }
    knExtra(k, list).forEach(l => attLines.push(l));
    const attHtml = attLines.map(l => `${esc(l.label)}　${v(nOf(l))}通`).join('<br>')
      + (att.used.length ? `${attLines.length ? '<br>その余の添付書類は、' : '添付書類は、'}${v(att.used.join('、'))}で提出済み` : '');
    const page1 = `<div class="kn-page">
      <div class="kn-top"><div class="kn-uke"><div class="kn-uke-l">受付印</div><div class="kn-uke-b"><div>収入印紙　　　　円</div><div>予納郵便切手　　　　円</div></div></div>
        <div class="kn-topr"><div class="kn-title">遺 言 書 検 認 申 立 書</div><div class="kn-inshi"><div>（この欄に収入印紙を貼ってください。遺言書１通につき８００円分）</div><div class="kn-r">（貼った印紙に押印しないでください。）</div></div></div></div>
      <table class="kn-t kn-jun"><tr><td class="w1">準口頭</td><td class="w2"></td><td>関連事件番号　平成・令和　　　年（家　　）第　　　　　　　号</td></tr></table>
      <table class="kn-t kn-thick kn-sig"><tr><td class="kn-court"><div class="kn-ct">${ct ? v(ct) : '<span class="kn-sp"></span>家 庭 裁 判 所'}</div><div class="kn-r">御 中</div><div>${esc(dateTxt)}</div></td><td class="kn-sigl">申　立　人<br><span class="kn-brk">又は法定代理人<br>など</span><br>の 記 名 押 印</td>${(() => { const sg = k.signName ? repSign(ap.name || '', knRep(k), k.applicant !== KN_MANUAL ? P(k.applicant) : null) : ''; return `<td class="kn-sign${sg.length > 22 ? ' kn-sign-sm' : ''}">${v(sg)}<span class="kn-in">印</span></td>`; })()}</tr></table>
      <table class="kn-t kn-att"><tr><td class="w1">添付書類</td><td class="${esc(attLines.length > 3 ? 'kn-att-sm' : '')}">${attHtml}</td></tr></table>
      <table class="kn-t kn-thick kn-main kn-blk">
        <tr><th rowspan="4" class="kn-vert">申<br>立<br>人</th><th>本　　籍</th><td colspan="2">${honsekiCell(ap.honseki)}</td></tr>
        <tr><th>住　　所</th><td colspan="2">${addrCell(ap, true)}</td></tr>
        <tr><th>フリガナ<br>氏　　名</th><td>${nameCell(ap)}</td><td class="kn-bd">${eraBlock(knAppBirth(k), ['昭和', '平成', '令和'], '生')}</td></tr>
        <tr><th>申立資格</th><td colspan="2"><span class="kn-k">※</span>　${o(1, k.qual)}　遺言書の保管者　　${o(2, k.qual)}　遺言書の発見者</td></tr></table>
      <table class="kn-t kn-thick kn-main kn-blk">
        <tr><th rowspan="3" class="kn-vert">遺<br>言<br>者</th><th>本　　籍</th><td colspan="2">${honsekiCell(dp.honseki)}</td></tr>
        <tr><th>最後の<br>住　所</th><td colspan="2">${addrCell(dp, false)}</td></tr>
        <tr><th>フリガナ<br>氏　　名</th><td>${nameCell(dp)}</td><td class="kn-bd">${eraBlock(dd?.date, ['平成', '令和'], '死亡')}</td></tr>
      </table>
      <div class="kn-note">（注）太枠の中だけ記入してください。　※の部分は、当てはまる番号を〇で囲んでください。</div>
      ${foot(1)}</div>`;
    // 検認済証明申請書：申立人欄は記入する（法定代理人によるときは記名押印欄と同じ書き方）。日付は空欄。
    // 受領欄は、受領方法で「交付（窓口で受領）」を選んだときだけ申立人を記入する（郵送か交付か分からないときは空欄）
    const certName = ap.name ? repSign(ap.name, knRep(k), k.applicant !== KN_MANUAL ? P(k.applicant) : null) : '';
    const kd = k.keepDate ? (eraOf(parseDate(k.keepDate) || '') || null) : null;
    const kdTxt = kd && kd.era !== '平成' && kd.era !== '令和' ? null : kd;
    const ymd = (sel) => kdTxt && String(k.keep) === String(sel) ? `<span class="kn-o">${kdTxt.era}</span> ${v(kdTxt.y)}年${v(kdTxt.m)}月${v(kdTxt.d)}日` : '平成・令和　　年　　月　　日';
    const page2 = `<div class="kn-page">
      <table class="kn-t kn-thick"><tr><th class="kn-h">申　　立　　て　　の　　趣　　旨</th></tr><tr><td class="kn-pad">遺言者の自筆証書による遺言書<span class="kn-ul">${esc(k.count || '　')}</span>通の検認を求める。</td></tr></table>
      <table class="kn-t kn-thick kn-riyu"><tr><th colspan="2" class="kn-h">申　　立　　て　　の　　理　　由</th></tr>
        <tr><th>封印等の<br>状　　況</th><td><span class="kn-k">※</span> ${o(1, k.seal)} 封印されている。　${o(2, k.seal)} 封印されていたが相続人（${v(k.seal === '2' ? k.sealBy : '')}）が開封した。<br>${o(3, k.seal)} 開封されている。　${o(4, k.seal)} その他（${v(k.seal === '4' ? k.sealOther : '')}）</td></tr>
        <tr><th>遺言書の<br>保管・発<br>見の状況<br>・場所等</th><td><span class="kn-k">※</span> ${o(1, k.keep)}　申立人が遺言者から${ymd(1)}に預かり、下記の場所で保管してきた。<br>${o(2, k.keep)}　申立人が${ymd(2)}下記の場所で発見した。<br>${o(3, k.keep)}　遺言者が貸金庫に保管していたが、遺言者の死後、申立人が${ymd(3)}から下記の場所で保管している。<br>${o(4, k.keep)}　その他（${v(k.keep === '4' ? k.keepOther : '')}）<br><br>（場所）${v(k.place)}</td></tr>
        <tr><th>特記事項<br>そ の 他</th><td class="kn-notes">${esc(k.notes || '').replace(/\n/g, '<br>')}</td></tr>
        <tr><th>相続人等<br>の表示</th><td>別紙相続人等目録記載のとおり</td></tr></table>
      <div class="kn-note">（注）太枠の中だけ記入してください。※の部分は、当てはまる番号を◯で囲み、４を選んだ場合には、（　　）内に具体的に記入してください。</div>
      <div class="kn-box kn-cert"><div class="kn-title2">検 認 済 証 明 申 請 書</div><div class="kn-inshi2"><div>（この欄に遺言書１通につき収入印紙150円を貼ってください。）</div><div class="kn-r">（貼った印紙に押印しないでください。）</div></div>
        <div>　　本件遺言書が検認済みであることを証明してください。</div><div class="kn-ind">令和　　年　　月　　日</div><div class="kn-ind2">申　立　人　${certName ? v(certName) : ''}</div></div>
      <table class="kn-t kn-rcv"><tr><td>上記検認済証明書　　通を受領しました。<div class="kn-rc-d">令和　　年　　月　　日</div><div class="kn-rc-n">申立人　${k.certRecv === 'kofu' && certName ? v(certName) : ''}</div></td><td>上記検認済証明書　　通を郵送した。<div class="kn-rc-d">令和　　年　　月　　日</div><div class="kn-rc-n kn-rc-sk"><span>裁判所書記官</span><span>印</span></div></td></tr></table>
      ${foot(2)}</div>`;
    const entry = x => {
      const p = x ? (P(x.id) || {}) : {};
      return `<tr><td rowspan="2" class="kn-kind"><span class="kn-k">※</span><div class="kn-kindv">${x ? esc(x.label) : ''}</div></td><th>住　所</th><td colspan="3">${addrCell(p, true)}</td></tr>
        <tr><th><small>フリガナ</small><br>氏　名</th><td>${nameCell(p)}</td><td class="kn-bd">${eraBlock(x ? birthEv(x.id)?.date : '', ['昭和', '平成', '令和'], '生')}</td><td class="kn-zk"><span>続柄</span>${v(x ? x.zoku : '')}</td></tr>`;
    };
    const pages3 = [];
    const per = 6, n = nList;
    for (let i = 0; i < n; i++) {
      const sl = list.slice(i * per, i * per + per); while (sl.length < per) sl.push(null);
      pages3.push(`<div class="kn-page"><div class="kn-title3">相 続 人 等 目 録${n > 1 ? `<small>（${i + 1}／${n}）</small>` : ''}</div>
        <table class="kn-t kn-thick kn-list">${sl.map(entry).join('')}</table>
        <div class="kn-note">（注）太枠の中だけ記入してください。　※の部分は、相続人、受遺者の別を記入してください。<br>　　　申立人が相続人の場合には、「申立人兼相続人」と記入してください。</div>
        ${foot(3 + i)}</div>`);
    }
    return page1 + page2 + pages3.join('');
  }

  function renderPane() {
    if (tab === 'input') renderInput();
    else if (tab === 'result') renderResult();
    else if (tab === 'adjust') renderAdjust();
    else if (tab === 'diagram') renderDiagram();
    else if (tab === 'ichiran') renderIchiran();
    else if (tab === 'koseki') renderKoseki();
    else if (tab === 'rules') renderRules();
    else if (tab === 'kennin') renderKennin();
    else if (tab === 'houki') renderHouki();
  }

  // ===== イベント =====
  document.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (b.dataset.tab) { setTab(b.dataset.tab); return; }
    if (act === 'edit') openPerson(id);
    else if (act === 'child') openPerson(null, 'child', id);
    else if (act === 'spouse') openPerson(null, 'spouse', id);
    else if (act === 'parent') openPerson(null, 'parent', id);
    else if (act === 'ev') openEvent(null, id);
    else if (act === 'editEv') openEvent(id);
    else if (act === 'addShikkaku') openEvent(null, '', 'shikkaku', id);
    else if (act === 'addHouki') openEvent(null, '', 'houki', id);
  });
  // 一括切替：すべて法定相続で計算／すべて具体的事情を考慮（入力がある相続のみ）
  $$('#resMode button').forEach(b => b.onclick = () => { migrateDiagram(state.diagram); state.diagram.calc = b.dataset.mode === 'concrete' ? { '*': 'concrete' } : {}; save(); renderResult(); });
  $('#addPerson').onclick = () => openPerson(null);
  $('#addEvent').onclick = () => openEvent(null);
  $('#pdlg-ok').onclick = e => { e.preventDefault(); if (savePerson()) { $('#pdlg').close(); renderPane(); } };
  $('#pdlg-cancel').onclick = e => { e.preventDefault(); $('#pdlg').close(); };
  $('#pdlg-del').onclick = async e => { e.preventDefault(); $('#pdlg').close(); await deletePerson(pdlg.id); renderPane(); };
  $('#edlg-ok').onclick = e => { e.preventDefault(); if (saveEvent()) { $('#edlg').close(); renderPane(); } };
  $('#edlg-cancel').onclick = e => { e.preventDefault(); $('#edlg').close(); };
  $('#edlg-del').onclick = async e => { e.preventDefault(); $('#edlg').close(); if (await ask('この事象を削除しますか？')) { state.events = state.events.filter(x => x.id !== edlg.id); save(); } renderPane(); };
  $('#rootSel').onchange = () => { state.rootId = $('#rootSel').value || null; save(); renderPane(); };
  $('#baseDate').onchange = () => { const r = parseDate($('#baseDate').value); state.opts.baseDate = r || ''; save(); renderPane(); };
  ['#dg-show', '#dg-addr', '#dg-honseki', '#dg-frame', '#dg-paper', '#dg-pmode'].forEach(s => $(s).onchange = () => {
    state.diagram = { showShare: $('#dg-show').checked, calc: state.diagram.calc || {}, addr: $('#dg-addr').checked, honseki: $('#dg-honseki').checked, frame: $('#dg-frame').checked, paper: $('#dg-paper').value, printMode: $('#dg-pmode').value }; save(); renderDiagram();
  });
  $('#dg-author').onchange = () => { state.doc.author = $('#dg-author').value; save(); renderDiagram(); };
  $('#dg-created').onchange = () => { state.doc.created = $('#dg-created').value; save(); renderDiagram(); };
  // 印刷：印刷する書類を body の data-print で選ぶ。印刷の画面を閉じるまで（afterprint）そのままにする
  // （window.print() が印刷の画面を待たずに戻る環境（埋め込み表示など）では、時間で戻すと書類が切り替わってしまうため）
  // 用紙の大きさ・向きは、印刷する書類に応じて既定の @page で指定する。書類ごとの名前付きページ（page プロパティ）を使うと、
  // Chrome の印刷で、最後のページの後に既定の用紙（A4横）の空白のページが付くことがあるため、名前付きページは使わない
  function setPageSize() {
    const k = document.body.dataset.print || '', t = document.body.dataset.tab || '';
    const d = ($('#diagramPrint') || {}).className || '';
    const size = k || t === 'ichiran' ? 'A4 portrait' : t === 'diagram' ? ({ 'pg-a4l': 'A4 landscape', 'pg-a4p': 'A4 portrait', 'pg-a3l': 'A3 landscape', 'pg-a3p': 'A3 portrait' })[d] || 'A4 landscape' : 'A4 landscape';
    // CSP（style-src 'self'）でインラインの style 要素は使えないので、CSSOM のスタイルシートで指定する
    const css = `@media print{@page{size:${size};margin:0}}`;
    if (setPageSize.css === css) return;
    try {
      if (!setPageSize.sheet) { setPageSize.sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, setPageSize.sheet]; }
      setPageSize.sheet.replaceSync(css); setPageSize.css = css;
    } catch (e) { /* 古いブラウザでは既定（A4横）のまま */ }
  }
  window.addEventListener('beforeprint', () => setPageSize());
  function printAs(kind) {
    if (kind) document.body.dataset.print = kind; else delete document.body.dataset.print;
    setPageSize();
    const clear = () => { delete document.body.dataset.print; setPageSize(); };
    window.addEventListener('afterprint', clear, { once: true });
    try { window.print(); } catch (e) { notify('印刷できません'); window.removeEventListener('afterprint', clear); clear(); }
  }
  // 再交付の申出では一覧図を提出しない（不動産登記規則247条7項は同条3項1号を準用しない）ので、一覧図タブで再交付の申出書を作っているときは、ブラウザの印刷でも申出書を印刷する
  const reissueOn = () => { const m = state.ichiran && state.ichiran.mo; return !!(m && m.on && m.re); };
  window.addEventListener('beforeprint', () => {
    if (document.body.dataset.print || document.body.dataset.tab !== 'ichiran' || !reissueOn()) return;
    document.body.dataset.print = 'moushide'; setPageSize(); window.addEventListener('afterprint', () => { delete document.body.dataset.print; setPageSize(); }, { once: true });
  });
  function doPrint() { printAs(document.body.dataset.tab === 'ichiran' && reissueOn() ? 'moushide' : ''); }
  $('#dg-print').onclick = doPrint;
  $('#dg-svg').onclick = () => { const svg = $('#diagramBox svg'); if (svg) download(`相続関係説明図_${nm(state.rootId)}.svg`, svg.outerHTML, 'image/svg+xml'); };
  $('#kosekiPrint').onclick = doPrint;
  ['#ic-dec', '#ic-zoku', '#ic-addr', '#ic-honseki', '#ic-app', '#ic-aaddr', '#ic-atype', '#ic-akin', '#ic-aqual', '#ic-pair', '#ic-split', '#ic-inin', '#ic-ininag', '#ic-ininname', '#ic-inincopies'].forEach(s => $(s).onchange = () => {
    Object.assign(state.ichiran, { pair: $('#ic-pair').checked, split: $('#ic-split').value, dec: $('#ic-dec').value, zoku: $('#ic-zoku').value, addr: $('#ic-addr').checked, honseki: $('#ic-honseki').checked, applicant: $('#ic-app').value,
      authorType: $('#ic-atype').value, authorKin: $('#ic-akin').value, authorQual: $('#ic-aqual').value, inin: $('#ic-inin').checked, ininAgent: $('#ic-ininag').checked, ininName: $('#ic-ininname').checked, ininCopies: $('#ic-inincopies').value.slice(0, 10) });
    state.ichiran.selfAuthor = state.ichiran.authorType === 'self';
    if (state.ichiran.authorType === 'pro' && s === '#ic-aaddr') state.ichiran.authorAddr = $('#ic-aaddr').value;
    save(); renderIchiran();
  });
  $('#ic-author').onchange = () => { if (authorType(state.ichiran) === 'pro') state.doc.author = $('#ic-author').value; save(); renderIchiran(); };
  // 委任状の印刷：一覧図ではなく委任状だけを印刷する
  $('#hkPrint').onclick = () => printAs('houki');
  $('#knPrint').onclick = () => printAs('kennin');
  $('#ic-mo').onchange = () => { moState().on = $('#ic-mo').checked; save(); renderIchiran(); };
  // 初めての申出の申出書を作るときに、その申出人・申出先を必要書類一覧の一覧図の写しの記録とメモに反映し、「取得済」にするかを問う（再交付の申出書で使う。同じ内容では一度だけ問う）
  let moRecAsked = '';
  async function moRecAsk() {
    const io = state.ichiran, m = moState(); if (!m.on || m.re || !io.dec) return;
    const resK = ichiranCompute(); if (!resK || resK.error || !resK.estates.some(e => e.key === io.dec && !e.presumptive)) return;
    const key = `${io.dec}:iccopy`, cur = state.koseki[key] || {}, office = officeOf(m);
    const memo = `${wa(parseDate(m.date) || today())}${office ? '、' + office : ''}に保管及び交付の申出${m.copies ? `（写し${m.copies}通）` : ''}`;
    if (cur.status === 'got' && (cur.icApp || '') === (io.applicant || cur.icApp || '') && (cur.icOffice || '') === (office || cur.icOffice || '') && (cur.memo || '').includes(memo)) return;
    const sig = [io.dec, io.applicant, office, memo].join('|'); if (moRecAsked === sig) return; moRecAsked = sig;
    const ok = await ask(`この申出書の内容を、必要書類一覧の「${decLabel(io.dec)}の法定相続情報一覧図の写し」に反映し、ステータスを「取得済」にしますか？\n\n・当初の申出人：${io.applicant ? nm(io.applicant) : '（未選択）'}\n・申出先の登記所：${office || '（未入力）'}\n・メモ：${memo}\n\n取得済にすると、この一覧図の写しで代えられる戸籍等は「一覧図で代替」にまとめられ、再交付の申出書ではこの記録を使います。写しの交付を受けたら、写しの作成年月日（認証文の日付）を必要書類一覧で入力してください。\n（OK・キャンセルのどちらでも、続けて印刷の画面を開きます。）`);
    if (!ok) return;
    const k = state.koseki[key] = Object.assign(state.koseki[key] || { memo: '' }, { status: 'got' });
    if (io.applicant) k.icApp = io.applicant;
    if (office) k.icOffice = office;
    k.memo = (!k.memo ? memo : k.memo.includes(memo) ? k.memo : `${k.memo}／${memo}`).slice(0, 300);
    save(); notify('必要書類一覧の一覧図の写しに反映し、取得済にしました');
  }
  $('#ic-moprint').onclick = async () => { await moRecAsk(); printAs('moushide'); };
  $('#ic-ininprint').onclick = () => printAs('inin');
  $('#ic-created').onchange = () => { state.doc.created = $('#ic-created').value; save(); renderIchiran(); };
  $('#ic-print').onclick = doPrint;
  $('#ic-svg').onclick = () => { if (ichiranInfo) download(`法定相続情報一覧図_${nm(state.ichiran.dec)}.svg`, ichiranInfo.svg, 'image/svg+xml'); };
  function anonymized() {
    const s2 = JSON.parse(JSON.stringify(state));
    const map = new Map();
    s2.persons.forEach((p, i) => { map.set(p.id, '人物' + (i + 1)); p.name = '人物' + (i + 1); ['kana', 'zip', 'tel', 'honseki', 'address', 'toukiAddress', 'honsekiHist', 'note'].forEach(k => { if (p[k]) p[k] = ''; }); if (p.ward) Object.assign(p.ward, { name: p.ward.name ? '（成年後見人等）' : '', kana: '', zip: '', tel: '', address: '', repName: '' }); if (p.repName) p.repName = ''; });
    Object.values(s2.koseki || {}).forEach(k => { if (k.memo) k.memo = ''; delete k.caseNo; delete k.icNo; delete k.icOffice; delete k.icDate; (k.parts || []).forEach(x => { x.text = ''; x.memo = ''; }); });
    Object.values(s2.adjust || {}).forEach(a => { (a.items || []).forEach(x => { x.memo = ''; }); a.notes = (a.notes || []).map(() => '（注記）'); });
    s2.doc = { author: '', created: '' };
    if (s2.ichiran) { s2.ichiran.authorAddr = ''; if (s2.ichiran.mo) ['agentTel', 'lgName', 'lgAddr', 'lgTel', 'fudosanText', 'purposeOther'].forEach(k => { if (s2.ichiran.mo[k]) s2.ichiran.mo[k] = ''; }); }
    if (s2.houki) { ['job', 'relOther', 'knowOther', 'reasonOther'].forEach(k => { s2.houki[k] = ''; }); if (s2.houki.rep) s2.houki.rep.manual = repBlank().manual; }
    if (s2.kennin) { ['place', 'notes', 'sealBy', 'sealOther', 'keepOther'].forEach(k => { s2.kennin[k] = ''; }); s2.kennin.appManual = {}; }
    return s2;
  }
  const saveJson = () => { download(`相続関係_${nm(state.rootId)}_${today()}.json`, JSON.stringify(state, null, 2), 'application/json'); dirty = false; };
  const saveAnon = () => download(`相続関係_匿名_${today()}.json`, JSON.stringify(anonymized(), null, 2), 'application/json');
  // 読み込んだ JSON は信頼しない：ID・日付・選択肢の値を検査し、文字列は長さを切って状態を作り直す
  // （ID 等が画面の HTML に入るため。不正な ID は振り直し、知らない ID への参照は外す）
  function normMo(m) {
    if (!m || typeof m !== 'object') return { on: false };
    const s2 = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    const arr = (v, ok) => Array.isArray(v) ? [...new Set(v.filter(x => ok.includes(x)))] : [];
    const one = (v, ok) => ok.includes(v) ? v : '';
    return { on: !!m.on, re: !!m.re, date: s2(m.date, 40), purposes: arr(m.purposes, MO_PURPOSE.map(x => x[0])), purposeOther: s2(m.purposeOther, 100), copies: s2(m.copies, 10), delivery: one(m.delivery, ['madoguchi', 'yuso']), fudosan: one(m.fudosan, ['yes', 'no']), fudosanText: s2(m.fudosanText, 2000), kinds: arr(m.kinds, MO_KIND.map(x => x[0])), kyoku: s2(m.kyoku, 40), shikyoku: s2(m.shikyoku, 40), kk: one(m.kk, ['法務局', '地方法務局']), sk: one(m.sk, ['支局', '出張所']), auto: m.auto !== false, agentRel: one(m.agentRel, ['houtei', 'none']), agentTel: s2(m.agentTel, 40), lgName: s2(m.lgName, 100), lgAddr: s2(m.lgAddr, 200), lgTel: s2(m.lgTel, 40) };
  }
  function normalizeState(src) {
    const ID = /^[A-Za-z0-9_-]{1,64}$/, ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
    const str = (v, n) => (v == null ? '' : String(v)).slice(0, n || 500);
    const pick = (v, list, d) => list.includes(v) ? v : d;
    const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    const arr = v => Array.isArray(v) ? v : [];
    const map = new Map(); const used = new Set();
    const persons = arr(src.persons).filter(p => p && typeof p === 'object').map(p => {
      let id = String(p.id == null ? '' : p.id);
      const nid = (ID.test(id) && !used.has(id)) ? id : uid('p');
      used.add(nid); if (!map.has(id)) map.set(id, nid);
      return { id: nid, name: str(p.name, 100) || '（氏名なし）', sex: pick(p.sex, ['M', 'F'], ''), zokugara: str(p.zokugara, 40), honseki: str(p.honseki, 300), address: str(p.address, 300), toukiAddress: str(p.toukiAddress, 300), honsekiHist: str(p.honsekiHist, 3000), note: str(p.note, 500), third: !!p.third, kana: str(p.kana, 100), zip: str(p.zip, 10), tel: str(p.tel, 30), ...(p.third && p.corp ? { corp: true, repTitle: str(p.repTitle, 50), repName: str(p.repName, 100) } : {}), ...(p.ward && WARD_T.includes(obj(p.ward).type) ? { ward: (() => { const w = obj(p.ward); return { type: w.type, rep: String(w.rep == null ? '' : w.rep), name: str(w.name, 100), kana: str(w.kana, 100), zip: str(w.zip, 10), tel: str(w.tel, 30), address: str(w.address, 300), since: /^\d{4}-\d{2}-\d{2}$/.test(String(w.since || '')) ? String(w.since) : '', corp: !!w.corp, repTitle: w.corp ? str(w.repTitle, 50) : '', repName: w.corp ? str(w.repName, 100) : '', dairi: w.type !== 'kouken' && w.type !== 'mikou' && !!w.dairi }; })() } : {}) };
    });
    const mid = v => (v == null || v === '') ? '' : (map.get(String(v)) || '');
    persons.forEach(q => { if (q.ward) { q.ward.rep = mid(q.ward.rep); if (q.ward.rep === q.id) q.ward.rep = ''; } });
    // 相続の識別子（人物ID、又は隠居による家督相続の「人物ID@inkyo」）
    const dk = v => { const sv = String(v == null ? '' : v); if (!E.isInkyoKey(sv)) return mid(sv); const m = mid(E.baseId(sv)); return m ? E.inkyoKey(m) : ''; };
    const date = v => ISO.test(String(v || '')) ? String(v) : '';
    const events = arr(src.events).filter(e => e && Object.prototype.hasOwnProperty.call(EV_LABEL, e.type)).map(e => {
      const o = { id: ID.test(String(e.id || '')) ? String(e.id) : uid('e'), type: e.type, date: date(e.date) };
      if (e.type === 'birth') Object.assign(o, { child: mid(e.child), father: mid(e.father), mother: mid(e.mother), legit: pick(e.legit, ['auto', 'L', 'N'], 'auto'), fetal: !!e.fetal });
      else if (e.type === 'death') Object.assign(o, { person: mid(e.person), time: TIME.test(String(e.time || '')) ? String(e.time) : '', seq: (Number.isInteger(e.seq) && e.seq >= 1 && e.seq <= 99) ? e.seq : '', cause: pick(e.cause, ['normal', 'nintei', 'shisso', 'kinan'], 'normal'), base: date(e.base), decree: date(e.decree), koshu: !!e.koshu, kadokuHeir: mid(e.kadokuHeir) });
      else if (e.type === 'marriage' || e.type === 'divorce') Object.assign(o, { a: mid(e.a), b: mid(e.b) });
      else if (e.type === 'ninchi') Object.assign(o, { parent: mid(e.parent), child: mid(e.child) });
      else if (e.type === 'adoption' || e.type === 'rien') Object.assign(o, { child: mid(e.child), parents: arr(e.parents).map(mid).filter(Boolean).slice(0, 2), special: e.type === 'adoption' && !!e.special });
      else if (e.type === 'houki') Object.assign(o, { person: mid(e.person), decedent: mid(e.decedent), via: mid(e.via) });
      else if (e.type === 'shikkaku') Object.assign(o, { person: mid(e.person), decedent: mid(e.decedent), kind: pick(e.kind, ['欠格', '廃除'], '欠格') });
      else if (e.type === 'inkyo') Object.assign(o, { person: mid(e.person), kadokuHeir: mid(e.kadokuHeir) });
      return o;
    });
    const so = obj(src.opts), byDec = {};
    Object.entries(obj(so.illegitByDec)).forEach(([k, v]) => { const m = dk(k); if (m) byDec[m] = pick(v, ['equal', 'half'], 'equal'); });
    const koseki = {};
    Object.entries(obj(src.koseki)).slice(0, 2000).forEach(([k, v]) => { const vv = obj(v); const e = { status: pick(vv.status, Object.keys(KS_ALL), 'todo'), memo: str(vv.memo, 300) }; const parts = arr(vv.parts).slice(0, 30).map(x => { const o = obj(x); return { kind: pick(o.kind, Object.keys(KK), 'other'), text: str(o.text, 300), status: pick(o.status, Object.keys(KS), 'todo'), memo: str(o.memo, 300) }; }); if (parts.length) e.parts = parts; if (vv.icNo && /:iccopy$/.test(String(k))) e.icNo = str(vv.icNo, 40); if (typeof vv.icAddr === 'boolean' && /:iccopy$/.test(String(k))) e.icAddr = vv.icAddr; if (/:iccopy$/.test(String(k))) { if (vv.icApp) e.icApp = str(vv.icApp, 60); if (vv.icOffice) e.icOffice = str(vv.icOffice, 60).replace(/[\s　]+/g, ''); if (/^\d{4}-\d{2}-\d{2}$/.test(String(vv.icDate || '')) && parseDate(vv.icDate)) e.icDate = vv.icDate; } if (vv.caseNo && isHoukiKey(String(k))) { const c = obj(vv.caseNo); e.caseNo = { era: pick(c.era, CASE_ERAS, '令和'), y: caseNum(str(c.y, 6)).slice(0, 3), n: caseNum(str(c.n, 20)).replace(/元/g, '').slice(0, 8) }; } koseki[str(k, 200)] = e; });
    const adjust = {};
    Object.entries(obj(src.adjust)).forEach(([k, v]) => {
      const m = dk(k); if (!m) return; const vv = obj(v);
      adjust[m] = { items: arr(vv.items).map(x => ({ person: mid(obj(x).person), share: str(obj(x).share, 40), basis: pick(obj(x).basis === 'sasero' ? 'shitei' : obj(x).basis, BASIS_OPTS.map(b => b[0]), 'heir'), memo: str(obj(x).memo, 200), special: obj(x).special ? '1' : '', daishu: pick(obj(x).daishu, ['', 'no', 'yes', 'other'], ''), succ: mid(obj(x).succ) })), notes: arr(vv.notes).map(x => str(x, 300)) };
    });
    const sv = obj(src.view), sd = obj(src.diagram), si = obj(src.ichiran), doc = obj(src.doc);
    return Object.assign(emptyState(), {
      persons, events, rootId: dk(src.rootId) || null,
      opts: { baseDate: date(so.baseDate), illegit2001: pick(so.illegit2001, ['equal', 'half'], 'equal'), illegitByDec: byDec },
      koseki, adjust,
      view: { resultMode: pick(sv.resultMode, ['legal', 'concrete'], 'legal'), adjDec: dk(sv.adjDec), kosekiIc: !!sv.kosekiIc },
      doc: { author: str(doc.author, 100), created: str(doc.created, 40) },
      kennin: (() => { const sk = obj(src.kennin); return { court: str(sk.court, 100), date: str(sk.date, 40), applicant: sk.applicant === '__manual' ? '__manual' : mid(sk.applicant), qual: pick(sk.qual, ['1', '2'], '1'), count: str(sk.count, 5), seal: pick(sk.seal, ['', '1', '2', '3', '4'], ''), sealBy: str(sk.sealBy, 100), sealOther: str(sk.sealOther, 200), keep: pick(sk.keep, ['', '1', '2', '3', '4'], ''), keepDate: str(sk.keepDate, 40), keepOther: str(sk.keepOther, 200), place: str(sk.place, 200), notes: str(sk.notes, 1000), att1: str(sk.att1, 5), att2: str(sk.att2, 5), signName: sk.signName !== false, useIc: !!sk.useIc, certRecv: pick(sk.certRecv, ['', 'kofu', 'yuso'], ''), appManual: (() => { const m = obj(sk.appManual); return { name: str(m.name, 100), kana: str(m.kana, 100), birth: str(m.birth, 40), tel: str(m.tel, 30), honseki: str(m.honseki, 300), zip: str(m.zip, 10), address: str(m.address, 300) }; })(), extra: (Array.isArray(sk.extra) ? sk.extra : []).map(x => ({ person: mid(obj(x).person), kind: pick(obj(x).kind, ['受遺者', '相続人'], '受遺者') })).filter(x => x.person), exclude: (Array.isArray(sk.exclude) ? sk.exclude : []).map(mid).filter(Boolean), rep: repNorm(sk.rep, obj, str, mid, pick) }; })(),
      houki: (() => { const sh = obj(src.houki); return { applicant: mid(sh.applicant), izou: !!sh.izou, useIc: !!sh.useIc, will: str(sh.will, 200), via: String(sh.via || '').split(',').map(mid).filter(Boolean).slice(0, 6).join(','), date: str(sh.date, 40), court: str(sh.court, 100), job: str(sh.job, 100), rel: pick(sh.rel, ['', '1', '2', '3', '4', '5', '6', '7'], ''), relOther: str(sh.relOther, 100), know: str(sh.know, 40), knowAuto: !!sh.knowAuto, knowSelAuto: !!sh.knowSelAuto, knowOtherAuto: !!sh.knowOtherAuto, knowSel: pick(sh.knowSel, ['', '1', '2', '3', '4'], ''), knowOther: str(sh.knowOther, 200), reasons: (Array.isArray(sh.reasons) ? sh.reasons : []).map(String).filter(x => /^[1-6]$/.test(x)), reasonOther: str(sh.reasonOther, 1000), signName: sh.signName !== false, rep: repNorm(sh.rep, obj, str, mid, pick) }; })(),
      ichiran: { pair: !!si.pair, split: pick(si.split, ['fit', 'pages'], 'fit'), dec: dk(si.dec), zoku: pick(si.zoku, ['koseki', 'ko'], 'koseki'), addr: si.addr !== false, honseki: si.honseki !== false, applicant: mid(si.applicant), authorAddr: str(si.authorAddr, 200), selfAuthor: !!si.selfAuthor, authorType: pick(si.authorType, ['self', 'kin', 'pro'], si.selfAuthor ? 'self' : 'pro'), authorKin: mid(si.authorKin), authorQual: pick(si.authorQual, QUALS, ''), inin: !!si.inin, ininAgent: si.ininAgent !== false, ininName: !!si.ininName, ininCopies: str(si.ininCopies, 10), mo: normMo(si.mo) },
      diagram: { showShare: sd.showShare !== undefined ? sd.showShare !== false : pick(sd.share, ['none', 'legal', 'concrete', 'final'], 'legal') !== 'none', calc: (() => { const c = {}; if (sd.calc && typeof sd.calc === 'object') Object.entries(sd.calc).slice(0, 500).forEach(([k, v]) => { c[k === '*' ? '*' : dk(k)] = pick(v, ['legal', 'concrete'], 'legal'); }); else if (sd.share === 'concrete') c['*'] = 'concrete'; return c; })(), addr: sd.addr !== false, honseki: !!sd.honseki, frame: sd.frame !== false, paper: pick(sd.paper, ['auto', 'a4l', 'a4p', 'a3l', 'a3p'], 'auto'), printMode: pick(sd.printMode, ['fit', 'split'], 'fit') },
    });
  }
  function loadText(t) { try { const s2 = JSON.parse(t); if (!s2 || !Array.isArray(s2.persons)) throw new Error('形式が違います'); state = normalizeState(s2); setTab('input'); dirty = false; notify('読み込みました'); } catch (e) { notify('読み込めません：' + e.message); } }
  $('#hdrSave').onclick = saveJson; $('#hdrAnon').onclick = saveAnon; $('#exportAnon').onclick = saveAnon;
  $('#hdrLoad').onclick = () => $('#hdrFile').click();
  $('#hdrFile').onchange = ev => { const f = ev.target.files[0]; if (f) f.text().then(loadText); ev.target.value = ''; };
  // サンプルを選んで読み込む（ヘッダー：選択用のダイアログ／データタブ：選択欄）
  const sampleOpts = sel => { const o = ([k, l]) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(l.replace(/^法務局の記載例：/, ''))}</option>`; return SAMPLES.filter(x => !x[1].startsWith('法務局')).map(o).join('') + `<optgroup label="法務局の記載例に沿ったシンプルな事例">${SAMPLES.filter(x => x[1].startsWith('法務局')).map(o).join('')}</optgroup>`; };
  function loadSampleKey(key) { state = sampleOf(key); setTab(key && key !== 'complex' ? 'ichiran' : 'input'); dirty = false; notify('サンプルを読み込みました'); }
  $('#sampleSel').innerHTML = sampleOpts('complex');
  $('#sampleTop').innerHTML = sampleOpts('complex');
  // 入力の画面の最上部のプルダウンで選んで読み込む（ヘッダーの「サンプル」はそこへ移動する）
  $('#sampleTopLoad').onclick = async () => { if (state.persons.length && !(await ask('現在のデータを消去してサンプルを読み込みますか？'))) return; const k = $('#sampleTop').value; $('#sampleSel').value = k; loadSampleKey(k); };
  $('#hdrSample').onclick = () => { setTab('input'); const sl = $('#sampleTop'); sl.scrollIntoView({ block: 'center' }); sl.focus(); };
  $('#hdrClear').onclick = () => $('#clearAll').click();
  // 誤りの報告：Issue のフォームの「対象」欄に、時期・順位・人数を入れて開く（氏名等は入れない）
  function updateReportLink() {
    const a = $('#reportLink'); if (!a) return;
    const base = a.getAttribute('href').split('&')[0];
    const res = computeDiagram();
    let target = '';
    if (res && !res.error) target = res.estates.map((e, i) => `第${i + 1}次：相続開始 ${e.T.date}（${e.period.name}）・${orderLabel(e.order)}・取得者${e.heirs.length}人`).join('\n') + `\n計算方法：${calcLabel(res)}`;
    a.setAttribute('href', base + '&target=' + encodeURIComponent(target));
  }
  $('#exportJson').onclick = saveJson;
  $('#importJson').onchange = ev => { const f = ev.target.files[0]; if (f) f.text().then(loadText); ev.target.value = ''; };
  $('#loadSample').onclick = async () => { if (state.persons.length && !(await ask('現在のデータを消去してサンプルを読み込みますか？'))) return; $('#sampleTop').value = $('#sampleSel').value; loadSampleKey($('#sampleSel').value); };
  $('#clearAll').onclick = async () => { if (!(await ask('すべてのデータを消去しますか？'))) return; state = emptyState(); setTab('input'); dirty = false; };
  $('#copyJson').onclick = () => { navigator.clipboard.writeText(JSON.stringify(state, null, 2)).then(() => notify('JSONをコピーしました'), () => notify('コピーできませんでした')); };
  $('#pasteJsonBtn').onclick = () => loadText($('#pasteJson').value);

  // 初めはサンプルを表示する（「すべて消す」で空にして入力を始める）
  state = fillSampleZip(sample());
  setTab('input');
})();

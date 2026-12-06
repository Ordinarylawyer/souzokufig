/* 相続関係説明図等メーカー 判定エンジン
 * 身分事象（出生・死亡・婚姻・離婚・認知・養子縁組・離縁・相続放棄・欠格/廃除）から
 * 相続開始時の身分関係を再構成し、相続開始時の法令で相続人・法定相続分を計算する。
 */
(function (root) {
  'use strict';

  // ===== 分数（BigInt） =====
  function gcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { [a, b] = [b, a % b]; } return a; }
  class Fr {
    constructor(n, d = 1n) {
      n = BigInt(n); d = BigInt(d);
      if (d === 0n) throw new Error('division by zero');
      if (d < 0n) { n = -n; d = -d; }
      const g = gcd(n, d) || 1n;
      this.n = n / g; this.d = d / g;
    }
    static of(n, d = 1) { return new Fr(BigInt(n), BigInt(d)); }
    add(o) { return new Fr(this.n * o.d + o.n * this.d, this.d * o.d); }
    sub(o) { return new Fr(this.n * o.d - o.n * this.d, this.d * o.d); }
    mul(o) { return new Fr(this.n * o.n, this.d * o.d); }
    div(o) { return new Fr(this.n * o.d, this.d * o.n); }
    isZero() { return this.n === 0n; }
    eq(o) { return this.n === o.n && this.d === o.d; }
    toString() { return this.d === 1n ? String(this.n) : `${this.n}/${this.d}`; }
    toJa() { return this.d === 1n ? (this.n === 1n ? '全部' : String(this.n)) : `${this.d}分の${this.n}`; }
  }
  const ZERO = () => Fr.of(0); const ONE = () => Fr.of(1);
  function sumFr(arr) { return arr.reduce((a, b) => a.add(b), ZERO()); }

  // ===== 適用法令の時期区分 =====
  const PERIODS = [
    { key: 'P0', from: '0000-01-01', to: '1898-07-15', name: '明治民法施行前', short: '民法施行前' },
    { key: 'P1', from: '1898-07-16', to: '1947-05-02', name: '明治民法（旧民法）', short: '旧民法' },
    { key: 'P2', from: '1947-05-03', to: '1947-12-31', name: '応急措置法', short: '応急措置法' },
    { key: 'P3', from: '1948-01-01', to: '1962-06-30', name: '昭和22年改正民法', short: '昭和22年法' },
    { key: 'P4', from: '1962-07-01', to: '1980-12-31', name: '昭和37年改正民法', short: '昭和37年法' },
    { key: 'P5', from: '1981-01-01', to: '2013-09-04', name: '昭和55年改正民法', short: '昭和55年法' },
    { key: 'P6', from: '2013-09-05', to: '9999-12-31', name: '平成25年改正後の民法（現行）', short: '現行法' },
  ];
  const PN = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5, P6: 6 };
  function periodOf(date) { return PERIODS.find(p => date >= p.from && date <= p.to) || PERIODS[PERIODS.length - 1]; }

  const BASIS = {
    P1: '明治民法（明治31年法律第9号）992条（遺産相続は家族の死亡により開始）、994条（直系卑属：親等の近い者が先、同親等は同順位）、995条（代襲）、996条（直系卑属がないとき配偶者→直系尊属→戸主）、1004条（同順位は均等、直系卑属が数人あるとき庶子・私生子は嫡出子の2分の1）、1005条（代襲相続分）、1039条（放棄は相続開始時に遡り、その相続分は他の相続人の相続分に応じて帰属）。',
    P1I: '明治民法964条1号（戸主の隠居により家督相続開始）、752条〜755条（隠居の要件）、757条（隠居は隠居者及び家督相続人の届出により効力を生ずる）、970条（被相続人の家族たる直系卑属が家督相続人）、974条（代襲）、988条（隠居者は確定日付のある証書で財産を留保できる）。隠居者がその後に死亡したときは、家族の死亡として遺産相続が開始する（992条）。',
    P1K: '明治民法964条1号（戸主の死亡により家督相続開始）、970条（被相続人の家族たる直系卑属：①親等の近い者 ②男 ③嫡出子 ④嫡出子・庶子は女でも私生子に先んずる ⑤年長者。準正・養子は身分取得時に出生とみなす）、974条（代襲）、1020条（法定家督相続人は放棄できない）。',
    P2: '日本国憲法の施行に伴う民法の応急的措置に関する法律（昭和22年法律第74号）7条（家督相続の規定不適用、8条・9条によるほか遺産相続の規定に従う）、8条（直系卑属・直系尊属・兄弟姉妹の順位、配偶者は常に相続人で1/3・1/2・2/3）。兄弟姉妹の代襲相続なし（最判昭和43年11月22日民集22巻12号2777頁）。',
    P3: '民法の一部を改正する法律（昭和22年法律第222号、昭和23年1月1日施行）による民法887条（直系卑属）・888条（代襲）・889条・890条・900条（配偶者1/3・1/2・2/3、嫡出でない子・半血兄弟姉妹は1/2）・901条・939条（放棄者の相続分は他の相続人の相続分に応じて帰属。最判昭和42年5月30日民集21巻4号988頁）。',
    P4: '民法の一部を改正する法律（昭和37年法律第40号、昭和37年7月1日施行）による民法887条2項・3項（代襲・再代襲、被相続人の直系卑属でない者は代襲しない）、889条2項（887条2項・3項を準用＝兄弟姉妹の再代襲あり）、939条（初めから相続人とならなかったものとみなす）、32条の2（同時死亡の推定）。相続分は昭和22年法と同じ。',
    P5: '民法及び家事審判法の一部を改正する法律（昭和55年法律第51号、昭和56年1月1日施行。附則2項：施行前に開始した相続は改正前の規定）による民法889条2項（887条2項のみ準用＝兄弟姉妹の代襲は子まで）、900条（配偶者1/2・2/3・3/4）、901条2項。',
    P6: '民法の一部を改正する法律（平成25年法律第94号）による民法900条4号（嫡出でない子の相続分の区別を削除）。附則2項：改正後の900条は平成25年9月5日以後に開始した相続に適用。',
    P5X: '最大決平成25年9月4日民集67巻6号1320頁：900条4号ただし書前段は遅くとも平成13年7月当時において憲法14条1項に違反。ただし同時点から決定までに開始した相続で、遺産分割の審判・協議等により確定的となった法律関係には影響しない。',
  };

  function spouseShare(pk, order) {
    const n = PN[pk];
    if (n >= 2 && n <= 4) return { 1: Fr.of(1, 3), 2: Fr.of(1, 2), 3: Fr.of(2, 3) }[order];
    if (n >= 5) return { 1: Fr.of(1, 2), 2: Fr.of(2, 3), 3: Fr.of(3, 4) }[order];
    return null;
  }

  // ===== 日付 =====
  function cmpDate(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function addDays(iso, days) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  // ===== 死亡とみなされる日（失踪宣告）=====
  // 普通失踪：生死が明らかでなくなった時（最後の音信）から7年の期間が満了した時（民法30条1項・31条。明治民法30条1項・31条も同じ）
  // 特別失踪：昭和37年改正後は危難が去った時（31条）。改正前は危難が去った後3年の期間が満了した時（明治民法30条2項・31条）。
  //   昭和37年法律第40号附則は施行前に生じた事項にも適用するが従前の民法によって生じた効力を妨げないとするので、施行（昭和37年7月1日）前の宣告は改正前による。
  function deemedDeathDate(cause, base, decree) {
    if (!base) return null;
    if (cause === 'shisso') return addYearsISO(base, 7);
    if (cause === 'kinan') return (decree && decree < '1962-07-01') ? addYearsISO(base, 3) : base;
    return null;
  }
  function addYearsISO(iso, n) { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y + n, m - 1, d)); if (t.getUTCDate() !== d) t.setUTCDate(0); return t.toISOString().slice(0, 10); }
  const DEATH_CAUSE_LABEL = { shisso: '失踪宣告・普通失踪', kinan: '失踪宣告・特別失踪', nintei: '認定死亡' };
  // 注記用の和暦
  const ERAS_J = [['令和', '2019-05-01', 2018], ['平成', '1989-01-08', 1988], ['昭和', '1926-12-25', 1925], ['大正', '1912-07-30', 1911], ['明治', '1868-01-01', 1867]];
  function jdate(iso) { if (!iso) return ''; const e = ERAS_J.find(x => iso >= x[1]); const [y, m, d] = iso.split('-').map(Number); if (!e) return `${y}年${m}月${d}日`; const ey = y - e[2]; return `${e[0]}${ey === 1 ? '元' : ey}年${m}月${d}日`; }

  // ===== 事実の再構成 =====
  // fopts.kosekiOnly：戸籍の記載だけで判断する（法定相続情報一覧図用）。相続放棄・欠格は戸籍に記載されないので考慮せず、廃除（戸籍法97条）は考慮する
  // 隠居による家督相続は、同じ人物の死亡による相続とは別の相続として「人物ID@inkyo」で表す
  const INKYO = '@inkyo';
  function isInkyoKey(k) { return typeof k === 'string' && k.endsWith(INKYO); }
  function baseId(k) { return isInkyoKey(k) ? k.slice(0, -INKYO.length) : k; }
  function inkyoKey(id) { return id + INKYO; }
  function makeFacts(state, fopts) {
    const kosekiOnly = !!(fopts && fopts.kosekiOnly);
    const persons = new Map(state.persons.map(p => [p.id, p]));
    const evs = (state.events || []).slice().sort((a, b) => cmpDate(a.date || '', b.date || '') || ((a.time || '') < (b.time || '') ? -1 : 1));
    const by = t => evs.filter(e => e.type === t);
    const births = new Map(); by('birth').forEach(e => { if (!births.has(e.child)) births.set(e.child, e); });
    const deaths = new Map(); by('death').forEach(e => { if (!deaths.has(e.person)) deaths.set(e.person, e); });
    const inkyos = new Map(); by('inkyo').forEach(e => { if (e.date && !inkyos.has(e.person)) inkyos.set(e.person, e); });
    const name = id => (persons.get(baseId(id)) || {}).name || '（不明）';
    function inkyo(id) { return inkyos.get(id) || null; }

    function birthDate(id) { const b = births.get(id); return b && b.date ? b.date : null; }
    function death(id) { const d = deaths.get(id); return d && d.date ? d : null; }

    // T = {date, time, open}  open=true: 基準日時点（その日の死亡は全て「前」）
    // 戻り値: -1 = T より前に死亡, 0 = 同時死亡（先後不明）, 1 = T に生存
    function relDeath(id, T) {
      const d = death(id);
      if (!d) return 1;
      if (d.date < T.date) return -1;
      if (d.date > T.date) return 1;
      if (T.open) return -1;
      // 同じ日の死亡：双方に時刻があれば時刻で、双方に「同日の死亡の順番」があれば順番で先後を決める（同じ番号は同時死亡）。
      // どちらもなければ先後不明として同時に死亡したものと推定する（32条の2）
      if (d.time && T.time) return d.time < T.time ? -1 : d.time > T.time ? 1 : 0;
      if (d.seq && T.seq) return d.seq < T.seq ? -1 : d.seq > T.seq ? 1 : 0;
      return 0;
    }
    function bornBy(id, T) {
      const b = births.get(id);
      if (!b || !b.date) return true; // 出生日不明は生存として扱う
      if (b.date <= T.date) return true;
      // 胎児（886条）：相続開始時に胎児で、その後生きて生まれた者
      if (b.fetal && b.date <= addDays(T.date, 310)) return true;
      return false;
    }
    function aliveAt(id, T) { return bornBy(id, T) && relDeath(id, T) === 1; }

    // 配偶者（date 時点）
    function spouseAt(id, date) {
      let cur = null;
      for (const e of evs) {
        if (!e.date || e.date > date) break;
        if (e.type === 'marriage' && (e.a === id || e.b === id)) cur = e.a === id ? e.b : e.a;
        else if (e.type === 'divorce' && (e.a === id || e.b === id)) {
          const o = e.a === id ? e.b : e.a; if (o === cur) cur = null;
        } else if (e.type === 'death' && cur && e.person === cur && e.date < date) {
          // 配偶者の死亡で婚姻解消（以後再婚があれば上書き）
          cur = null;
        }
      }
      return cur;
    }
    // 婚姻歴の全相手
    function partnersEver(id) {
      const s = new Set();
      evs.forEach(e => { if (e.type === 'marriage' && (e.a === id || e.b === id)) s.add(e.a === id ? e.b : e.a); });
      return [...s];
    }
    function marriedAt(a, b, date) { return !!a && !!b && spouseAt(a, date) === b; }
    function everMarriedBy(a, b, date) {
      return evs.some(e => e.type === 'marriage' && e.date && e.date <= date && ((e.a === a && e.b === b) || (e.a === b && e.b === a)));
    }
    function ninchiOf(child) { return evs.filter(e => e.type === 'ninchi' && e.child === child); }

    // 嫡出性（実親子）
    // auto: 父母とも入力→出生時に婚姻中なら嫡出、後に認知＋婚姻なら準正（789条）。
    //       一方の親のみ入力→嫡出子として扱う（入力省略とみなす）。
    function isLegit(child, date) {
      const b = births.get(child);
      if (!b) return true;
      if (b.legit === 'L') return true;
      const nin = ninchiOf(child)[0];
      const father = (nin && nin.parent) || b.father;
      const junsei = !!(nin && father && b.mother && everMarriedBy(father, b.mother, date));
      if (b.legit === 'N') return junsei;
      if (!father || !b.mother) return !nin; // 一方のみ入力
      if (b.date && marriedAt(father, b.mother, b.date)) return true;
      return junsei;
    }

    // 法律上の親（date 時点）: [{id, kind:'bio'|'adopt', since, legit}]
    function parentsAt(child, date) {
      const out = [];
      const b = births.get(child);
      const bdate = b && b.date ? b.date : '0000-01-01';
      // 特別養子（817条の9）
      const spAdopt = evs.find(e => e.type === 'adoption' && e.special && e.child === child && e.date && e.date <= date);
      const keepBio = new Set();
      if (spAdopt) (spAdopt.parents || []).forEach(a => { const sp = spouseAt(a, spAdopt.date); if (sp) keepBio.add(sp); });
      if (b) {
        if (b.mother && (!spAdopt || keepBio.has(b.mother))) out.push({ id: b.mother, kind: 'bio', since: bdate });
        let father = null;
        const nin = ninchiOf(child)[0];
        if (nin && nin.parent) father = nin.parent;
        else if (b.father) {
          if (b.legit === 'L' || (b.legit !== 'N' && (!b.mother || (b.date && marriedAt(b.father, b.mother, b.date))))) father = b.father;
        }
        if (father && (!spAdopt || keepBio.has(father))) out.push({ id: father, kind: 'bio', since: bdate });
      } else {
        ninchiOf(child).forEach(n => out.push({ id: n.parent, kind: 'bio', since: '0000-01-01' }));
      }
      // 養親
      const adopters = new Set();
      evs.forEach(e => { if ((e.type === 'adoption' || e.type === 'rien') && e.child === child) (e.parents || []).forEach(a => a && adopters.add(a)); });
      adopters.forEach(a => {
        let st = null, since = null;
        for (const e of evs) {
          if (!e.date || e.date > date) break;
          if (e.child !== child || !(e.parents || []).includes(a)) continue;
          if (e.type === 'adoption') { st = 'on'; since = e.date; }
          if (e.type === 'rien') { st = 'off'; }
        }
        if (st === 'on' && !out.some(o => o.id === a)) out.push({ id: a, kind: 'adopt', since });
      });
      const lg = isLegit(child, date);
      out.forEach(o => { o.legit = o.kind === 'adopt' ? true : lg; });
      return out;
    }
    // 一度でも親子関係があった者（説明図用）
    function parentsEver(child) {
      const res = new Map();
      const b = births.get(child);
      if (b) {
        if (b.mother) res.set(b.mother, { id: b.mother, kind: 'bio' });
        const nin = ninchiOf(child)[0];
        const f = (nin && nin.parent) || b.father;
        if (f) res.set(f, { id: f, kind: 'bio', ninchi: !!nin });
      }
      evs.forEach(e => {
        if (e.type === 'adoption' && e.child === child) (e.parents || []).forEach(a => a && res.set(a, { id: a, kind: 'adopt', special: !!e.special }));
      });
      evs.forEach(e => {
        if (e.type === 'rien' && e.child === child) (e.parents || []).forEach(a => { const r = res.get(a); if (r) r.rien = e.date; });
      });
      return [...res.values()];
    }
    const childIndex = () => state.persons.map(p => p.id);
    function childrenAt(pid, date) {
      const res = [];
      for (const c of childIndex()) {
        if (c === pid) continue;
        const link = parentsAt(c, date).find(x => x.id === pid);
        if (link) res.push({ id: c, link });
      }
      res.sort((x, y) => cmpDate(birthDate(x.id) || '9999', birthDate(y.id) || '9999'));
      return res;
    }
    function renounced(pid, dec) { return !kosekiOnly && evs.some(e => e.type === 'houki' && e.person === pid && e.decedent === dec && !e.via); }
    // 再転相続人としての放棄（via の相続人として dec の相続を放棄）
    function renouncedVia(dec, via) { if (kosekiOnly) return new Set(); return new Set(evs.filter(e => e.type === 'houki' && e.decedent === dec && e.via === via && e.person).map(e => e.person)); }
    function saitenEvents(dec) { if (kosekiOnly) return []; return evs.filter(e => e.type === 'houki' && e.decedent === dec && e.via && e.person); }
    function disqualified(pid, dec) { return evs.find(e => e.type === 'shikkaku' && e.person === pid && e.decedent === dec && (!kosekiOnly || e.kind === '廃除')) || null; }

    return { persons, evs, inkyo, name, birthOf: id => births.get(id), birthDate, death, relDeath, aliveAt, bornBy, spouseAt, partnersEver, parentsAt, parentsEver, childrenAt, isLegit, renounced, renouncedVia, saitenEvents, disqualified, ninchiOf };
  }

  // ===== 遺産ごとの計算 =====
  function computeEstate(state, decId, opts, F, Tover) {
    F = F || makeFacts(state, { kosekiOnly: opts && opts.kosekiOnly });
    opts = opts || {};
    const warnings = [], notes = [];
    // key：相続の識別子（死亡による相続は人物ID、隠居による家督相続は「人物ID@inkyo」）。decId は被相続人の人物ID
    const key = decId;
    const ik = isInkyoKey(key) ? F.inkyo(baseId(key)) : null;
    decId = baseId(key);
    const d = ik ? { date: ik.date, koshu: true, kadokuHeir: ik.kadokuHeir || '', inkyo: true } : F.death(decId);
    let T;
    if (Tover) T = Tover;
    else if (d) T = { date: d.date, time: d.time || null, seq: d.seq || null, open: false };
    else T = { date: opts.baseDate || new Date().toISOString().slice(0, 10), time: null, open: true };
    const per = periodOf(T.date);
    const pk = per.key, pn = PN[pk];
    const involved = new Set([decId]);
    const excluded = []; // {id, reason}
    const basis = [];
    const out = { decId, key, inkyo: !!ik, T, period: per, presumptive: !d, heirs: [], excluded, involved, warnings, notes, basis, order: null, spouseId: null, illegitEqual: null };
    if (isInkyoKey(key) && !ik) { out.presumptive = true; warnings.push(`${F.name(decId)}の隠居が入力されていません。`); return out; }
    if (ik && pn !== 1) { warnings.push(`隠居（${jdate(ik.date)}）は明治民法の制度で、応急措置法の施行（昭和22年5月3日）により家督相続の規定は適用されなくなりました（同法7条1項）。この日付の隠居による家督相続は計算できません。`); return out; }

    if (pn === 0) {
      warnings.push('明治民法施行（明治31年7月16日）前の相続です。本アプリでは計算できません。');
      return out;
    }
    basis.push(BASIS[pk]);
    if (d && d.cause === 'shisso') { notes.push(`失踪宣告（普通失踪）：生死が明らかでなくなった時から7年の期間が満了した時（${jdate(d.date)}）に死亡したものとみなされるので（民法31条）、この日に相続が開始したものとして判定しています。失踪者の生存や異なる時の死亡が証明されて宣告が取り消されたとき（32条）は、判定をやり直してください。`); basis.push('民法30条1項・31条（失踪の宣告とその効力。明治民法30条1項・31条も同じく7年の期間満了時）。'); }
    if (d && d.cause === 'kinan') {
      const old = d.decree && d.decree < '1962-07-01';
      notes.push(old ? `失踪宣告（特別失踪）：昭和37年改正前の宣告なので、危難が去った後3年の期間が満了した時（${jdate(d.date)}）に死亡したものとみなして判定しています（明治民法30条2項・31条）。` : `失踪宣告（特別失踪）：危難が去った時（${jdate(d.date)}）に死亡したものとみなして判定しています（民法30条2項・31条）。` + (d.decree ? '' : '宣告の日が未入力のため、昭和37年改正後の規定によっています（改正前の宣告なら危難が去った後3年の期間満了時）。'));
      basis.push('民法30条2項・31条（昭和37年法律第40号で、期間を3年から1年に、死亡とみなす時を期間満了時から危難が去った時に改正。同法附則：施行前に生じた事項にも適用、ただし従前の民法によって生じた効力を妨げない）。');
    }
    if (d && d.cause === 'nintei') notes.push(`認定死亡：水難・火災その他の事変による死亡について、取調べをした官庁又は公署の死亡の報告（戸籍法89条）に基づいて戸籍に記載された死亡の日（${jdate(d.date)}）を相続開始の日として判定しています。失踪宣告と異なり死亡を「みなす」規定ではないので、生存が判明したときなどは戸籍の記載が訂正されます。`);

    // 嫡出でない子の扱い
    // 平成13年7月1日〜平成25年9月4日開始の相続は、確定的となった法律関係の有無が相続ごとに違うので、被相続人ごとの設定による（既定は同等）
    let halfIllegit = pn <= 4 || (pn === 5 && T.date < '2001-07-01');
    const illegitWindow = pn === 5 && T.date >= '2001-07-01';
    if (illegitWindow) {
      const sel = (opts.illegit2001ByDec || {})[key] || opts.illegit2001 || 'equal';
      halfIllegit = sel === 'half';
      out.illegitEqual = !halfIllegit;
    }
    out.illegitWindow = illegitWindow;
    let illegitSeen = false;
    const halfBlood = pn >= 3;
    const accrueMode = pn <= 3; // 放棄者の相続分は他の相続人に帰属
    const descCheck = pn >= 4;  // 被相続人の直系卑属でない者は代襲しない
    const simulDaishu = pn >= 4; // 「相続の開始以前に死亡」

    const isDisq = pid => F.disqualified(pid, decId);
    const extraRen = opts.extraRen || null; // 再転相続人の全員が放棄した相続人（その相続人の放棄として扱う）
    const isRen = pid => F.renounced(pid, decId) || !!(extraRen && extraRen.has(pid));
    // ---- 明治民法：家督相続（964条1号・970条・974条） ----
    if (pn === 1 && d && d.koshu) {
      out.order = 'kadoku';
      basis.length = 0;
      basis.push(ik ? BASIS.P1I : BASIS.P1K);
      if (ik) {
        notes.push(`隠居による家督相続：${F.name(decId)}は${jdate(ik.date)}に隠居したので、この日に家督相続が開始したものとして判定しています（明治民法964条1号・757条）。隠居者は生存しているので、一覧図の被相続人の欄には死亡の年月日に代えて隠居の年月日を書きます。`);
        warnings.push('隠居者は確定日付のある証書によって財産を留保することができ（明治民法988条）、留保した財産と隠居後に取得した財産は、隠居者の死亡の時に遺産相続により承継されます（992条）。留保の有無を確認してください。');
        warnings.push('隠居には、隠居者が満60年以上で、完全の能力を有する家督相続人が相続の単純承認をすること等の要件があります（明治民法752条。753条〜755条の例外あり）。家督相続人は戸籍の記載で確認してください。');
      }
      const sexOf = id => ((F.persons.get(id) || {}).sex || '');
      const parentMarriageDate = (c) => {
        const ps = F.parentsAt(c, T.date).filter(x => x.kind === 'bio').map(x => x.id);
        if (ps.length < 2) return null;
        const e = F.evs.find(e => e.type === 'marriage' && e.date && ((e.a === ps[0] && e.b === ps[1]) || (e.a === ps[1] && e.b === ps[0])));
        return e ? e.date : null;
      };
      // 970条1項各号の順序キー
      function kadokuKey(k) {
        const link = k.link;
        let cls, deemed = F.birthDate(k.id) || '9999-12-31';
        if (link.kind === 'adopt') { cls = '嫡出子（養子）'; deemed = link.since || deemed; }
        else if (link.legit) {
          cls = '嫡出子';
          const md = parentMarriageDate(k.id);
          if (md && F.birthDate(k.id) && md > F.birthDate(k.id)) { cls = '嫡出子（準正）'; deemed = md; }
        } else {
          const hasFather = F.parentsAt(k.id, T.date).some(x => x.kind === 'bio' && x.id !== F.birthOf(k.id)?.mother);
          cls = hasFather ? '庶子' : '私生子';
        }
        const sx = sexOf(k.id);
        if (!sx) warnings.push(`${F.name(k.id)}の性別が未入力です（970条1項2号の判定に必要）。男として扱っています。`);
        return { k, cls, deemed, key: [cls === '私生子' ? 1 : 0, sx === 'F' ? 1 : 0, cls.startsWith('嫡出') ? 0 : 1, deemed] };
      }
      const cmpKey = (a, b) => { for (let i = 0; i < 4; i++) { if (a.key[i] < b.key[i]) return -1; if (a.key[i] > b.key[i]) return 1; } return 0; };
      const explain = [];
      function pick(pid, path, depth) {
        if (depth > 8) return null;
        const ks = F.childrenAt(pid, T.date).filter(k => F.bornBy(k.id, T)).map(kadokuKey).sort(cmpKey);
        ks.forEach(x => involved.add(x.k.id));
        if (depth === 0 && ks.length) explain.push('順位：' + ks.map(x => `${F.name(x.k.id)}（${sexOf(x.k.id) === 'F' ? '女' : '男'}・${x.cls}${x.deemed && x.cls.match(/養子|準正/) ? '・' + x.deemed + 'に出生とみなす' : ''}）`).join(' ＞ '));
        for (const x of ks) {
          const id = x.k.id;
          const cause = daishuCause(id);
          if (!cause) return { id, path: path.concat([id]) };
          excluded.push({ id, reason: cause === 'disq' ? '相続権喪失（欠格・廃除）' : '家督相続の開始前に死亡（974条により直系卑属が代襲）' });
          const r = pick(id, path.concat([id]), depth + 1);
          if (r) return r;
        }
        return null;
      }
      if (d.kadokuHeir) {
        out.heirs.push({ id: d.kadokuHeir, share: ONE(), kind: 'kadoku', role: '家督相続人', path: [decId, d.kadokuHeir], paths: [[decId, d.kadokuHeir]] });
        involved.add(d.kadokuHeir);
        notes.push('入力された家督相続人を表示しています（指定・選定家督相続人等）。');
      } else {
        const r = pick(decId, [decId], 0);
        if (r) {
          out.heirs.push({ id: r.id, share: ONE(), kind: 'kadoku', role: r.path.length > 2 ? '家督相続人（第一種法定・974条代襲）' : '家督相続人（第一種法定家督相続人）', path: r.path, paths: [r.path] });
          r.path.forEach(x => involved.add(x));
          explain.forEach(x => notes.push(x));
          if (isRen(r.id)) warnings.push('法定家督相続人は相続を放棄できません（明治民法1020条本文）。放棄の事象（再転相続人による放棄を含む）は考慮していません。');
        } else {
          warnings.push('第一種法定家督相続人（直系卑属）がいません。指定家督相続人（979条）、選定家督相続人（982条）、直系尊属（984条）、選定（985条）を戸籍で確認し、' + (ik ? '隠居' : '死亡') + 'の事象で家督相続人を入力してください。なお、応急措置法施行前に開始した家督相続で、新法施行後に旧法によれば家督相続人を選定しなければならない場合は、新法が適用されます（昭和22年法律第222号附則25条2項）。');
        }
      }
      warnings.push('家督相続人となる直系卑属は被相続人の「家族」（同じ家に在る者）に限られます（970条1項）。他家に在る者がいないか、972条（入籍した直系卑属）に当たる者がいないかを戸籍で確認してください。');
      return out;
    }
    if (pn === 1) {
      const ik0 = F.inkyo(decId);
      if (ik0 && ik0.date < T.date) notes.push(`${F.name(decId)}は${jdate(ik0.date)}に隠居しているので、その後の死亡は家族の死亡として遺産相続の規定で計算しています（明治民法992条）。対象は、隠居の際に留保した財産（988条）と隠居後に取得した財産です。隠居による家督相続は、被相続人の選択で「隠居による家督相続」を選ぶと計算できます。`);
      else notes.push('戸主以外の者の死亡として遺産相続の規定で計算しています。被相続人が戸主の場合は、死亡の事象で「戸主（家督相続）」を指定してください。');
    }


    // 代襲事由（死亡・同時死亡・欠格・廃除）
    // noHaijo：兄弟姉妹・甥姪の系統（遺留分がないので廃除の対象とならない）
    const disqWarned = new Set();
    function daishuCause(pid, noHaijo) {
      const r = F.relDeath(pid, T);
      if (r === -1) return 'death';
      if (r === 0) {
        if (simulDaishu) return 'simul';
        warnings.push(`${F.name(pid)}は被相続人と同日に死亡しています（昭和37年改正前は同時死亡の推定規定がなく、「相続の開始前に死亡」を要件としていました）。死亡の先後が分かる場合は時刻か同日の死亡の順番を入力してください。ここでは先に死亡したものとして扱っています。`);
        return 'death';
      }
      const dq = isDisq(pid);
      if (dq) {
        if (dq.kind === '廃除' && noHaijo) {
          if (!disqWarned.has('h' + pid)) { disqWarned.add('h' + pid); warnings.push(`${F.name(pid)}の廃除は考慮していません。廃除できるのは遺留分を有する推定相続人に限られ（民法892条。昭和22年改正後の旧892条、明治民法998条も同じ）、兄弟姉妹及びその代襲者には遺留分がないためです（民法1042条1項。昭和22年改正後・平成30年改正前は1028条）。`); }
          return null;
        }
        if (pn <= 3 && dq.date && dq.date > T.date && !disqWarned.has('t' + pid)) {
          disqWarned.add('t' + pid);
          const law = pn === 1 ? '明治民法995条（家督相続は974条）' : pn === 2 ? '応急措置法7条2項により明治民法995条' : '昭和22年法律第222号による改正後の民法888条';
          warnings.push(`${F.name(pid)}の${dq.kind || '欠格・廃除'}（${dq.date}）は相続開始後の日付です。昭和37年改正前は「相続の開始前に、死亡し、又はその相続権を失つた」場合に代襲するとされていた（${law}）ため、相続開始後に生じた欠格や遺言による廃除（被相続人の死亡の時にさかのぼって効力を生ずる）で代襲するかには疑義があります。昭和37年改正後の887条2項は「相続の開始以前に死亡したとき、又は第891条の規定に該当し、若しくは廃除によって、その相続権を失ったとき」として時期の限定を外しました。ここでは代襲を認めて計算しています。`);
        }
        return 'disq';
      }
      return null;
    }

    // ---- 直系卑属の株分け ----
    // node: 被相続人から見た「相続人となるべき者」。戻り値: [{id, w(Fr), kind, path, ren}]
    function descStart(x, anc, date, depth = 0) {
      // x が anc の直系卑属となった日（最も早い経路）。null=卑属でない
      if (x === anc) return '0000-01-01';
      if (depth > 12) return null;
      let best = null;
      for (const pl of F.parentsAt(x, date)) {
        const s = descStart(pl.id, anc, date, depth + 1);
        if (s === null) continue;
        const st = s > pl.since ? s : pl.since;
        if (best === null || st < best) best = st;
      }
      return best;
    }

    function branchOf(pid, viaPath, gen, chainStartFn, multiGen, kindChild) {
      // pid が相続人となるべき者。生存→本人。死亡等→代襲
      involved.add(pid);
      const path = viaPath.concat([pid]);
      if (isRen(pid) && F.bornBy(pid, T) && F.relDeath(pid, T) === 1) {
        involved.add(pid);
        if (accrueMode) return [{ id: pid, w: ONE(), kind: kindChild(gen), path, ren: true }];
        excluded.push({ id: pid, reason: '相続放棄（初めから相続人とならなかったものとみなす・代襲なし）' });
        return [];
      }
      const cause = daishuCause(pid, ['sibling', 'nephew'].includes(kindChild(gen)));
      if (!cause) {
        if (!F.bornBy(pid, T)) return [];
        return [{ id: pid, w: ONE(), kind: kindChild(gen), path }];
      }
      // 代襲
      if (cause === 'disq') excluded.push({ id: pid, reason: `${isDisq(pid).kind || '欠格・廃除'}により相続権喪失` });
      if (!multiGen && gen >= 1) { if (cause !== 'disq') excluded.push({ id: pid, reason: '相続開始前に死亡（再代襲は認められない時期・順位）' }); return []; }
      if (cause !== 'disq') excluded.push({ id: pid, reason: cause === 'simul' ? '被相続人と同時死亡（代襲原因）' : '相続開始前に死亡（代襲原因）' });
      const kids = F.childrenAt(pid, T.date);
      const subs = [];
      for (const k of kids) {
        if (!F.bornBy(k.id, T)) continue;
        if (descCheck && chainStartFn) {
          const st = chainStartFn(pid);
          if (st !== null && k.link.since < st) {
            excluded.push({ id: k.id, reason: `${F.name(pid)}の子だが、${F.name(pid)}と被相続人との親族関係が生じる前の子のため代襲できない（887条2項ただし書）` });
            involved.add(k.id);
            continue;
          }
        } else if (!descCheck && chainStartFn) {
          const st = chainStartFn(pid);
          if (st !== null && k.link.since < st) warnings.push(`${F.name(k.id)}は${F.name(pid)}と被相続人との親族関係が生じる前の子です。昭和37年改正前の代襲の可否は要検討です（ここでは代襲を認めて計算）。`);
        }
        const r = branchOf(k.id, path, gen + 1, chainStartFn, multiGen, kindChild);
        if (r.length) subs.push({ w: wOf(k.link), list: r });
      }
      return normalizeBranches(subs);
    }
    function wOf(link) { if (link && link.legit === false) illegitSeen = true; return (halfIllegit && link && link.legit === false) ? Fr.of(1) : Fr.of(2); }
    function normalizeBranches(subs) {
      const tot = sumFr(subs.map(s => s.w));
      const res = [];
      subs.forEach(s => {
        const totIn = sumFr(s.list.map(x => x.w));
        s.list.forEach(x => res.push(Object.assign({}, x, { w: s.w.div(tot).mul(x.w.div(totIn)) })));
      });
      return res;
    }

    // 第1順位
    function order1() {
      const kids = F.childrenAt(decId, T.date);
      const subs = [];
      kids.forEach(k => involved.add(k.id));
      for (const k of kids) {
        if (!F.bornBy(k.id, T)) continue;
        const startFn = pid => descStart(pid, decId, T.date);
        const r = branchOf(k.id, [decId], 0, startFn, true, g => g === 0 ? 'child' : 'daishu');
        if (r.length) subs.push({ w: wOf(k.link), list: r });
      }
      return normalizeBranches(subs);
    }
    // 第2順位（直系尊属：親等の近い者）
    function order2() {
      let level = F.parentsAt(decId, T.date).map(p => p.id);
      let deg = 1;
      const seen = new Set();
      while (level.length && deg <= 6) {
        level = level.filter(x => !seen.has(x)); level.forEach(x => seen.add(x));
        level.forEach(x => involved.add(x));
        const elig = [];
        for (const a of level) {
          if (!F.bornBy(a, T) || F.relDeath(a, T) !== 1) continue;
          if (isDisq(a)) { excluded.push({ id: a, reason: '欠格・廃除' }); continue; }
          if (isRen(a)) {
            if (accrueMode) { elig.push({ id: a, ren: true }); continue; }
            excluded.push({ id: a, reason: '相続放棄' }); continue;
          }
          elig.push({ id: a });
        }
        if (elig.some(e => !e.ren) || (accrueMode && elig.length)) {
          const w = Fr.of(1, elig.length);
          return elig.map(e => ({ id: e.id, w, kind: 'ascendant', deg, path: [decId, e.id], ren: !!e.ren }));
        }
        const next = [];
        level.forEach(x => F.parentsAt(x, T.date).forEach(p => next.push(p.id)));
        level = [...new Set(next)]; deg++;
      }
      return [];
    }
    // 第3順位（兄弟姉妹）
    function order3() {
      const myParents = F.parentsAt(decId, T.date);
      const sibs = new Map();
      myParents.forEach(p => {
        involved.add(p.id);
        F.childrenAt(p.id, T.date).forEach(c => {
          if (c.id === decId) return;
          if (!sibs.has(c.id)) sibs.set(c.id, { id: c.id, common: [], links: [] });
          sibs.get(c.id).common.push(p.id);
          sibs.get(c.id).links.push({ mine: p, theirs: c.link });
        });
      });
      const multi = pn === 3 || pn === 4;
      const allowDaishu = pn >= 3;
      const subs = [];
      for (const s of sibs.values()) {
        involved.add(s.id);
        if (!F.bornBy(s.id, T)) continue;
        const full = s.common.length >= 2;
        // 傍系関係が生じた日
        const relStart = s.links.map(l => (l.mine.since > l.theirs.since ? l.mine.since : l.theirs.since)).sort()[0];
        const startFn = pid => { if (pid === s.id) return relStart; const ds = descStart(pid, s.id, T.date); return ds === null ? null : (ds > relStart ? ds : relStart); };
        let list;
        if (!allowDaishu) {
          const cause = daishuCause(s.id, true);
          if (isRen(s.id) && !cause) list = accrueMode ? [{ id: s.id, w: ONE(), kind: 'sibling', path: [decId, s.id], ren: true }] : (excluded.push({ id: s.id, reason: '相続放棄' }), []);
          else if (cause) { excluded.push({ id: s.id, reason: (cause === 'disq' ? `${isDisq(s.id).kind || '欠格'}により相続権喪失` : '相続開始前に死亡') + '（応急措置法下では兄弟姉妹の代襲相続なし）' }); list = []; }
          else list = [{ id: s.id, w: ONE(), kind: 'sibling', path: [decId, s.id] }];
        } else {
          list = branchOf(s.id, [decId], 0, startFn, multi, g => g === 0 ? 'sibling' : 'nephew');
        }
        if (list.length) {
          const w = (halfBlood && !full) ? Fr.of(1) : Fr.of(2);
          list.forEach(x => { x.full = full; });
          subs.push({ w, list });
        }
      }
      return normalizeBranches(subs);
    }

    // 配偶者
    let sp = F.spouseAt(decId, T.date);
    let spouse = null;
    if (sp) {
      involved.add(sp);
      const r = F.relDeath(sp, T);
      if (r !== 1) { excluded.push({ id: sp, reason: r === 0 ? '被相続人と同時死亡' : '被相続人より先に死亡' }); }
      else if (isDisq(sp)) excluded.push({ id: sp, reason: '欠格・廃除' });
      else if (isRen(sp)) { if (accrueMode) spouse = { id: sp, ren: true }; else excluded.push({ id: sp, reason: '相続放棄' }); }
      else spouse = { id: sp };
    }
    out.spouseId = sp;

    // 順位の決定
    const orders = pn === 1 ? ['1', 'S', '2'] : ['1', '2', '3'];
    let blood = [], order = null;
    let spouseOnly = false;
    for (const o of orders) {
      if (o === 'S') { if (spouse) { spouseOnly = true; order = 'S'; } if (spouseOnly) break; continue; }
      const list = o === '1' ? order1() : o === '2' ? order2() : order3();
      const anyLive = list.some(x => !x.ren);
      if (list.length && (anyLive || (accrueMode && (spouse && !spouse.ren && pn !== 1)))) { blood = list; order = Number(o); break; }
      if (list.length && accrueMode && !anyLive) {
        warnings.push(`第${o}順位の相続人全員が相続放棄しています。昭和37年改正前の939条2項の下で、他に共同相続人がいないため次順位に移るものとして計算しています（要検討）。`);
      }
    }
    if (pn === 1 && order === null && spouse) { spouseOnly = true; order = 'S'; }
    out.order = order;

    // 相続分の配分
    let shares = []; // {id, share, kind, path, ren, full, deg}
    if (pn === 1) {
      if (order === 'S') shares.push({ id: spouse.id, share: ONE(), kind: 'spouse', path: [decId, spouse.id], ren: spouse.ren });
      else blood.forEach(x => shares.push(Object.assign({}, x, { share: x.w })));
      if (order === 1 && spouse) excluded.push({ id: spouse.id, reason: '旧民法の遺産相続では直系卑属がいるとき配偶者は相続人とならない' });
    } else {
      if (spouse && order) {
        const s = spouseShare(pk, order);
        shares.push({ id: spouse.id, share: s, kind: 'spouse', path: [decId, spouse.id], ren: spouse.ren });
        blood.forEach(x => shares.push(Object.assign({}, x, { share: ONE().sub(s).mul(x.w) })));
      } else if (spouse) {
        shares.push({ id: spouse.id, share: ONE(), kind: 'spouse', path: [decId, spouse.id], ren: spouse.ren });
        order = out.order = 'S';
      } else {
        blood.forEach(x => shares.push(Object.assign({}, x, { share: x.w })));
      }
    }
    // 昭和37年改正前の放棄：他の相続人の相続分に応じて帰属
    if (accrueMode && shares.some(x => x.ren)) {
      const remain = shares.filter(x => !x.ren);
      const tot = sumFr(remain.map(x => x.share));
      shares.filter(x => x.ren).forEach(x => excluded.push({ id: x.id, reason: `相続放棄（その相続分${x.share.toJa()}は他の相続人の相続分に応じて帰属：昭和37年改正前939条2項）` }));
      if (!tot.isZero()) {
        remain.forEach(x => { x.accrued = true; x.before = x.share; x.share = x.share.div(tot); });
        notes.push((pn <= 2 ? '相続放棄者の相続分を、他の相続人の相続分の割合に応じて帰属させています（明治民法1039条2項。応急措置法期は同法7条2項により遺産相続の規定に従う）。' : '相続放棄者の相続分を、他の相続人の相続分の割合に応じて帰属させています（昭和37年改正前の民法939条2項、最判昭和42年5月30日民集21巻4号988頁）。'));
      }
      shares = remain;
    }
    if (pn === 2 && order === 3) notes.push('応急措置法期は兄弟姉妹の全血・半血の区別なく均等として計算しています（同法8条に区別がなく、明治民法1004条ただし書の区別は直系卑属に限られるため）。');

    // 同一人が複数資格で相続人となる場合（孫養子など）は合算
    const merged = new Map();
    shares.forEach(x => {
      if (merged.has(x.id)) {
        const m = merged.get(x.id); m.share = m.share.add(x.share); m.multi = (m.multi || [m.kind]).concat([x.kind]); m.paths.push(x.path);
      } else merged.set(x.id, Object.assign({}, x, { paths: [x.path] }));
    });
    if ([...merged.values()].some(m => m.multi)) warnings.push('同一人が複数の資格で相続人となっています（例：孫養子）。各資格の相続分を合算しています。');
    if (spouse && [...merged.values()].some(m => m.id === spouse.id && m.kind !== 'spouse')) warnings.push('配偶者が兄弟姉妹等の資格も併有しています。資格の重複の扱いは要確認です。');

    out.heirs = [...merged.values()].map(h => Object.assign(h, { role: roleLabel(h, F, decId, T, halfBlood) }));
    out.illegitRelevant = illegitWindow && illegitSeen;
    if (out.illegitRelevant) {
      basis.push(BASIS.P5X);
      notes.push(halfIllegit
        ? 'この相続（平成13年7月1日〜平成25年9月4日開始）は、設定により嫡出でない子を2分の1として計算しています（遺産分割の審判・協議等により確定的となった法律関係がある場合）。'
        : 'この相続（平成13年7月1日〜平成25年9月4日開始）は、最大決平成25年9月4日の趣旨により嫡出でない子を嫡出子と同等として計算しています。遺産分割の審判・協議等により確定的となった法律関係があるときは、この相続について「2分の1」を選んでください。');
    }
    out.heirs.forEach(h => (h.paths || []).forEach(p => p.forEach(x => involved.add(x))));
    if (!out.heirs.length) warnings.push('相続人が見当たりません（' + (pn === 1 ? '明治民法996条1項により戸主が遺産相続人となります。戸主を確認してください。' : '相続人不存在。相続財産清算人の選任等を検討。') + '）');

    // 認知の時期
    out.heirs.forEach(h => {
      F.ninchiOf(h.id).forEach(n => { if (n.date && n.date > T.date) warnings.push(`${F.name(h.id)}の認知は相続開始後です。遺産分割済みの場合は価額支払請求（910条）の問題となります。`); });
    });
    if (pn === 1 && out.heirs.some(h => h.kind === 'child' || h.kind === 'daishu')) notes.push('旧民法期の非嫡出子（庶子・私生子）の相続分は嫡出子の2分の1として計算しています。');
    return out;
  }

  function roleLabel(h, F, decId, T, halfBlood) {
    const kinds = h.multi || [h.kind];
    const lab = k => {
      if (k === 'spouse') return '配偶者';
      if (k === 'child') return '子';
      if (k === 'daishu') { const g = (h.path || []).length - 2; return g >= 3 ? '再代襲相続人（玄孫以下）' : g === 2 ? '再代襲相続人（曾孫）' : '代襲相続人（孫）'; }
      if (k === 'ascendant') return h.deg === 1 ? '直系尊属（父母）' : h.deg === 2 ? '直系尊属（祖父母）' : `直系尊属（${h.deg}親等）`;
      if (k === 'sibling') return halfBlood ? `兄弟姉妹（${h.full ? '父母の双方を同じくする' : '父母の一方のみを同じくする'}）` : '兄弟姉妹';
      if (k === 'nephew') return (h.path || []).length > 3 ? '代襲相続人（兄弟姉妹の孫以下）' : '代襲相続人（甥姪）';
      if (k === 'kadoku') return '家督相続人';
      return k;
    };
    return [...new Set(kinds.map(lab))].join('・');
  }

  // ===== 具体的事情（遺言・特別受益・寄与分・相続分の譲渡/放棄・遺産分割） =====
  function parseFr(v) {
    if (v == null) return null;
    let s = String(v).trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/／/g, '/');
    if (!s) return null;
    if (s === '全部' || s === '1') return Fr.of(1);
    let m = s.match(/^(\d+)\s*\/\s*(\d+)$/); if (m && +m[2] > 0) return Fr.of(+m[1], +m[2]);
    m = s.match(/^(\d+)\s*分の\s*(\d+)$/); if (m && +m[1] > 0) return Fr.of(+m[2], +m[1]);
    m = s.match(/^\d+$/); if (m) return Fr.of(+s);
    return null;
  }
  function parseYen(v) { const s = String(v == null ? '' : v).replace(/[,，円\s]/g, '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); return /^\d+$/.test(s) ? BigInt(s) : null; }
  function addYears(iso, n) { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y + n, m - 1, d)); if (t.getUTCDate() !== d) t.setUTCDate(0); return t.toISOString().slice(0, 10); }
  const BASIS_LABEL = { heir: '相続人', lapse: '相続人', willO: '遺言による承継者', shiteiD: '指定相続分（遺言・代襲者）', shitei: '指定相続分（遺言）', hokatsu: '包括受遺者（遺言）', joto: '相続分の譲受人', kyogi: '遺産分割協議', chotei: '遺産分割調停', shinpan: '遺産分割審判', gutai: '具体的相続分', other: 'その他' };
  const BASIS_SHARE = { heir: '相続分', lapse: '相続分', willO: '遺言による承継', shiteiD: '指定相続分（代襲）', shitei: '指定相続分', hokatsu: '包括遺贈', joto: '譲り受けた相続分', kyogi: '遺産分割による取得', chotei: '遺産分割による取得', shinpan: '遺産分割による取得', gutai: '具体的相続分', other: '取得割合' };
  const BASIS_DOC = { willO: 'will', shiteiD: 'will', shitei: 'will', hokatsu: 'will', joto: 'joto', kyogi: 'final:kyogi', chotei: 'final:chotei', shinpan: 'final:shinpan', gutai: 'final:gutai' };

  // 具体的事情：ユーザーが入力した取得割合を所与として扱う（計算はしない）
  function applyConcrete(est, adj, F) {
    adj = adj || {};
    const legal = est.heirs;
    const notes = (adj.notes || []).map(x => String(x || '').trim()).filter(Boolean);
    const rows = (adj.items || []).filter(x => x.person);
    const base = { notes, steps: [], warns: [], docs: [] };
    if (!rows.length) return Object.assign(base, { heirs: legal.map(h => Object.assign({}, h, { label: '法定相続分' })), zero: [], changed: false });
    const merged = new Map();
    let bad = false;
    // 遺言者の死亡以前（同時死亡を含む）に死亡した受遺者・相続させるとされた推定相続人
    const predeceased = id => { const d = F.death(id); return !!d && F.relDeath(id, est.T) !== 1; };
    let lapsed = ZERO();
    // 先に死亡した者の代襲者（法定相続で代襲相続人となる者）と、その者の分に対する割合（法定相続分の比）
    function willDaishu(pid) {
      const viaLegal = legal.filter(h => (h.paths || [h.path]).some(p => p && p.includes(pid) && p[p.length - 1] !== pid));
      const tot = viaLegal.reduce((a, h) => a.add(h.share), ZERO());
      return tot.isZero() ? [] : viaLegal.map(h => ({ id: h.id, w: h.share.div(tot), path: h.path }));
    }
    // 遺言の趣旨により先に死亡した者に代わって承継する者（人物に登録された者に限る）に割合を加える
    function toSucc(r, fr, what) {
      if (!r.succ || !F.persons.has(r.succ)) { base.warns.push(`${what}について、承継する者が選ばれていません。承継する者を「人物」に登録してから、この行の「承継者」で選んでください（選ぶまでは、この割合はどの取得者にも加えていません）。`); return; }
      if (predeceased(r.succ)) base.warns.push(`承継者として選ばれた${F.name(r.succ)}も遺言者の死亡以前に死亡しています。`);
      const lg = legal.find(h => h.id === r.succ);
      if (!merged.has(r.succ)) merged.set(r.succ, { id: r.succ, share: ZERO(), bases: [], memos: [], path: lg ? lg.path : null });
      const m = merged.get(r.succ); m.share = m.share.add(fr); m.bases.push('willO'); if (r.memo) m.memos.push(r.memo);
      base.steps.push(`${what}は、${F.name(r.succ)}が承継するものとして加えています。`);
    }
    rows.forEach(r => {
      const fr = parseFr(r.share);
      if (!fr) { bad = true; base.warns.push(`${F.name(r.person)}の割合「${r.share || ''}」を読み取れません（例：1/3、3分の1、全部）。`); return; }
      const basis = r.basis || 'heir';
      // 財産全部を相続させる旨の遺言も相続分の指定（相続分を全部と指定するもの）であり、併せて遺産分割の方法の指定として遺産全部の権利を移転する内容のものとされる（最判平成21年3月24日民集63巻3号427頁）。先死亡には最判平成23年2月22日がそのまま当てはまる。
      // 割合的に相続させる旨の遺言は、遺産分割の方法の指定ではなく相続分の指定と解される（最判平成8年12月17日民集50巻10号2778頁の第一審判決（東京地判平成4年12月24日）。控訴審も是認）。
      // 割合で入力するこのアプリでは、これらを「相続分の指定」の行で扱い、特定の財産の特定財産承継遺言（1014条2項）は注記で扱う。
      if (basis === 'shitei' && predeceased(r.person) && r.daishu === 'other') {
        // 代襲者以外の者に承継させる意思（特段の事情）あり：この行を除き、承継する者の割合は別の行に入力してもらう
        base.steps.push(`${F.name(r.person)}への相続分の指定（${fr.toJa()}）は、指定を受けた推定相続人が遺言者の死亡以前に死亡していますが、遺言者が代襲者以外の者に承継させる意思を有していたとみるべき特段の事情があるとされています（最判平成23年2月22日民集65巻2号699頁参照）。`);
        toSucc(r, fr, `${F.name(r.person)}への相続分の指定（${fr.toJa()}）`);
        base.docs.push('will');
        return;
      }
      if (basis === 'shitei' && predeceased(r.person) && r.daishu === 'yes') {
        // 代襲者その他の者に承継させる意思（特段の事情）あり：代襲者に、代襲相続の割合で承継させる
        const tg = willDaishu(r.person);
        if (!tg.length) { base.warns.push(`${F.name(r.person)}への相続分の指定（${fr.toJa()}）について、代襲者に承継させる意思ありとされていますが、代襲相続人となる者がいません（配偶者・直系尊属には代襲がありません）。承継させる意思の対象を「その他の者」にして、承継者を選んでください。`); return; }
        base.steps.push(`${F.name(r.person)}への相続分の指定（${fr.toJa()}）は、指定を受けた推定相続人が遺言者の死亡以前に死亡していますが、遺言者が代襲者に承継させる意思を有していたとみるべき特段の事情があるとされているので（最判平成23年2月22日民集65巻2号699頁参照）、代襲者 ${tg.map(x => `${F.name(x.id)}（${x.w.toJa()}）`).join('・')} に、代襲相続の割合で承継させています。`);
        tg.forEach(x => {
          if (!merged.has(x.id)) merged.set(x.id, { id: x.id, share: ZERO(), bases: [], memos: [], path: x.path });
          const m = merged.get(x.id); m.share = m.share.add(fr.mul(x.w)); m.bases.push('shiteiD'); if (!m.path) m.path = x.path; if (r.memo) m.memos.push(r.memo);
        });
        base.docs.push('will');
        return;
      }
      // 第三者（相続人でない者）への包括遺贈が放棄された（家庭裁判所に申述した）とき：遺贈は効力を失い、受遺者が受けるべきであったものは相続人に帰属する（986条・990条・995条本文）
      if (basis === 'hokatsu' && (F.persons.get(r.person) || {}).third && F.renounced(r.person, est.decId)) {
        base.steps.push(`${F.name(r.person)}への包括遺贈（${fr.toJa()}）は、受遺者が放棄した（家庭裁判所に申述した）ので効力を失いました。受遺者が受けるべきであったものは相続人に帰属し（民法986条・990条・995条本文）、各相続人の法定相続分の割合で加えています。`);
        lapsed = lapsed.add(fr); base.docs.push('will');
        return;
      }
      if ((basis === 'hokatsu' || basis === 'shitei') && predeceased(r.person)) {
        if (basis === 'shitei' && r.daishu !== 'no') base.warns.push(`${F.name(r.person)}への相続分の指定について、代襲者その他の者に承継させる意思（特段の事情）の有無（及びその対象）が選ばれていません。「なし」として扱っています。`);
        const why = basis === 'hokatsu'
          ? `${F.name(r.person)}への包括遺贈（${fr.toJa()}）は、受遺者が遺言者の死亡以前に死亡しているため効力を生じません（民法994条1項）`
          : (fr.eq(ONE())
            ? `${F.name(r.person)}に財産全部を相続させる旨の遺言（相続分を全部と指定し、遺産分割の方法の指定として遺産全部を承継させるもの）は、相続させるとされた推定相続人が遺言者の死亡以前に死亡しているため、代襲者その他の者に遺産を相続させる旨の意思を有していたとみるべき特段の事情のない限り効力を生じません（最判平成23年2月22日民集65巻2号699頁）`
            : `${F.name(r.person)}への相続分の指定（${fr.toJa()}。割合的に相続させる旨の遺言は、遺産分割の方法の指定ではなく相続分の指定と解されます（最判平成8年12月17日民集50巻10号2778頁の第一審判決（東京地判平成4年12月24日））は、指定を受けた推定相続人が遺言者の死亡以前に死亡しているため、代襲者その他の者に承継させる意思を有していたとみるべき特段の事情のない限り効力を生じないものとして扱っています（最判平成23年2月22日民集65巻2号699頁と同じ扱い）`);
        if (basis === 'shitei' && !fr.eq(ONE())) base.warns.push(`相続分の指定（割合的に相続させる旨の遺言を含む）を受けた推定相続人が先に死亡した場合を直接判断した最高裁判例は見当たりません（最判平成23年2月22日は財産全部を相続させる旨の遺言（遺産分割の方法の指定）の事案）。同判決と同じく扱っているので、要確認です。`);
        if (basis === 'hokatsu' && r.special) { base.steps.push(`${why}が、遺言に別段の意思表示があるとされています（995条ただし書）。`); toSucc(r, fr, `${F.name(r.person)}への包括遺贈（${fr.toJa()}）`); base.docs.push('will'); return; }
        base.steps.push(`${why}。効力を生じない部分は相続人に帰属し（${basis === 'hokatsu' ? '995条本文' : '法定相続による'}）、各相続人の法定相続分の割合で加えています（代襲者は代襲相続人として取得します）。ほかに相続分の指定等があるときは帰属の割合が変わり得るので、確認してください。`);
        lapsed = lapsed.add(fr);
        if (BASIS_DOC[basis]) base.docs.push(BASIS_DOC[basis]);
        return;
      }
      if (BASIS_DOC[basis]) base.docs.push(BASIS_DOC[basis]);
      if (!merged.has(r.person)) merged.set(r.person, { id: r.person, share: ZERO(), bases: [], memos: [] });
      const m = merged.get(r.person); m.share = m.share.add(fr); m.bases.push(basis); if (r.memo) m.memos.push(r.memo);
    });
    if (!bad && !lapsed.isZero()) {
      const tot = legal.reduce((a, h) => a.add(h.share), ZERO());
      if (tot.isZero()) base.warns.push('効力を生じない遺言の部分を帰属させる相続人がいません。');
      else legal.forEach(h => {
        if (!merged.has(h.id)) merged.set(h.id, { id: h.id, share: ZERO(), bases: [], memos: [] });
        const m = merged.get(h.id); m.share = m.share.add(lapsed.mul(h.share).div(tot)); m.bases.push('lapse');
      });
    }
    if (bad) return Object.assign(base, { heirs: legal.map(h => Object.assign({}, h, { label: '法定相続分' })), zero: [], changed: false, warns: base.warns.concat(['入力値に誤りがあるため、法定相続分で表示しています。']) });
    const heirs = [...merged.values()].filter(m => !m.share.isZero()).map(m => {
      const lg = legal.find(h => h.id === m.id);
      const bl = [...new Set(m.bases)];
      const roleParts = [];
      if (lg) roleParts.push(lg.role);
      bl.filter(b => b !== 'heir' && b !== 'lapse' && !(lg && b === 'shiteiD') && !(lg && ['kyogi', 'chotei', 'shinpan', 'gutai'].includes(b))).forEach(b => roleParts.push(BASIS_LABEL[b]));
      if (!lg && bl.every(b => b === 'heir')) base.warns.push(`${F.name(m.id)}は計算上の法定相続人ではありません。根拠（包括受遺者・譲受人等）を確認してください。`);
      if (F.relDeath(m.id, est.T) !== 1 && !(F.persons.get(m.id) || {}).third && !bl.includes('shitei')) base.warns.push(`${F.name(m.id)}は被相続人より前（又は同時）に死亡しています。`);
      return {
        id: m.id, share: m.share, kind: lg ? lg.kind : 'other', heir: !!lg,
        role: roleParts.join('・') || BASIS_LABEL[bl[0]],
        label: bl.length === 1 ? BASIS_SHARE[bl[0]] : (bl.every(b => b === 'heir' || b === 'lapse') ? '相続分' : '取得割合'),
        memo: m.memos.join('、'), paths: lg ? (lg.paths || [lg.path]) : [m.path || [est.decId, m.id]], path: lg ? lg.path : (m.path || [est.decId, m.id]),
      };
    });
    const zero = legal.filter(h => !heirs.some(x => x.id === h.id)).map(h => Object.assign({}, h, { share: ZERO(), label: '取得なし' }));
    const sum = heirs.reduce((a, x) => a.add(x.share), ZERO());
    if (!sum.eq(ONE())) base.warns.push(`入力された割合の合計が${sum.toJa()}です（1になりません）。`);
    base.steps.push('入力された取得割合を所与として表示しています（遺言・遺産分割等から導かれる割合の算定はこのアプリの対象外）。');
    return Object.assign(base, { heirs, zero, changed: true });
  }

  // ===== 数次相続を含む全体計算 =====
  // 再転相続：相続人 V が被相続人 X の相続について承認・放棄をしないで死亡し、V の相続人（再転相続人）が X の相続を放棄した場合
  //  (1) V の相続人全員が放棄 → V は X の相続人とならなかったものとみなす（939条。最判昭和63年6月21日家月41巻9号101頁の事案）
  //  (2) 一部の者だけが放棄 → 放棄した者は V から X の相続人としての地位を承継しなかったものとして、
  //      V が承継する X の相続分を、V の他の相続人にその相続分の割合に応じて帰属させる（要確認の警告を付す）
  function computeAll(state, rootId, opts) {
    opts = opts || {};
    const F = makeFacts(state, { kosekiOnly: opts.kosekiOnly });
    const estates = [];
    const final = new Map(); // id -> {share, routes:[]}
    const cache = new Map();
    function heirsOf(est) { return est.heirs; }
    function rawEst(decId, extra) {
      const est = computeEstate(state, decId, extra && extra.size ? Object.assign({}, opts, { extraRen: extra }) : opts, F);
      decId = est.key; // 以下、状態（具体的事情等）は相続の識別子で引く
      // opts.concrete：全部の相続で具体的事情を考慮。opts.concreteFor：相続（被相続人ID）ごとに具体的事情を考慮するかを指定
      if (opts.concrete === true || (opts.concreteFor && opts.concreteFor[decId])) {
        const c = applyConcrete(est, (state.adjust || {})[decId], F);
        c.heirs.forEach(h => (h.paths || [h.path]).forEach(pp => { if (pp && pp.length > 2) pp.forEach(x => est.involved.add(x)); })); // 遺言で代襲者が承継するときも、被代襲者を経て説明図に載せる
        est.legalHeirs = est.heirs;
        est.concrete = c;
        est.heirs = c.heirs;
      }
      return est;
    }
    function getEst(decId, depth) {
      if (!cache.has(decId)) {
        let est = rawEst(decId);
        const saiten = [];
        if (!est.presumptive && !est.inkyo) {
          // 再転相続人の放棄の整理（全員放棄なら、その相続人の放棄として計算し直す）
          const extra = new Set();
          const evs = F.saitenEvents(decId);
          for (let loop = 0; loop < 5 && evs.length; loop++) {
            let changed = false;
            const vias = [...new Set(evs.map(e => e.via))];
            for (const v of vias) {
              if (extra.has(v)) continue;
              const ren = F.renouncedVia(decId, v);
              const isHeir = est.heirs.some(h => h.id === v) || (est.legalHeirs || []).some(h => h.id === v);
              const vd = F.death(v);
              if (!isHeir || !vd || F.relDeath(v, est.T) !== 1) continue;
              const sub = rawEst(v);
              const subIds = sub.heirs.map(h => h.id);
              if (subIds.length && subIds.every(id => ren.has(id)) && !(est.order === 'kadoku')) { extra.add(v); changed = true; }
            }
            if (!changed) break;
            est = rawEst(decId, extra);
          }
          // 検査と表示用の整理
          const vias = [...new Set(evs.map(e => e.via))];
          for (const v of vias) {
            const ren = [...F.renouncedVia(decId, v)];
            const vd = F.death(v);
            const wasHeir = extra.has(v) || est.heirs.some(h => h.id === v);
            if (!vd || F.relDeath(v, est.T) !== 1) { est.warnings.push(`${F.name(v)}は亡${F.name(decId)}より後に死亡していないため、${ren.map(F.name).join('・')}の「${F.name(v)}の相続人として」の放棄（再転相続）は考慮していません。`); continue; }
            if (!wasHeir) { est.warnings.push(`${F.name(v)}は亡${F.name(decId)}の相続人ではないため、${ren.map(F.name).join('・')}の「${F.name(v)}の相続人として」の放棄（再転相続）は考慮していません。`); continue; }
            if (est.order === 'kadoku') continue;
            const subIds = rawEst(v).heirs.map(h => h.id);
            const valid = ren.filter(id => subIds.includes(id));
            const invalid = ren.filter(id => !subIds.includes(id));
            const renV = invalid.filter(id => F.renounced(id, v)), notHeir = invalid.filter(id => !F.renounced(id, v));
            if (renV.length) est.notes.push(`${renV.map(F.name).join('・')}は亡${F.name(v)}の相続を放棄しているので、亡${F.name(v)}から亡${F.name(decId)}の相続人としての地位を承継しません（亡${F.name(v)}の相続の放棄が先なら、亡${F.name(decId)}の相続について承認又は放棄をすることはできず、亡${F.name(decId)}の相続の放棄が先なら、その放棄の効力は失われません。最判昭和63年6月21日家月41巻9号101頁）。`);
            if (notHeir.length) est.warnings.push(`${notHeir.map(F.name).join('・')}は亡${F.name(v)}の相続人ではないため、亡${F.name(decId)}の相続について亡${F.name(v)}の相続人（再転相続人）として放棄することはできません。この放棄は考慮していません。`);
            if (!valid.length) continue;
            const full = extra.has(v);
            saiten.push({ via: v, persons: valid, full });
            est.involved.add(v); valid.forEach(x => est.involved.add(x));
            est.notes.push(full
              ? `亡${F.name(v)}は亡${F.name(decId)}の相続について承認又は放棄をしないで死亡し、その相続人（再転相続人）${valid.map(F.name).join('・')}の全員が亡${F.name(decId)}の相続を放棄したので、亡${F.name(v)}は亡${F.name(decId)}の相続に関しては初めから相続人とならなかったものとみなして計算しています（民法916条・939条、最判昭和63年6月21日家月41巻9号101頁）。`
              : `亡${F.name(v)}は亡${F.name(decId)}の相続について承認又は放棄をしないで死亡し、その相続人（再転相続人）のうち${valid.map(F.name).join('・')}が亡${F.name(decId)}の相続を放棄したので、亡${F.name(v)}が承継する亡${F.name(decId)}の相続分は、亡${F.name(v)}の他の相続人にその相続分の割合に応じて帰属させています（民法916条・939条）。`);
            if (!full) est.warnings.push(`再転相続人の一部（${valid.map(F.name).join('・')}）だけが亡${F.name(decId)}の相続を放棄しています。再転相続人は死亡した相続人の承認・放棄の選択権を承継し（承継説。最判昭和63年6月21日）、最判令和元年8月9日民集73巻3号293頁は再転相続人の一部が放棄した事案でその者の放棄を有効としていますが、放棄した者の分の帰属先（亡${F.name(v)}の他の相続人か、亡${F.name(decId)}の他の相続人か）を直接判断した最高裁判例は見当たらないため、要確認です。`);
            est.notes.push('再転相続人による放棄は、相続人が相続の承認又は放棄をしないで死亡した場合（民法916条）を前提とします（相続人が自己が相続人となったことを知っていたか否かを問いません）。相続人が既に承認していた（熟慮期間の経過による法定単純承認を含む）ときは、第1次相続の遺産は相続人の遺産の一部となり（数次相続）、再転相続人として放棄することはできません。再転相続人の熟慮期間は、亡くなった相続人が承認又は放棄をしなかった相続における相続人としての地位を、自己が承継した事実を知った時から起算します（最判令和元年8月9日民集73巻3号293頁）。');
            if (full) est.excluded.forEach(x => { if (x.id === v && /放棄/.test(x.reason)) { x.saiten = true; x.reason = x.reason.replace('相続放棄', `相続放棄（再転相続人${valid.map(F.name).join('・')}の全員による放棄）`); } });
          }
          est.notes = [...new Set(est.notes)];
        }
        est.saiten = saiten;
        est.frac = ZERO(); est.depth = depth; est.routes = [];
        est.heirs.forEach(h => { h.portion = ZERO(); });
        cache.set(decId, est); estates.push(est);
      }
      return cache.get(decId);
    }
    function walk(decId, frac, route, depth, skip) {
      const est = getEst(decId, depth);
      est.frac = est.frac.add(frac); est.routes.push(route);
      let list = heirsOf(est), tot = ONE();
      if (skip && skip.size) {
        list = list.filter(h => !skip.has(h.id));
        tot = sumFr(list.map(h => h.share));
        if (tot.isZero()) return;
        est.saitenSkip = (est.saitenSkip || []).concat([{ from: route[route.length - 1], persons: [...skip] }]);
      }
      for (const h of list) {
        const portion = frac.mul(h.share).div(tot);
        h.portion = h.portion.add(portion);
        const hd = F.death(h.id);
        // 取得した後、死亡より前に隠居した相続人：戸主の財産は隠居による家督相続で家督相続人に移る（留保財産を除く）
        const hik = F.inkyo(h.id);
        if (hik && !est.presumptive && hik.date > est.T.date && (!hd || hik.date < hd.date) && F.relDeath(h.id, est.T) === 1 && periodOf(hik.date).key === 'P1' && depth < 10) {
          h.subsequent = true; h.subsequentInkyo = true;
          const sub = getEst(inkyoKey(h.id), depth + 1);
          if (sub.heirs.length) walk(inkyoKey(h.id), portion, route.concat([decId]), depth + 1, null);
          else addFinal(h.id, portion, route.concat([decId]), true);
          continue;
        }
        if (hd && !est.presumptive && F.relDeath(h.id, est.T) === 1 && depth < 10) {
          h.subsequent = true; // 相続開始後に死亡 → 数次相続・再転相続
          const sub = getEst(h.id, depth + 1);
          const st = (est.saiten || []).find(x => x.via === h.id && !x.full);
          if (sub.heirs.length) walk(h.id, portion, route.concat([decId]), depth + 1, st ? new Set(st.persons) : null);
          else addFinal(h.id, portion, route.concat([decId]), true);
        } else {
          addFinal(h.id, portion, route.concat([decId]));
        }
      }
    }
    function addFinal(id, portion, route, noHeir) {
      if (!final.has(id)) final.set(id, { id, share: ZERO(), routes: [], noHeir: false });
      const f = final.get(id); f.share = f.share.add(portion); f.routes.push({ route, portion }); if (noHeir) f.noHeir = true;
    }
    walk(rootId, ONE(), [], 0);
    const total = sumFr([...final.values()].map(f => f.share));
    return { estates, final: [...final.values()], total, F };
  }

  const API = { isInkyoKey, baseId, inkyoKey, Fr, PERIODS, BASIS, deemedDeathDate, DEATH_CAUSE_LABEL, periodOf, makeFacts, computeEstate, computeAll, spouseShare, applyConcrete, parseFr, parseYen };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.SouzokuEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);

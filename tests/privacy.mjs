// 入力を外に出さないための約束（README「入力を外に出さないために」）を機械的に確かめる
//   - index.html の CSP が外部との通信を禁じていること・読み込むのは自分のファイルだけであること
//   - 自前の JS が通信・保存の API を使っていないこと
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
// 読み込む CSS・JS には中身のハッシュ（?v=）を付ける（古いファイルがキャッシュに残らないように。node tools/stamp.mjs で更新）
{ const { hashOf } = await import('../tools/stamp.mjs');
  const refs = [...html.matchAll(/(?:src|href)="((?:css|js)\/[^"?]+\.(?:css|js))(?:\?v=([0-9a-f]*))?"/g)];
  ok(refs.length >= 3, 'CSS・JS の読み込みがある');
  refs.forEach(m => ok(m[2] === hashOf(m[1]), `${m[1]} の ?v= が中身のハッシュと一致（node tools/stamp.mjs を実行）`));
}
const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
for (const d of ["default-src 'self'", "connect-src 'none'", "form-action 'none'", "script-src 'self'", "object-src 'none'", "base-uri 'none'"]) ok(csp.includes(d), 'CSP に ' + d);
ok(!/unsafe-(inline|eval)/.test(csp), 'CSP に unsafe-inline／unsafe-eval が無い');
// 読み込むもの（src・<link href>）は自分のファイルだけ。<a href> は読み込みではない（ライセンス・ソースへのリンク）が、新しいタブで開き、参照元を送らないこと
for (const m of html.matchAll(/(?:\ssrc="([^"]+)"|<link (?![^>]*rel="canonical")[^>]*href="([^"]+)")/g)) { const u = m[1] || m[2]; ok(!/^(https?:)?\/\//.test(u), '外部のファイルを読まない: ' + u); }
for (const m of html.matchAll(/<a ([^>]*)>/g)) if (/href="(https?:)?\/\//.test(m[1])) ok(/target="_blank"/.test(m[1]) && /rel="[^"]*noreferrer/.test(m[1]), '外部へのリンクは新しいタブ・参照元なし: ' + m[1]);
// インラインのスクリプトが無いこと：<script> の開始タグを大文字・小文字を問わずすべて拾い、どれも src で自分のファイルを読むだけで中身が空であること
// （正規表現でタグを除く検査は、<SCRIPT> や属性付きのタグを見逃すため、文字列を小文字にして位置で調べる）
const lower = html.toLowerCase();
let scripts = 0;
for (let i = lower.indexOf('<script'); i !== -1; i = lower.indexOf('<script', i + 1)) {
  const end = lower.indexOf('>', i);
  const close = lower.indexOf('</script', end);
  const tag = html.slice(i, end + 1);
  ok(end !== -1 && /\ssrc="[^"]+"/i.test(tag) && close !== -1 && html.slice(end + 1, close).trim() === '', 'スクリプトは自分のファイルを読むだけ（インラインのスクリプトが無い）: ' + tag);
  scripts++;
}
ok(scripts > 0, '<script> の検査の対象がある');
ok(!/\son[a-z]+\s*=/i.test(html), 'イベントハンドラー属性（onclick= など）が無い');
ok(!/javascript:/i.test(html), 'javascript: の URL が無い');
// CSP の style-src 'self' でインラインのスタイルは効かないため、HTML と画面の JS に style 属性を書かない
ok(!/\sstyle="/i.test(html), 'HTML に style 属性が無い');
ok(!/\sstyle="/.test(fs.readFileSync(path.join(site, 'js/app/main.js'), 'utf8')), '画面の JS が style 属性を作らない');
for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png']) ok(fs.existsSync(path.join(site, f)), 'アイコンがある: ' + f);
// 画面の HTML に入る値の扱い（Code scanning: js/xss-through-dom への対応）
{
  const app = fs.readFileSync(path.join(site, 'js/app/main.js'), 'utf8');
  ok(/state = normalizeState\(s2\)/.test(app), '読み込んだ JSON は検査して作り直してから使う（normalizeState）');
  // 属性値に埋め込む値は esc() を通すか、図の座標などの数値に限る
  const numeric = /^(i|yy|maxX|maxY|PADX|BW|[lnre]\.[a-z0-9]+|[lnr]\.[xy]\d? [-+] (o|\d+)|n\.y - 2|maxY - 22|60 \+ i \* 18|l\.small \? 10 : 10\.5|e\.b \? 13 : 12)$/;
  const bad = [...app.matchAll(/="\$\{([^}]*)\}"/g)].map(m => m[1]).filter(v => !v.startsWith('esc(') && !numeric.test(v));
  ok(bad.length === 0, '属性値に埋め込む値は esc() を通す' + (bad.length ? '（未対応: ' + bad.join(', ') + '）' : ''));
}
// SNS 用のカード（OGP）：画像は自分の公開ページのものだけを指し、そのファイルが site/ にあること
const pagesUrl = 'https://ordinarylawyer.github.io/souzokufig/';
const ogImage = (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
ok(ogImage.startsWith(pagesUrl), 'og:image は自分の公開ページの画像: ' + ogImage);
ok(ogImage.startsWith(pagesUrl) && fs.existsSync(path.join(site, ogImage.slice(pagesUrl.length))), 'og:image のファイルが site/ にある');
ok(/name="twitter:card" content="summary_large_image"/.test(html), 'twitter:card が summary_large_image');
ok(html.includes('<link rel="canonical" href="' + pagesUrl + '">'), 'canonical が公開ページ');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const banned = /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|EventSource|new\s+Worker|\beval\s*\(|new\s+Function|https?:\/\/(?!www\.w3\.org)/;
for (const f of walk(site).filter((f) => f.endsWith('.js') && !f.includes(path.sep + 'vendor' + path.sep))) {
  const src = fs.readFileSync(f, 'utf8');
  const m = src.match(banned);
  ok(!m, path.relative(site, f) + (m ? ' に ' + m[0] : ''));
}
console.log(`privacy: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);

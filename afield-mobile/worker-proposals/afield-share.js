// Afield — 보기 전용 여행 링크 (its own Worker "afield-share", apart from the AI Worker).
// The app sends a cut-down copy of one trip (src/tripShare.ts); a companion opens it in any browser.
// Needs one KV binding: SHARES. No secrets, no other service. Deploy: commit with [deploy-share].
// Routes: GET /health · POST /trips → {id, editKey} · PUT|DELETE /trips/:id (X-Edit-Key) · GET /t/:id (page)
// The link itself is the permission to look: ids are 128 random bits. Changing or removing needs
// the edit key, which only the phone that made the link has (stored here as a hash).

const MAX_BODY = 600_000;
const DAY = 86400;
const KEEP_AFTER_TRIP = 60 * DAY;
const MIN_TTL = 60 * DAY;
const MAX_TTL = 400 * DAY;
const NEW_PER_HOUR = 20;
const ID = /^[A-Za-z0-9_-]{22}$/;

const json = (status, value) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const token = (bytes) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hash = async (v) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, "0")).join("");

// Soft limit per running copy of the Worker; enough to stop a runaway client.
const made = new Map();
function tooMany(ip, now) {
  const recent = (made.get(ip) || []).filter((t) => now - t < 3600_000);
  if (recent.length >= NEW_PER_HOUR) return true;
  if (made.size > 5000) made.clear();
  made.set(ip, [...recent, now]);
  return false;
}

// Only known fields, only text, bounded: whatever is stored can be shown safely.
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object") : []);
const date = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
export function cleanTrip(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !text(raw.name, 80).trim() || !Array.isArray(raw.days)) return undefined;
  return {
    v: 1,
    name: text(raw.name, 80),
    start: date(raw.start),
    end: date(raw.end),
    part: raw.part === true,
    cities: list(raw.cities, 20).map((c) => ({ name: text(c.name, 60), start: date(c.start), end: date(c.end) })),
    days: list(raw.days, 400)
      .filter((d) => date(d.date))
      .map((d) => ({
        date: d.date,
        city: text(d.city, 120),
        items: list(d.items, 100).map((e) => ({
          when: text(e.when, 10), name: text(e.name, 120), map: text(e.map, 300), gid: text(e.gid, 200),
          line: text(e.line, 300), note: text(e.note, 600), must: e.must === true, move: e.move === true,
        })),
      })),
    stays: list(raw.stays, 60).map((s) => ({ name: text(s.name, 120), address: text(s.address, 300), checkIn: text(s.checkIn, 16), checkOut: text(s.checkOut, 16) })),
    flights: list(raw.flights, 40).map((f) => ({ from: text(f.from, 80), to: text(f.to, 80), depart: text(f.depart, 16), arrive: text(f.arrive, 16), flight: text(f.flight, 60) })),
    wish: list(raw.wish, 1000).map((p) => ({ kind: text(p.kind, 20), city: text(p.city, 60), name: text(p.name, 120), map: text(p.map, 300), gid: text(p.gid, 200), note: text(p.note, 600), must: p.must === true })),
  };
}

function ttl(trip, now) {
  const end = Date.parse((trip.end || "") + "T00:00:00Z") / 1000;
  const left = Number.isFinite(end) ? end - now / 1000 + KEEP_AFTER_TRIP : MIN_TTL;
  return Math.round(Math.min(MAX_TTL, Math.max(MIN_TTL, left)));
}
async function readTrip(request) {
  const body = await request.text();
  if (body.length > MAX_BODY) return { error: json(413, { error: "too_large" }) };
  try {
    const trip = cleanTrip(JSON.parse(body));
    if (trip) return { trip };
  } catch {}
  return { error: json(400, { error: "bad_trip" }) };
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const now = Date.now();
    if (pathname === "/health") return json(200, { ok: true, service: "afield-share", storage: !!env.SHARES });
    if (pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
    if (!env.SHARES) return json(503, { error: "no_storage" });

    const page = pathname.match(/^\/t\/([^/]+)\/?$/);
    if (page && (request.method === "GET" || request.method === "HEAD")) {
      const saved = ID.test(page[1]) ? await env.SHARES.get(`t:${page[1]}`, "json") : null;
      return saved ? html(200, tripPage(saved.trip, saved.at)) : html(404, gonePage());
    }

    if (pathname === "/trips" && request.method === "POST") {
      if (tooMany(request.headers.get("CF-Connecting-IP") || "", now)) return json(429, { error: "too_many" });
      const { trip, error } = await readTrip(request);
      if (error) return error;
      const id = token(16), editKey = token(24);
      await env.SHARES.put(`t:${id}`, JSON.stringify({ trip, at: now, key: await hash(editKey) }), { expirationTtl: ttl(trip, now) });
      return json(201, { id, editKey });
    }

    const one = pathname.match(/^\/trips\/([^/]+)$/);
    if (one && (request.method === "PUT" || request.method === "DELETE")) {
      const saved = ID.test(one[1]) ? await env.SHARES.get(`t:${one[1]}`, "json") : null;
      if (!saved) return json(404, { error: "not_found" });
      if (saved.key !== (await hash(request.headers.get("X-Edit-Key") || ""))) return json(403, { error: "wrong_key" });
      if (request.method === "DELETE") {
        await env.SHARES.delete(`t:${one[1]}`);
        return json(200, { ok: true });
      }
      const { trip, error } = await readTrip(request);
      if (error) return error;
      await env.SHARES.put(`t:${one[1]}`, JSON.stringify({ trip, at: now, key: saved.key }), { expirationTtl: ttl(trip, now) });
      return json(200, { ok: true });
    }
    return json(404, { error: "not_found" });
  },
};

// ---- The page. Everything from the trip goes through esc(); links are built here, never taken from it.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const WEEK = "일월화수목금토";
const md = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");
const weekday = (d) => WEEK[new Date(d + "T00:00:00Z").getUTCDay()] || "";
const longDate = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${weekday(d)}요일`;
const stamp = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v || "") ? `${md(v)} (${weekday(v.slice(0, 10))})${v.slice(10)}` : v || "");
// Places in mainland China open in 고덕지도 (Amap), as in the app (src/chinaMaps.ts).
const STREET = /[\u4e00-\u9fff]{1,24}(?:路|街|道|巷)\s*\d+(?:-\d+)?\s*(?:弄(?:\s*\d+(?:-\d+)?\s*号)?|号)/;
const amapWord = (p) => {
  if (/香港|澳门|台湾|日本/.test(p.map)) return "";
  if (/浦东国际机场/.test(p.map)) return "上海浦东国际机场";
  const street = p.map.match(STREET)?.[0].replace(/\s+/g, "");
  if (street) return street;
  return /上海|(?:^|[\s,])중국(?=$|[\s,])|\bShanghai\b.*\bChina\b/i.test(p.map) ? `上海 ${p.name}` : "";
};
const mapUrl = (p) =>
  amapWord(p) ? "https://uri.amap.com/search?keyword=" + encodeURIComponent(amapWord(p)) + "&src=afield&callnative=1" :
  "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(p.map) + (p.gid ? "&query_place_id=" + encodeURIComponent(p.gid) : "");
const mapLink = (p) => (p.map ? `<a class="map" href="${esc(mapUrl(p))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.name)} 지도에서 보기">지도</a>` : "");
const must = (p) => (p.must ? `<span class="must">꼭 가기</span>` : "");

function html(status, { body, title, description, script }) {
  const nonce = token(12);
  return new Response(
    `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="robots" content="noindex,nofollow">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<style nonce="${nonce}">${CSS}</style></head><body>${body}${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}

const gonePage = () => ({
  title: "볼 수 없는 링크예요",
  description: "여행 일정 링크",
  body: `<main class="gone"><h1>이 링크는 볼 수 없어요</h1><p>보낸 사람이 링크를 껐거나 기간이 지났어요. 새 링크를 보내 달라고 해 주세요.</p></main>`,
});

function daySection(d, n) {
  const under = [n && `${n}일째`, d.city && esc(d.city)].filter(Boolean).join(" · ");
  let i = 0;
  const rows = d.items.map((e) => {
    const mark = e.move ? `<span class="num dot"></span>` : `<span class="num">${++i}</span>`;
    return `<li>${mark}<div class="what">${e.when ? `<span class="when">${esc(e.when)}</span>` : ""}<h3>${esc(e.name)}${must(e)}</h3>${
      e.line ? `<p>${esc(e.line)}</p>` : ""}${e.note ? `<p class="note">${esc(e.note)}</p>` : ""}</div>${mapLink(e)}</li>`;
  });
  return `<section class="day" id="d${esc(d.date)}" data-date="${esc(d.date)}"><h2>${longDate(d.date)}${under ? `<small>${under}</small>` : ""}</h2>${
    rows.length ? `<ol>${rows.join("")}</ol>` : `<p class="empty">아직 정한 일정이 없어요</p>`}</section>`;
}
function wishPanel(wish) {
  const cities = [...new Set(wish.map((p) => p.city))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1));
  return cities
    .map((city) => {
      const here = wish.filter((p) => p.city === city);
      const kinds = [...new Set(here.map((p) => p.kind))];
      return `${cities.length > 1 ? `<h2>${esc(city || "도시 미정")}<small>${here.length}곳</small></h2>` : ""}${kinds
        .map((k) => {
          const of = here.filter((p) => p.kind === k);
          return `<h4>${esc(k)} ${of.length}</h4><ul>${of
            .map((p) => `<li><div class="what"><h3>${esc(p.name)}${must(p)}</h3>${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}</div>${mapLink(p)}</li>`)
            .join("")}</ul>`;
        })
        .join("")}`;
    })
    .join("");
}
function movePanel(t) {
  const flights = t.flights.map(
    (f) => `<li><div class="what"><h3>${esc([f.from, f.to].filter(Boolean).join(" → ") || f.flight || "항공편")}</h3>${
      f.depart ? `<p>출발 ${esc(stamp(f.depart))}</p>` : ""}${f.arrive ? `<p>도착 ${esc(stamp(f.arrive))}</p>` : ""}${f.flight && (f.from || f.to) ? `<p>${esc(f.flight)}</p>` : ""}</div></li>`,
  );
  const stays = t.stays.map(
    (s) => `<li><div class="what"><h3>${esc(s.name)}</h3>${s.address && s.address !== s.name ? `<p>${esc(s.address)}</p>` : ""}<p>체크인 ${esc(stamp(s.checkIn))}</p><p>체크아웃 ${esc(stamp(s.checkOut))}</p></div>${mapLink({ name: s.name, map: s.address })}</li>`,
  );
  return (stays.length ? `<h2>숙소</h2><ul>${stays.join("")}</ul>` : "") + (flights.length ? `<h2>항공편</h2><ul>${flights.join("")}</ul>` : "");
}

export function tripPage(t, at) {
  // Some days only: no "3일째" (it would count from the wrong day), and gaps are said out loud.
  const span = Math.round((Date.parse(t.end) - Date.parse(t.start)) / 86400000) + 1;
  const gaps = t.part && t.days.length < span ? ` 중 ${t.days.length}일` : "";
  const range = `${t.start.replaceAll("-", ".")} – ${t.end.slice(0, 4) === t.start.slice(0, 4) ? t.end.slice(5).replace("-", ".") : t.end.replaceAll("-", ".")}`;
  const dates = !t.start ? "날짜 미정" : t.part && t.start === t.end ? t.start.replaceAll("-", ".") : range + gaps;
  const cities = [...new Set(t.cities.map((c) => c.name).filter(Boolean))].join(" · ");
  const extra = movePanel(t);
  const tabs = [
    ["plan", "일정", t.days.length ? t.days.map((d, i) => daySection(d, t.part ? 0 : i + 1)).join("") : `<p class="empty">아직 정한 일정이 없어요</p>`],
    ...(extra ? [["move", [t.stays.length && "숙소", t.flights.length && "항공"].filter(Boolean).join("·"), extra]] : []),
    ...(t.wish.length ? [["wish", "가고 싶은 곳", wishPanel(t.wish)]] : []),
  ];
  const chips = t.days.length > 1
    ? `<nav class="dates" aria-label="날짜">${t.days.map((d) => `<a href="#d${esc(d.date)}" data-date="${esc(d.date)}"><b>${md(d.date)}</b>${weekday(d.date)}</a>`).join("")}</nav>`
    : "";
  return {
    title: `${t.name} 여행 일정`,
    description: [dates, cities].filter(Boolean).join(" · "),
    body: `<header><h1>${esc(t.name)}</h1><p>${esc(dates)}</p>${cities && cities !== t.name ? `<p>${esc(cities)}</p>` : ""}</header>
<div class="bar">${tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([id, label], i) => `<button role="tab" id="tab-${id}" aria-controls="${id}" aria-selected="${i === 0}">${label}</button>`).join("")}</div>` : ""}${chips}</div>
<main>${tabs.map(([id, , content]) => `<div role="tabpanel" id="${id}" aria-labelledby="tab-${id}">${content}</div>`).join("")}</main>
<footer>보기 전용이에요. 일정이 바뀌면 이 링크에도 반영돼요.<br>마지막 반영 <time datetime="${new Date(at).toISOString()}">${esc(new Date(at).toISOString().slice(0, 10))}</time></footer>`,
    script: SCRIPT,
  };
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html{scroll-padding-top:var(--bar,130px);-webkit-text-size-adjust:100%}
body{font:17px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",Roboto,sans-serif;color:#161616;background:#FAFAFA;word-break:keep-all;overflow-wrap:anywhere}
header,main,footer,.bar{padding-left:max(20px,calc(50vw - 320px));padding-right:max(20px,calc(50vw - 320px))}
header{padding-top:32px;padding-bottom:16px}
h1{font-size:30px;line-height:1.25;font-weight:800;letter-spacing:-.6px;margin-bottom:6px}
header p{color:#595959}
.bar{position:sticky;top:0;z-index:2;background:#FAFAFA;border-bottom:1px solid #E5E5E5}
.tabs{display:flex;gap:24px}
.tabs button{appearance:none;background:none;border:0;border-bottom:3px solid transparent;font:inherit;font-weight:600;color:#595959;min-height:48px}
.tabs button[aria-selected=true]{color:#161616;font-weight:800;border-color:#161616}
.dates{display:flex;gap:8px;overflow-x:auto;padding:10px 20px;margin:0 -20px;scrollbar-width:none}
.dates::-webkit-scrollbar{display:none}
.dates a{flex:none;min-width:56px;min-height:52px;padding:4px 8px;border:1px solid #E5E5E5;border-radius:12px;background:#fff;color:#595959;text-decoration:none;text-align:center;font-size:16px;line-height:22px}
.dates b{display:block;color:#161616}
.dates a[aria-current]{background:#FEF9DC;border-color:#161616;color:#161616}
main h2{font-size:22px;line-height:1.35;font-weight:800;letter-spacing:-.4px;padding-top:28px;margin-bottom:6px}
main h2 small{display:block;font-size:16px;font-weight:400;letter-spacing:0;color:#595959}
main h4{font-size:16px;color:#595959;margin-top:20px}
ol,ul{list-style:none}
li{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-bottom:1px solid #E5E5E5}
.num{flex:none;width:26px;height:26px;margin-top:1px;border-radius:13px;background:#161616;color:#fff;font-size:16px;line-height:26px;font-weight:700;text-align:center}
.num.dot{background:none;position:relative}
.num.dot:after{content:"";position:absolute;left:8px;top:8px;width:10px;height:10px;border-radius:5px;background:#BDBDBD}
.what{flex:1;min-width:0}
.when{font-size:16px;font-weight:600;color:#595959}
h3{font-size:18px;line-height:1.4;font-weight:700}
.what p{font-size:16px;color:#595959}
.what .note{color:#161616;white-space:pre-line}
.must{display:inline-block;margin-left:8px;font-size:16px;font-weight:600;color:#595959}
.map{flex:none;min-width:56px;min-height:44px;padding:0 14px;border:1px solid #E5E5E5;border-radius:10px;background:#fff;color:#161616;font-size:16px;font-weight:600;line-height:42px;text-align:center;text-decoration:none}
.empty{padding:14px 0;color:#595959}
footer{padding-top:36px;padding-bottom:max(36px,env(safe-area-inset-bottom));font-size:16px;color:#6B6B6B}
.gone{padding-top:30vh}
.gone p{color:#595959}
[hidden]{display:none!important}
:focus-visible{outline:2px solid #161616;outline-offset:2px}`;

// Without this script everything is simply one long page.
const SCRIPT = `
(function(){
var $=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
var bar=document.querySelector('.bar'),dates=document.querySelector('.dates'),tabs=$('[role=tab]');
function size(){document.documentElement.style.setProperty('--bar',bar.offsetHeight+'px')}
function show(id){tabs.forEach(function(t){t.setAttribute('aria-selected',t.id==='tab-'+id)});
$('[role=tabpanel]').forEach(function(p){p.hidden=p.id!==id});if(dates)dates.hidden=id!=='plan';size()}
tabs.forEach(function(t){t.addEventListener('click',function(){show(t.id.slice(4));var y=document.querySelector('header').offsetHeight;if(window.scrollY>y)window.scrollTo(0,y)})});
if(tabs.length)show('plan');else size();
var n=new Date(),p=function(v){return(v<10?'0':'')+v},today=n.getFullYear()+'-'+p(n.getMonth()+1)+'-'+p(n.getDate());
var days=$('.day'),chips=$('.dates a'),now='';
function mark(d){if(d===now)return;now=d;chips.forEach(function(c){if(c.dataset.date===d){c.setAttribute('aria-current','date');
dates.scrollLeft=c.offsetLeft-dates.offsetLeft-(dates.clientWidth-c.offsetWidth)/2}else c.removeAttribute('aria-current')})}
function follow(){if(!dates||dates.hidden||!days.length)return;var at=days[0];days.forEach(function(d){if(d.getBoundingClientRect().top<=bar.offsetHeight+40)at=d});
if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2&&window.scrollY>0&&location.hash){var h=document.getElementById(location.hash.slice(1));if(h&&h.getBoundingClientRect().top<window.innerHeight)at=h}
mark(at.dataset.date)}
chips.forEach(function(c){if(c.dataset.date===today)c.lastChild.textContent='오늘'});
addEventListener('scroll',follow,{passive:true});addEventListener('resize',function(){size();follow()});
var here=document.getElementById('d'+today);if(here&&!location.hash&&here!==days[0])here.scrollIntoView();follow();
var t=document.querySelector('time');if(t)t.textContent=new Date(t.dateTime).toLocaleString('ko-KR',{month:'long',day:'numeric',hour:'numeric',minute:'2-digit'});
})();`;

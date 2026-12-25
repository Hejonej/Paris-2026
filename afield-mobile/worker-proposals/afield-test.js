// Afield 지인 테스트 (its own Worker "afield-test"): the web build of the app + a guarded door to the AI/map Workers.
// The two existing Workers are only called, never changed. Deploy: commit with [deploy-test].
// - /api/<service>/<path>: needs an invite code; every call is counted per person BEFORE it is sent on,
//   in one Durable Object, so parallel requests cannot slip past a limit.
// - /api/feedback: a friend's comment. /results: usage and comments, for the owner only.
// Only hashes of the codes are here, because this repository is public.

const PEOPLE = {
  "2b80e0d14df02bf427af4e42c8cf5039225c5196edd136568d693f170a9df992": "지인 1",
  "9b6a9413a7b1daed3ef0d026b602cd014e366db753dfbc0f989fe75aab4601d1": "지인 2",
  "8db8f3f6c4c04c01064112c4440267a8a2bd08d7aefcf35a71e38645b5fd0af8": "지인 3",
  "af0961a38a4aff68f05e555bec67de669ffdbe9d351935c7a67c803fa633022f": "나",
};
const RESULTS_HASH = "4f8c4056370b546b42fa9de8729991aa70b878fbb6f0a34859e3641b0471d52c";

// Per person, for the whole test (never refilled). label = what the results page shows.
const LIMITS = {
  plan: { max: 8, label: "AI 일정 요청" },
  chat: { max: 15, label: "대화로 고치기" },
  read: { max: 15, label: "게시물·캡처 읽기" },
  match: { max: 60, label: "주소 찾기" },
  route: { max: 700, label: "이동 시간 칸" },
  address: { max: 300, label: "지도 위치" },
  photo: { max: 100, label: "구글 사진" },
  hours: { max: 80, label: "영업시간" },
};
const MAX_BODY = 30_000_000;
const READS = ["/extract-places", "/extract-flights", "/extract-products", "/read-post"];

const json = (status, value) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const hash = async (v) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const count = (v) => (Array.isArray(v) ? v.length : 0);

/** What one request uses up: [limit name, amount], or undefined when the path is not one the app calls. */
function costOf(service, path, body) {
  if (service === "travel-ai") {
    if (path === "/plan") return ["plan", 1];
    if (path === "/places-match") return ["match", 1];
    return undefined;
  }
  if (service !== "claude-ai") return undefined;
  if (READS.includes(path)) return ["read", 1];
  if (path === "/chat") return ["chat", 1];
  if (path === "/photos") return ["photo", Math.max(1, count(body?.places))];
  if (path === "/hours") return ["hours", Math.max(1, count(body?.places))];
  if (path === "/routes") {
    if (body?.kind === "locate") return ["address", Math.max(1, count(body.addresses))];
    if (body?.kind === "place-search") return ["address", 1];
    if (body?.kind === "leg") return ["route", 1];
    // Google bills every from-to pair, for every way of travelling.
    return ["route", Math.max(1, count(body?.addresses) ** 2 * Math.max(1, count(body?.modes)))];
  }
  return undefined;
}

export class Meter {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS used (person TEXT, kind TEXT, n INTEGER, PRIMARY KEY (person, kind))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS comments (at TEXT, person TEXT, screen TEXT, body TEXT)");
  }
  async fetch(request) {
    const { act, person, kind, n, screen, body } = await request.json();
    if (act === "take") {
      const used = this.sql.exec("SELECT n FROM used WHERE person = ? AND kind = ?", person, kind).toArray()[0]?.n || 0;
      if (used + n > LIMITS[kind].max) return json(200, { ok: false });
      this.sql.exec("INSERT INTO used VALUES (?, ?, ?) ON CONFLICT (person, kind) DO UPDATE SET n = n + excluded.n", person, kind, n);
      return json(200, { ok: true });
    }
    if (act === "comment") {
      const total = this.sql.exec("SELECT COUNT(*) AS n FROM comments WHERE person = ?", person).toArray()[0].n;
      if (total >= 200) return json(200, { ok: false });
      this.sql.exec("INSERT INTO comments VALUES (?, ?, ?, ?)", new Date().toISOString(), person, screen, body);
      return json(200, { ok: true });
    }
    return json(200, {
      used: this.sql.exec("SELECT * FROM used").toArray(),
      comments: this.sql.exec("SELECT * FROM comments ORDER BY at DESC").toArray(),
    });
  }
}
const meter = async (env, message) =>
  (await env.METER.get(env.METER.idFromName("all")).fetch("https://meter/", { method: "POST", body: JSON.stringify(message) })).json();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function resultsPage({ used, comments }) {
  const rows = Object.values(PEOPLE).map((p) => {
    const cells = Object.entries(LIMITS).map(([k, l]) => `<li><span>${l.label}</span><b>${used.find((u) => u.person === p && u.kind === k)?.n || 0} / ${l.max}</b></li>`);
    return `<section><h2>${esc(p)}</h2><ul>${cells.join("")}</ul></section>`;
  });
  const said = comments.map((c) => `<article><p>${esc(c.body)}</p><small>${esc(c.person)} · ${esc(new Date(Date.parse(c.at) + 9 * 3600000).toISOString().slice(5, 16).replace("T", " "))} (한국 시각) · ${esc(c.screen)}</small></article>`);
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Afield 테스트 결과</title>
<style>body{margin:0 auto;max-width:640px;padding:24px 16px 64px;font:17px/1.5 -apple-system,sans-serif;background:#FAFAFA;color:#161616}h1{font-size:26px}h2{font-size:20px;margin:0 0 8px}section,article{background:#fff;border:1px solid #EEE;border-radius:22px;padding:16px;margin:12px 0}ul{list-style:none;margin:0;padding:0}li{display:flex;justify-content:space-between;padding:4px 0}article p{margin:0 0 8px;white-space:pre-wrap;overflow-wrap:anywhere}small{font-size:15px;color:#595959}</style>
<h1>받은 의견 ${comments.length}개</h1>${said.join("") || "<p>아직 없어요.</p>"}<h1>사용량</h1>${rows.join("")}</html>`;
}

async function api(request, env, url) {
  const person = PEOPLE[await hash(request.headers.get("X-Afield-Code") || "")];
  if (!person) return json(401, { error: "invite", message: "초대 링크로 다시 열어 주세요." });
  if (url.pathname === "/api/me") return json(200, { person });
  // 보기 전용 링크: that Worker has its own limits, so the request only passes through.
  const share = url.pathname.match(/^\/api\/share(\/trips(?:\/[A-Za-z0-9_-]{22})?)$/);
  if (share && ["POST", "PUT", "DELETE"].includes(request.method)) {
    const headers = new Headers({ "Content-Type": "application/json", "X-Edit-Key": request.headers.get("X-Edit-Key") || "" });
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) headers.set("CF-Connecting-IP", ip);
    return env.SHARE.fetch("https://afield" + share[1], { method: request.method, headers, body: request.method === "DELETE" ? undefined : await request.text() });
  }
  if (request.method !== "POST") return json(405, { error: "method" });
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return json(413, { error: "too_large", message: "보내는 내용이 너무 커요." });
  const raw = await request.text();
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "bad_json", message: "요청을 읽지 못했어요." });
  }
  if (url.pathname === "/api/feedback") {
    const text = typeof body?.text === "string" ? body.text.trim().slice(0, 2000) : "";
    if (!text) return json(400, { error: "empty" });
    const saved = await meter(env, { act: "comment", person, screen: String(body.screen || "").slice(0, 120), body: text });
    return json(saved.ok ? 200 : 429, saved);
  }
  const [, , service, ...rest] = url.pathname.split("/");
  const path = "/" + rest.join("/");
  const cost = costOf(service, path, body);
  if (!cost) return json(404, { error: "not_found" });
  const taken = await meter(env, { act: "take", person, kind: cost[0], n: cost[1] });
  if (!taken.ok)
    return json(429, { error: "test_limit", message: `테스트에서 쓸 수 있는 '${LIMITS[cost[0]].label}'을(를) 다 썼어요.` });
  // Counted even when the call then fails: a failed AI answer can cost money too.
  const target = service === "travel-ai" ? env.TRAVEL_AI : env.CLAUDE_AI;
  return target.fetch("https://afield" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: raw });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return api(request, env, url);
    if (url.pathname === "/results") {
      if ((await hash(url.searchParams.get("key") || "")) !== RESULTS_HASH) return new Response("Not found", { status: 404 });
      return new Response(resultsPage(await meter(env, { act: "read" })), {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" },
      });
    }
    return env.ASSETS.fetch(request);
  },
};

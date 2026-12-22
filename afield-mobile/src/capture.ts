import { extractCandidates, guessCategory, instagramUrl, stableId } from "./instagram";
import type {
  Trip,
  InspirationPost,
  ExtractedCandidate,
  SourcePlatform,
  CaptureMedia,
  CaptureSource,
} from "./data";

// Screenshots and screen recordings from any platform become an InspirationPost with `capture`.
// Extracted names stay "확인 필요" candidates on the post: nothing here touches importedPlaces or days.

export const platforms: { id: SourcePlatform; label: string }[] = [
  { id: "xiaohongshu", label: "샤오홍슈" },
  { id: "instagram", label: "Instagram" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok·더우인" },
  { id: "web", label: "블로그·웹" },
  { id: "other", label: "기타" },
];
export function platformOf(post: InspirationPost): SourcePlatform {
  return post.platform || "instagram";
}
export function platformLabel(p?: SourcePlatform): string {
  return platforms.find((x) => x.id === (p || "instagram"))?.label || "기타";
}

export const placeKey = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

// Any http(s) link the user pasted as the original. Instagram links are canonicalized.
export function sourceLink(v: unknown): string {
  if (typeof v !== "string") return "";
  const raw = v.trim();
  if (!raw || raw.length > 2000) return "";
  const ig = instagramUrl(raw);
  if (ig) return ig;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    if (!["http:", "https:"].includes(u.protocol) || !u.hostname.includes("."))
      return "";
    return u.toString();
  } catch {
    return "";
  }
}
// The link to open for "원본 보기", for both exported Instagram posts and captures.
export function postLink(post: InspirationPost): string {
  return platformOf(post) === "instagram" && !post.capture
    ? instagramUrl(post.url)
    : sourceLink(post.url);
}

// Frame sampling for screen recordings. Text overlays in reels/xiaohongshu videos usually stay
// on screen for 1–3s, so sample every 1.5s, starting just after the first frame, capped so a
// long recording is spread evenly instead of only covering its start.
export function frameTimes(
  durationMs: number,
  { intervalMs, maxFrames = 24 }: { intervalMs?: number; maxFrames?: number } = {},
): number[] {
  // Swiping through a carousel shows each slide for about a second, so a short recording is sampled
  // more densely (up to every 0.7s); a long one as before.
  intervalMs ??= Math.min(1500, Math.max(700, durationMs / maxFrames || 0));
  if (!Number.isFinite(durationMs) || durationMs <= 0) return [0];
  const end = Math.max(0, durationMs - 200);
  const times: number[] = [];
  for (let t = Math.min(300, end); t <= end; t += intervalMs) times.push(Math.round(t));
  if (times.length <= maxFrames) return times;
  const start = Math.min(300, end);
  const step = (end - start) / (maxFrames - 1);
  return Array.from({ length: maxFrames }, (_, i) => Math.round(start + i * step));
}

export type CaptureInput = {
  platform: SourcePlatform;
  link: string;
  title: string;
  note: string;
  pastedText: string;
  kind: CaptureSource["kind"];
  media: CaptureMedia[];
  videoDurationMs?: number;
  now: string;
};
export function captureError(input: CaptureInput): string {
  if (!input.media.length && !input.pastedText.trim())
    return "스크린샷이나 화면 녹화를 선택하거나 글자를 붙여 넣어 주세요.";
  if (input.media.length > 40) return "한 번에 40장까지 저장할 수 있어요.";
  if (input.media.some((m) => !/^file:\/\//.test(m.uri)))
    return "이미지를 앱에 저장하지 못했어요. 다시 선택해 주세요.";
  if (input.link.trim() && !sourceLink(input.link))
    return "원본 링크 형식을 확인해 주세요. 비워 둬도 저장돼요.";
  if (input.note.length > 2000 || input.pastedText.length > 20000 || input.title.length > 200)
    return "메모나 붙여 넣은 글이 너무 길어요.";
  return "";
}
export function createCapturePost(input: CaptureInput): InspirationPost {
  const link = sourceLink(input.link);
  const caption = input.pastedText.trim();
  const label = platformLabel(input.platform);
  const seed = [input.now, input.platform, link, ...input.media.map((m) => m.uri)].join("|");
  const name =
    input.title.trim() ||
    caption.split("\n").find((l) => l.trim())?.trim().slice(0, 80) ||
    `${label} ${input.kind === "screen_recording" ? "화면 녹화" : `스크린샷 ${input.media.length}장`}`;
  return {
    id: "cap-" + stableId(seed),
    name: name.slice(0, 200),
    url: link,
    caption,
    owner: "",
    username: "",
    collection: label + (input.kind === "screen_recording" ? " · 화면 녹화" : " · 스크린샷"),
    category: guessCategory(name + " " + caption + " " + input.note),
    // Pasted text uses the same local caption parser as Instagram exports; screen text comes later.
    candidates: extractCandidates(caption),
    platform: input.platform,
    capture: {
      kind: input.kind,
      media: input.media,
      note: input.note.trim(),
      createdAt: input.now,
      videoDurationMs: input.videoDurationMs,
      extraction: { status: "not_requested" },
    },
  };
}
export function addCapturePost(trips: Trip[], tripId: string, post: InspirationPost) {
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return { trips, ok: false, message: "여행을 찾을 수 없어요." };
  if (trip.inspirations?.some((p) => p.id === post.id))
    return { trips, ok: false, message: "이미 저장한 캡처예요." };
  return {
    ok: true,
    message: "원본을 저장했어요.",
    trips: trips.map((t) =>
      t.id === tripId ? { ...t, inspirations: [...(t.inspirations || []), post] } : t,
    ),
  };
}

// --- Extraction service contract (server: POST /extract-places) ---
export type ExtractImage = { id: string; mediaType: "image/jpeg"; data: string; frameAtMs?: number };
export function buildExtractPayload(trip: Pick<Trip, "city" | "country">, post: InspirationPost, images: ExtractImage[]) {
  return {
    mode: "screen_place_candidates",
    trip: { city: trip.city, country: trip.country || "" },
    source: {
      platform: platformOf(post),
      kind: post.capture?.kind || "screenshots",
      // The user's own words help disambiguate ("상하이 와이탄 근처 카페") but are untrusted data.
      note: (post.capture?.note || "").slice(0, 1000),
    },
    images: images.slice(0, 24),
  };
}
export type ExtractionResult = { candidates: ExtractedCandidate[]; screenText: string };
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
// Validates whatever the service returned. Unknown fields are dropped; nothing is trusted as a place.
export function normalizeExtraction(raw: unknown, mediaIds: string[]): ExtractionResult {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rows = Array.isArray(data.candidates) ? data.candidates.slice(0, 40) : [];
  const out: ExtractedCandidate[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = clip(r.name, 90).replace(/\s+/g, " ");
    const k = placeKey(name);
    if (k.length < 2 || seen.has(k)) continue;
    seen.add(k);
    const confidence = ["high", "medium", "low"].includes(r.confidence as string)
      ? (r.confidence as ExtractedCandidate["confidence"])
      : "low";
    const ids = Array.isArray(r.imageIds)
      ? r.imageIds.filter((x): x is string => typeof x === "string" && mediaIds.includes(x))
      : [];
    out.push({
      id: "candidate-" + stableId(k),
      name,
      kind: "screen",
      confidence,
      evidence: clip(r.evidence, 200) || undefined,
      description: clip(r.description, 500) || undefined,
      mediaIds: ids.length ? [...new Set(ids)].slice(0, 10) : undefined,
    });
  }
  return { candidates: out, screenText: clip(data.screenText, 20000) };
}
// "#tag" list images (a hashtag line per place, its description on the next line):
// each tag becomes a place candidate and the line(s) under it its description. Works on the
// screen text alone, so it also helps when the extraction service skipped hashtags.
const TAG_WORDS = new Set(
  ("a an and at by de du in la le of on the to bar bars bay beach bakery bistro brewery cafe cafes coffee " +
    "deli dining eatery espresso food garden gardens grill hall harbour harbor hotel house inn kitchen " +
    "lane market museum noodle noodles oyster park pasta pizza pub restaurant rooftop room sandwich " +
    "shop square st station street sushi tavern tea terrace wine wines club gallery tower point " +
    "smalls sails lavender chubby cheeks paddington surry hills bondi manly newtown darlinghurst " +
    "chippendale redfern sydney melbourne fitzroy collingwood carlton richmond shanghai copains " +
    "nomad golden age little big old new blue red black white green").split(" "),
);
function splitTag(tag: string) {
  const t = tag.toLowerCase();
  if (/[A-Z].*[A-Z]/.test(tag.slice(1))) return tag.replace(/([a-z])([A-Z])/g, "$1 $2"); // CamelCase
  // Fewest known words covering the whole tag; otherwise keep it as one word.
  const best: (string[] | undefined)[] = [[]];
  for (let i = 1; i <= t.length; i++)
    for (let j = Math.max(0, i - 14); j < i; j++) {
      const w = t.slice(j, i);
      if (best[j] && TAG_WORDS.has(w) && (!best[i] || best[j]!.length + 1 < best[i]!.length)) best[i] = [...best[j]!, w];
    }
  const words = best[t.length];
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  if (!words || words.length < 2 || words.length > 5) return /^[a-z]/.test(tag) ? cap(tag) : tag;
  const small = new Set(["a", "an", "and", "at", "by", "de", "du", "in", "la", "le", "of", "on", "the", "to"]);
  return words.map((w, i) => (i && small.has(w) ? w : cap(w))).join(" ");
}
export function hashtagListCandidates(screenText: string): ExtractedCandidate[] {
  const lines = (screenText || "")
    .split("\n")
    .map((l) => l.replace(/^\s*\[[^\]]{1,60}\]\s*/, "").trim())
    .filter(Boolean);
  const out: ExtractedCandidate[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^#([\p{L}\p{N}_'’.&-]{2,40})$/u);
    if (!m) continue;
    const desc: string[] = [];
    for (let j = i + 1; j < lines.length && desc.length < 3 && !lines[j].startsWith("#"); j++) desc.push(lines[j]);
    // Only a list: a tag with words under it. Hashtag clouds (#sydney #travel) are left alone.
    if (!desc.length || desc.join(" ").length < 4) continue;
    const name = splitTag(m[1].replace(/_/g, " "));
    const k = placeKey(name);
    if (k.length < 2 || out.some((c) => placeKey(c.name) === k)) continue;
    out.push({
      id: "candidate-" + stableId(k),
      name,
      kind: "screen",
      confidence: "medium",
      evidence: "#" + m[1],
      description: desc.join("\n").slice(0, 500),
    });
  }
  return out.length >= 2 ? out : [];
}
export type ExtractionOutcome =
  | { ok: true; result: ExtractionResult; at: string }
  | { ok: false; status: "failed" | "unavailable"; message: string; at: string };
// Merges an extraction outcome into one post. Shared by trip posts and the global share inbox.
export function mergeExtraction(post: InspirationPost, outcome: ExtractionOutcome) {
  if (!post.capture) return { post, added: 0 };
  let candidates = post.candidates;
  let added = 0;
  let capture: CaptureSource;
  if (outcome.ok) {
    const existing = new Set(post.candidates.map((c) => placeKey(c.name)));
    const found = [...outcome.result.candidates];
    for (const c of hashtagListCandidates(outcome.result.screenText)) {
      const same = found.findIndex((f) => placeKey(f.name) === placeKey(c.name));
      if (same < 0) found.push(c);
      else if (!found[same].description) found[same] = { ...found[same], description: c.description };
    }
    const fresh = found.filter((c) => !existing.has(placeKey(c.name)));
    added = fresh.length;
    candidates = [...post.candidates, ...fresh];
    capture = {
      ...post.capture,
      screenText: outcome.result.screenText || post.capture.screenText,
      extraction: { status: "done", at: outcome.at },
    };
  } else {
    capture = {
      ...post.capture,
      extraction: { status: outcome.status, at: outcome.at, message: outcome.message.slice(0, 300) },
    };
  }
  return { post: { ...post, candidates, capture }, added };
}
export function extractionMessage(outcome: ExtractionOutcome, added: number) {
  return outcome.ok
    ? added
      ? `화면에서 장소 후보 ${added}개를 찾았어요. 실제 장소만 골라 주세요.`
      : "화면에서 새 장소 후보를 찾지 못했어요. 직접 추가할 수 있어요."
    : outcome.message;
}
export function applyExtraction(
  trips: Trip[],
  tripId: string,
  postId: string,
  outcome: ExtractionOutcome,
) {
  const trip = trips.find((t) => t.id === tripId);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  if (!trip || !post?.capture) return { trips, ok: false, added: 0, message: "캡처를 찾을 수 없어요." };
  const merged = mergeExtraction(post, outcome);
  return {
    ok: outcome.ok,
    added: merged.added,
    message: extractionMessage(outcome, merged.added),
    trips: trips.map((t) =>
      t.id === tripId
        ? {
            ...t,
            inspirations: t.inspirations!.map((p) => (p.id === postId ? merged.post : p)),
          }
        : t,
    ),
  };
}

// Loader validation for the optional fields above. Used by the store so a saved capture never
// makes the whole trip list look corrupt, and an old app's data keeps loading.
export function validSourceFields(p: any): boolean {
  if (p.platform !== undefined && !platforms.some((x) => x.id === p.platform)) return false;
  if (p.capture === undefined) return true;
  const c = p.capture;
  return (
    !!c &&
    typeof c === "object" &&
    ["screenshots", "screen_recording"].includes(c.kind) &&
    typeof c.note === "string" &&
    typeof c.createdAt === "string" &&
    (c.videoDurationMs === undefined || typeof c.videoDurationMs === "number") &&
    (c.screenText === undefined || typeof c.screenText === "string") &&
    !!c.extraction &&
    ["not_requested", "done", "failed", "unavailable"].includes(c.extraction.status) &&
    Array.isArray(c.media) &&
    c.media.length <= 40 &&
    c.media.every(
      (m: any) =>
        m &&
        typeof m.id === "string" &&
        typeof m.uri === "string" &&
        /^file:\/\//.test(m.uri) &&
        (m.frameAtMs === undefined || typeof m.frameAtMs === "number"),
    )
  );
}
export function validCandidate(c: any): boolean {
  return (
    !!c &&
    typeof c.id === "string" &&
    typeof c.name === "string" &&
    ["mention", "caption", "manual", "screen"].includes(c.kind) &&
    ["high", "medium", "low"].includes(c.confidence) &&
    (c.evidence === undefined || typeof c.evidence === "string") &&
    (c.description === undefined || typeof c.description === "string") &&
    (c.mediaIds === undefined ||
      (Array.isArray(c.mediaIds) && c.mediaIds.every((x: unknown) => typeof x === "string")))
  );
}

// Reels and other videos the app cannot read from a link: attach a screen recording or
// screenshots to an already imported post, then read places from them like any capture.
export function attachPostCapture(
  trips: Trip[],
  tripId: string,
  postId: string,
  picked: { kind: "screenshots" | "screen_recording"; media: CaptureMedia[]; videoDurationMs?: number },
  now: string,
) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  if (!trip || !post) return { trips, ok: false, message: "게시물을 찾을 수 없어요.", post: undefined };
  if (!picked.media.length) return { trips, ok: false, message: "고른 파일이 없어요.", post: undefined };
  const before = post.capture?.media || [];
  const media = [...before, ...picked.media.filter((m) => !before.some((b) => b.uri === m.uri))].slice(0, 40);
  const next: InspirationPost = {
    ...post,
    capture: {
      kind: post.capture?.kind === "screen_recording" || picked.kind === "screen_recording" ? "screen_recording" : "screenshots",
      media,
      note: post.capture?.note || "",
      createdAt: post.capture?.createdAt || now,
      videoDurationMs: picked.videoDurationMs ?? post.capture?.videoDurationMs,
      extraction: { status: "not_requested" },
    },
  };
  return {
    ok: true,
    message: `${picked.kind === "screen_recording" ? "화면 녹화" : "스크린샷"}을 게시물에 붙였어요.`,
    post: next,
    trips: trips.map((t) =>
      t.id === tripId ? { ...t, inspirations: t.inspirations!.map((p) => (p.id === postId ? next : p)) } : t,
    ),
  };
}

import { extractCandidates, guessCategory, instagramUrl, stableId, confirmCandidates } from "./instagram";
import { platformLabel, sourceLink, mergeExtraction, validCandidate, validSourceFields } from "./capture";
import type { ExtractionOutcome } from "./capture";
import { validShopping } from "./shopping";
import type { ShoppingItem } from "./shopping";
import { validReading, validTips } from "./postReading";
import type { PostReading, SavedTip } from "./postReading";
import type {
  Trip,
  InspirationPost,
  ExtractedCandidate,
  SourcePlatform,
  CaptureMedia,
  CaptureSource,
} from "./data";

// "Discover anywhere. Save instantly. Plan when you're ready."
// Everything shared into Afield lands here first, outside any trip. Saving a share never asks for
// a trip, a date or an address. Later the user reviews many shares at once and sends each place
// either to 내 보관함 (no trip yet) or to a trip's 가고 싶은 곳 (existing needs_confirmation flow).
// Stored under its own key so the trips list (afield:sprint2:trips:v1) is never rewritten by it.
export const INBOX_KEY = "afield:inbox:v1";

export type ShareVia = "share" | "clipboard" | "typed";
// What the shared payload let us read. "link_only" = nothing but a URL (typical Instagram share):
// the post itself is never fetched, so the user is asked for a screenshot instead.
export type Readable = "link_only" | "title" | "text" | "screen";
export type CandidateDecision = {
  candidateId: string;
  target: "library" | "trip" | "rejected";
  tripId?: string;
  placeId?: string;
  at: string;
};
export type InboxItem = {
  id: string;
  receivedAt: string;
  via: ShareVia;
  readable: Readable;
  // The same shape a trip uses for posts, so extraction and the trip review flow are reused.
  post: InspirationPost;
  decisions: CandidateDecision[];
  // Candidates moved to the shopping list (products, not places). Kept apart from `decisions` so
  // older app versions, which only know library/trip/rejected, still read the inbox.
  shopped?: string[];
  // What the one-call post reader found besides places (things to buy, tips), until saved.
  reading?: PostReading;
  archivedAt?: string;
  // The reading of a post that lives in a trip (Instagram import), not something shared here: kept so
  // its things to buy and tips have a source. Never listed or counted in the inbox.
  tripPost?: { tripId: string };
};
export type LibraryPlace = {
  id: string;
  name: string;
  category: string;
  // A city/area hint the user typed or the share mentioned; not a verified address.
  area: string;
  query: string;
  sourceItemIds: string[];
  sourceUrl: string;
  platform?: SourcePlatform;
  addedAt: string;
  // Trips this place was later linked to. The place stays in the library.
  tripIds?: string[];
};
export type InboxState = {
  version: 1;
  items: InboxItem[];
  library: LibraryPlace[];
  shopping?: ShoppingItem[];
  tips?: SavedTip[];
};
export const emptyInbox = (): InboxState => ({ version: 1, items: [], library: [] });

const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

export function platformFromUrl(url: string): SourcePlatform {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "other";
  }
  if (/(^|\.)instagram\.com$|(^|\.)instagr\.am$/.test(host)) return "instagram";
  if (/(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$|(^|\.)xhscdn\.com$/.test(host)) return "xiaohongshu";
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(host)) return "youtube";
  if (/(^|\.)tiktok\.com$|(^|\.)douyin\.com$|(^|\.)iesdouyin\.com$/.test(host)) return "tiktok";
  return "web";
}

// Share-sheet boilerplate that is never a place: xiaohongshu's "copy this and open the app" tail,
// its 【title - user | 小红书 - 你的生活指南】 wrapper, douyin/tiktok "open app" lines.
const NOISE = [
  /复制本条信息[^\n]*/g,
  /打开【?小红书】?App[^\n]*/gi,
  /\|?\s*小红书\s*-\s*你的生活指南/g,
  /-\s*小红书用户[^|】\n]*/g,
  /复制此链接[^\n]*/g,
  /打开(抖音|Dou音)[^\n]*/g,
  /看看【[^】]*】的作品/g,
];
export function cleanSharedText(text: string, url: string): string {
  let out = text.replace(/\r/g, "");
  // Every link goes (the original is kept separately as `url`), including its query string.
  out = out.replace(/https?:\/\/[^\s，,]+/gi, " ");
  if (url) out = out.split(url).join(" ");
  for (const n of NOISE) out = out.replace(n, " ");
  // 【title】 → title on its own line; strip share codes like "😆 AbC12xYz 😆".
  out = out
    .replace(/[【】]/g, "\n")
    .replace(/\p{Extended_Pictographic}\s*[A-Za-z0-9]{6,14}\s*\p{Extended_Pictographic}/gu, " ")
    .replace(/^\s*\d{1,3}\s+(?=\S)/, "")
    .replace(/[，,]\s*$/gm, "");
  return out
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !/^[\p{P}\p{S}\s]+$/u.test(l))
    .join("\n")
    .slice(0, 20000);
}

export type SharedInput = {
  text?: string;
  url?: string;
  title?: string;
  via: ShareVia;
  media?: CaptureMedia[];
  mediaKind?: CaptureSource["kind"];
  videoDurationMs?: number;
  now: string;
};
export function firstUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s，,）)】"'<>]+/i);
  return m ? m[0].replace(/[.。]+$/, "") : "";
}

export function sharedError(input: SharedInput): string {
  const text = (input.text || "").trim();
  if (!text && !(input.url || "").trim() && !input.media?.length)
    return "공유받은 링크나 글이 비어 있어요. 링크를 복사해 붙여 넣어 주세요.";
  if (text.length > 20000) return "글이 너무 길어요. 장소가 있는 부분만 붙여 넣어 주세요.";
  if ((input.media?.length || 0) > 40) return "한 번에 40장까지 저장할 수 있어요.";
  if (input.media?.some((m) => !/^file:\/\//.test(m.uri)))
    return "이미지를 앱에 저장하지 못했어요. 다시 공유해 주세요.";
  return "";
}

// Turns whatever a share sheet / clipboard handed over into an inbox item. Purely local: links
// are kept as the original to open later and are never fetched or scraped.
export function createInboxItem(input: SharedInput): InboxItem {
  const rawText = (input.text || "").slice(0, 20000);
  const url = sourceLink(input.url || "") || sourceLink(firstUrl(rawText));
  const platform: SourcePlatform = url ? platformFromUrl(url) : "other";
  const cleaned = cleanSharedText(rawText, url);
  const title = (input.title || "").trim().slice(0, 200);
  const lines = cleaned.split("\n").filter(Boolean);
  const media = input.media || [];
  const readable: Readable = media.length
    ? "screen"
    : lines.length >= 2 || cleaned.length > 80
      ? "text"
      : lines.length === 1
        ? "title"
        : "link_only";
  // A share title is usually "우캉루 카페 모음" rather than a place, so its candidates stay low.
  const candidates: ExtractedCandidate[] = extractCandidates(cleaned).map((c) =>
    readable === "title" ? { ...c, confidence: "low" as const } : c,
  );
  const label = platformLabel(platform);
  const name =
    title ||
    lines[0]?.slice(0, 80) ||
    (media.length ? `${label} 스크린샷 ${media.length}장` : url ? `${label} 링크` : "공유받은 글");
  const id = "share-" + stableId([input.now, url, rawText.slice(0, 500), ...media.map((m) => m.uri)].join("|"));
  return {
    id,
    receivedAt: input.now,
    via: input.via,
    readable,
    decisions: [],
    post: {
      id,
      name: name.slice(0, 200),
      url,
      caption: cleaned,
      owner: "",
      username: "",
      collection: label + " · 공유",
      category: guessCategory(name + " " + cleaned),
      candidates,
      platform,
      capture: media.length
        ? {
            kind: input.mediaKind || "screenshots",
            media,
            note: "",
            createdAt: input.now,
            videoDurationMs: input.videoDurationMs,
            extraction: { status: "not_requested" },
          }
        : undefined,
    },
  };
}

const sameSource = (a: InspirationPost, b: InspirationPost) => {
  const ua = a.platform === "instagram" ? instagramUrl(a.url) || a.url : a.url;
  const ub = b.platform === "instagram" ? instagramUrl(b.url) || b.url : b.url;
  return !!ua && ua === ub;
};
export function addInboxItem(state: InboxState, item: InboxItem) {
  const existing = state.items.find((i) => !i.archivedAt && !i.tripPost && (i.id === item.id || sameSource(i.post, item.post)));
  if (existing) {
    // Same link shared again: keep one item, but keep any new text or images it brought.
    const extra = item.post.candidates.filter(
      (c) => !existing.post.candidates.some((o) => key(o.name) === key(c.name)),
    );
    const merged: InboxItem = {
      ...existing,
      readable: rank(item.readable) > rank(existing.readable) ? item.readable : existing.readable,
      post: {
        ...existing.post,
        caption: existing.post.caption || item.post.caption,
        candidates: [...existing.post.candidates, ...extra],
        capture: existing.post.capture || item.post.capture,
      },
    };
    return {
      state: { ...state, items: state.items.map((i) => (i.id === existing.id ? merged : i)) },
      itemId: existing.id,
      duplicate: true,
      message: "이미 보관함에 있는 게시물이에요. 새로 받은 내용만 더했어요.",
    };
  }
  return {
    state: { ...state, items: capItems([item, ...state.items]) },
    itemId: item.id,
    duplicate: false,
    message: item.post.candidates.length
      ? `보관함에 저장했어요 · 장소 후보 ${item.post.candidates.length}곳`
      : item.readable === "link_only"
        ? "링크를 보관함에 저장했어요. 장소는 나중에 스크린샷으로 찾을 수 있어요."
        : "보관함에 저장했어요.",
  };
}
// Trip-post readings never push out what the traveler shared.
function capItems(items: InboxItem[]) {
  let shared = 0;
  return items.filter((i) => i.tripPost || ++shared <= 2000);
}
export const sharedItems = (state: InboxState) => state.items.filter((i) => !i.tripPost);

// The inbox item that holds a trip post's reading: the shared item it came from, or its own.
export function tripPostItem(state: InboxState, tripId: string, postId: string) {
  return (
    state.items.find((i) => i.id === `trip:${tripId}:${postId}`) || state.items.find((i) => i.id === postId && !i.tripPost)
  );
}
// Makes (or refreshes) that item from the trip's copy of the post. Caption lines the importer guessed
// as places are left out: the reading decides what is a place. Names the traveler typed or a
// screenshot gave stay. The trip itself is not touched.
export function openTripPost(state: InboxState, tripId: string, post: InspirationPost, now: string) {
  const old = tripPostItem(state, tripId, post.id);
  const kept = post.candidates.filter((c) => c.kind === "manual" || c.kind === "screen");
  const candidates = old
    ? [...old.post.candidates, ...kept.filter((c) => !old.post.candidates.some((o) => key(o.name) === key(c.name)))]
    : kept;
  const item: InboxItem = old
    ? { ...old, post: { ...old.post, candidates, capture: post.capture || old.post.capture } }
    : {
        id: `trip:${tripId}:${post.id}`,
        receivedAt: now,
        via: "typed",
        readable: post.capture?.media.length ? "screen" : "text",
        decisions: [],
        tripPost: { tripId },
        post: { ...post, candidates },
      };
  return {
    item,
    state: { ...state, items: old ? state.items.map((i) => (i.id === old.id ? item : i)) : [item, ...state.items] },
  };
}
const rank = (r: Readable) => ["link_only", "title", "text", "screen"].indexOf(r);

export function pendingCandidates(item: InboxItem): ExtractedCandidate[] {
  const decided = new Set([...item.decisions.map((d) => d.candidateId), ...(item.shopped || [])]);
  return item.post.candidates.filter((c) => !decided.has(c.id));
}
export type ItemStatus = "needs_screenshot" | "to_review" | "done";
export function itemStatus(item: InboxItem): ItemStatus {
  if (item.archivedAt) return "done";
  if (pendingCandidates(item).length) return "to_review";
  if (!item.post.candidates.length) return "needs_screenshot";
  return "done";
}
export function inboxCounts(state: InboxState) {
  const c = { to_review: 0, needs_screenshot: 0, done: 0, places: 0 };
  for (const i of sharedItems(state)) {
    const s = itemStatus(i);
    c[s]++;
    if (s === "to_review") c.places += pendingCandidates(i).length;
  }
  return c;
}

function updateItem(state: InboxState, itemId: string, fn: (i: InboxItem) => InboxItem) {
  return { ...state, items: state.items.map((i) => (i.id === itemId ? fn(i) : i)) };
}
export function addInboxCandidate(state: InboxState, itemId: string, name: string) {
  name = name.trim().replace(/\s+/g, " ");
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { state, ok: false, message: "보관함 항목을 찾을 수 없어요." };
  if (name.length < 2 || name.length > 90) return { state, ok: false, message: "장소 이름은 2~90자로 입력해 주세요." };
  if (item.post.candidates.some((c) => key(c.name) === key(name)))
    return { state, ok: false, message: "이미 있는 장소 후보예요." };
  const candidate: ExtractedCandidate = {
    id: "candidate-" + stableId(key(name)),
    name,
    kind: "manual",
    confidence: "medium",
  };
  return {
    ok: true,
    candidateId: candidate.id,
    message: "장소 후보를 추가했어요.",
    state: updateItem(state, itemId, (i) => ({
      ...i,
      post: { ...i.post, candidates: [...i.post.candidates, candidate] },
    })),
  };
}
export function attachInboxMedia(
  state: InboxState,
  itemId: string,
  picked: { kind: CaptureSource["kind"]; media: CaptureMedia[]; videoDurationMs?: number },
  now: string,
) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { state, ok: false, message: "보관함 항목을 찾을 수 없어요." };
  if (!picked.media.length || picked.media.length > 40 || picked.media.some((m) => !/^file:\/\//.test(m.uri)))
    return { state, ok: false, message: "이미지를 저장하지 못했어요. 다시 선택해 주세요." };
  return {
    ok: true,
    message: "스크린샷을 붙였어요.",
    state: updateItem(state, itemId, (i) => ({
      ...i,
      readable: "screen",
      post: {
        ...i.post,
        capture: {
          kind: picked.kind,
          media: picked.media,
          note: i.post.capture?.note || "",
          createdAt: now,
          videoDurationMs: picked.videoDurationMs,
          extraction: { status: "not_requested" },
        },
      },
    })),
  };
}
export function applyInboxExtraction(state: InboxState, itemId: string, outcome: ExtractionOutcome) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item?.post.capture) return { state, added: 0 };
  const merged = mergeExtraction(item.post, outcome);
  return { state: updateItem(state, itemId, (i) => ({ ...i, post: merged.post })), added: merged.added };
}
export function rejectCandidates(state: InboxState, itemId: string, candidateIds: string[], now: string) {
  return decide(state, itemId, candidateIds.map((candidateId) => ({ candidateId, target: "rejected" as const, at: now })));
}
function decide(state: InboxState, itemId: string, decisions: CandidateDecision[]) {
  const ids = new Set(decisions.map((d) => d.candidateId));
  return updateItem(state, itemId, (i) => ({
    ...i,
    decisions: [...i.decisions.filter((d) => !ids.has(d.candidateId)), ...decisions],
  }));
}
export function undoDecision(state: InboxState, itemId: string, candidateId: string) {
  return updateItem(state, itemId, (i) => ({
    ...i,
    decisions: i.decisions.filter((d) => d.candidateId !== candidateId),
  }));
}
export function archiveItem(state: InboxState, itemId: string, now: string, archived = true) {
  return updateItem(state, itemId, (i) => ({ ...i, archivedAt: archived ? now : undefined }));
}
export function deleteItem(state: InboxState, itemId: string) {
  return { ...state, items: state.items.filter((i) => i.id !== itemId) };
}

// 내 보관함: places with no trip yet. Same name from another post adds a source instead of a copy.
export function saveToLibrary(
  state: InboxState,
  itemId: string,
  candidateIds: string[],
  area: string,
  now: string,
) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { state, ok: false, message: "보관함 항목을 찾을 수 없어요.", added: 0 };
  const chosen = item.post.candidates.filter((c) => candidateIds.includes(c.id));
  if (!chosen.length) return { state, ok: false, message: "저장할 장소를 골라 주세요.", added: 0 };
  const library = [...state.library];
  const decisions: CandidateDecision[] = [];
  let added = 0;
  for (const c of chosen) {
    const existing = library.find((p) => key(p.name) === key(c.name));
    if (existing) {
      if (!existing.sourceItemIds.includes(itemId))
        library[library.indexOf(existing)] = {
          ...existing,
          sourceItemIds: [...existing.sourceItemIds, itemId],
          area: existing.area || area.trim(),
        };
      decisions.push({ candidateId: c.id, target: "library", placeId: existing.id, at: now });
      continue;
    }
    let id = "lib-" + stableId(key(c.name));
    while (library.some((p) => p.id === id)) id += "x";
    library.unshift({
      id,
      name: c.name,
      category: item.post.category,
      area: area.trim().slice(0, 80),
      query: (c.name + " " + area.trim()).trim(),
      sourceItemIds: [itemId],
      sourceUrl: item.post.url,
      platform: item.post.platform,
      addedAt: now,
    });
    decisions.push({ candidateId: c.id, target: "library", placeId: id, at: now });
    added++;
  }
  return {
    ok: true,
    added,
    message: `내 보관함에 ${chosen.length}곳 저장했어요.${chosen.length - added ? ` ${chosen.length - added}곳은 이미 있어 출처만 더했어요.` : ""}`,
    state: { ...decide(state, itemId, decisions), library },
  };
}

// Adds the shared post to the trip (or merges into the copy already there) and makes the chosen
// candidates 가고 싶은 곳 with matchStatus "needs_confirmation" — the same state as Instagram import.
export function addPostToTrip(trips: Trip[], tripId: string, post: InspirationPost, candidateIds: string[]) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  if (!trip) return { trips, ok: false, message: "여행을 찾을 수 없어요.", placeIds: [] as string[] };
  const old = trip.inspirations?.find((p) => p.id === post.id);
  const merged: InspirationPost = old
    ? {
        ...old,
        candidates: [
          // A description the post reader wrote (with its tips) fills in where the trip had none.
          ...old.candidates.map((o) => {
            const same = o.description ? undefined : post.candidates.find((c) => key(c.name) === key(o.name));
            return same?.description ? { ...o, description: same.description } : o;
          }),
          ...post.candidates.filter((c) => !old.candidates.some((o) => o.id === c.id || key(o.name) === key(c.name))),
        ],
        capture: old.capture || post.capture,
      }
    : post;
  const withPost = trips.map((t) =>
    t.id === tripId
      ? {
          ...t,
          inspirations: old
            ? t.inspirations!.map((p) => (p.id === post.id ? merged : p))
            : [...(t.inspirations || []), merged],
        }
      : t,
  );
  const names = new Set(post.candidates.filter((c) => candidateIds.includes(c.id)).map((c) => key(c.name)));
  const selections = merged.candidates
    .filter((c) => names.has(key(c.name)))
    .map((c) => ({ postId: merged.id, candidateId: c.id }));
  const result = confirmCandidates(withPost, tripId, selections);
  if (!result.ok) {
    // Every chosen place is already a 가고 싶은 곳 here: still a success for the user.
    const already = (trip.importedPlaces || []).filter((p) => names.has(key(p.name))).map((p) => p.id);
    if (already.length)
      return { trips: withPost, ok: true, message: "이미 이 여행의 가고 싶은 곳에 있어요.", placeIds: already };
    return { trips, ok: false, message: result.message, placeIds: [] as string[] };
  }
  return {
    trips: result.trips,
    ok: true,
    placeIds: "placeIds" in result ? result.placeIds || [] : [],
    message: `${trip.name} 가고 싶은 곳에 ${names.size}곳 저장했어요. 주소는 나중에 확인해도 돼요.`,
  };
}
export function markSavedToTrip(
  state: InboxState,
  itemId: string,
  candidateIds: string[],
  tripId: string,
  now: string,
) {
  return decide(
    state,
    itemId,
    candidateIds.map((candidateId) => ({ candidateId, target: "trip" as const, tripId, at: now })),
  );
}

// 내 보관함 → 여행. The source post comes along so the trip's review screen can show the original.
export function libraryPost(state: InboxState, placeId: string): InspirationPost | undefined {
  const place = state.library.find((p) => p.id === placeId);
  if (!place) return undefined;
  const source = state.items.find((i) => place.sourceItemIds.includes(i.id));
  const candidate: ExtractedCandidate = {
    id: "candidate-" + stableId(key(place.name)),
    name: place.name,
    kind: "manual",
    confidence: "medium",
  };
  if (source) {
    const own = source.post.candidates.find((c) => key(c.name) === key(place.name));
    return {
      ...source.post,
      candidates: own ? source.post.candidates : [...source.post.candidates, candidate],
    };
  }
  return {
    id: "lib-post-" + place.id,
    name: place.name,
    url: place.sourceUrl,
    caption: "",
    owner: "",
    username: "",
    collection: "내 보관함",
    category: place.category,
    candidates: [candidate],
    platform: place.platform,
  };
}
export function libraryCandidateId(post: InspirationPost, placeName: string): string {
  return post.candidates.find((c) => key(c.name) === key(placeName))?.id || "";
}
export function markLibraryLinked(state: InboxState, placeId: string, tripId: string) {
  return {
    ...state,
    library: state.library.map((p) =>
      p.id === placeId ? { ...p, tripIds: [...new Set([...(p.tripIds || []), tripId])] } : p,
    ),
  };
}
export function unlinkLibrary(state: InboxState, placeIds: string[], tripId: string): InboxState {
  return {
    ...state,
    library: state.library.map((p) =>
      placeIds.includes(p.id) ? { ...p, tripIds: (p.tripIds || []).filter((id) => id !== tripId) } : p,
    ),
  };
}
export function removeLibraryPlace(state: InboxState, placeId: string) {
  return { ...state, library: state.library.filter((p) => p.id !== placeId) };
}

// Loader validation. A bad inbox never blocks the app or touches trips: callers fall back to an
// empty inbox in memory and keep the raw value untouched in storage.
export function validInbox(raw: unknown): raw is InboxState {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as any;
  return (
    s.version === 1 &&
    Array.isArray(s.items) &&
    Array.isArray(s.library) &&
    (s.shopping === undefined || validShopping(s.shopping)) &&
    (s.tips === undefined || validTips(s.tips)) &&
    s.items.every(
      (i: any) =>
        i &&
        typeof i.id === "string" &&
        typeof i.receivedAt === "string" &&
        ["share", "clipboard", "typed"].includes(i.via) &&
        ["link_only", "title", "text", "screen"].includes(i.readable) &&
        (i.archivedAt === undefined || typeof i.archivedAt === "string") &&
        validReading(i.reading) &&
        (i.tripPost === undefined || (!!i.tripPost && typeof i.tripPost.tripId === "string")) &&
        (i.shopped === undefined || (Array.isArray(i.shopped) && i.shopped.every((x: unknown) => typeof x === "string"))) &&
        Array.isArray(i.decisions) &&
        i.decisions.every(
          (d: any) =>
            d &&
            typeof d.candidateId === "string" &&
            ["library", "trip", "rejected"].includes(d.target) &&
            typeof d.at === "string" &&
            (d.tripId === undefined || typeof d.tripId === "string") &&
            (d.placeId === undefined || typeof d.placeId === "string"),
        ) &&
        validPost(i.post),
    ) &&
    s.library.every(
      (p: any) =>
        p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        typeof p.category === "string" &&
        typeof p.area === "string" &&
        typeof p.query === "string" &&
        typeof p.sourceUrl === "string" &&
        typeof p.addedAt === "string" &&
        Array.isArray(p.sourceItemIds) &&
        p.sourceItemIds.every((x: unknown) => typeof x === "string") &&
        (p.tripIds === undefined || (Array.isArray(p.tripIds) && p.tripIds.every((x: unknown) => typeof x === "string"))),
    )
  );
}
function validPost(p: any): boolean {
  return (
    !!p &&
    typeof p.id === "string" &&
    typeof p.name === "string" &&
    typeof p.url === "string" &&
    typeof p.caption === "string" &&
    typeof p.category === "string" &&
    typeof p.collection === "string" &&
    typeof p.owner === "string" &&
    typeof p.username === "string" &&
    validSourceFields(p) &&
    Array.isArray(p.candidates) &&
    p.candidates.every(validCandidate)
  );
}

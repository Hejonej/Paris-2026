import { buildExtractPayload } from "./capture";
import type { ExtractionOutcome } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { InboxItem } from "./inbox";
import type { ExtractionResult } from "./capture";
import type { InspirationPost } from "./data";
import { requestPostReading, ReadPostMissing } from "./postReading";
import type { ReadProduct, ReadTip } from "./postReading";

// Screen-text extraction for a share inbox item. Uses the same Claude-only Worker as trip captures;
// the city hint is whatever the user typed (the item has no trip yet).
export async function extractInboxItem(
  item: InboxItem,
  area: string,
  apply: (itemId: string, outcome: ExtractionOutcome) => { ok: boolean; message: string; added?: number },
  onProgress?: (label: string) => void,
) {
  const at = new Date().toISOString();
  const media = item.post.capture?.media || [];
  if (!media.length)
    return apply(item.id, { ok: false, status: "failed", message: "인식할 이미지가 없어요.", at });
  try {
    onProgress?.("이미지 준비 중");
    const images = await uploadImages(media);
    onProgress?.(`화면 글자 읽는 중 · ${images.length}장`);
    const result = await requestScreenExtraction(
      buildExtractPayload({ city: area.trim(), country: "" }, item.post, images),
    );
    return apply(item.id, { ok: true, result, at });
  } catch (e) {
    return apply(item.id, {
      ok: false,
      status: e instanceof ExtractionError ? e.status : "failed",
      message:
        e instanceof ExtractionError
          ? e.message
          : "이미지를 준비하지 못했어요. 다시 시도해 주세요. 원본은 저장돼 있어요.",
      at,
    });
  }
}

// One call for the whole post: places, things to buy and tips (Worker /read-post). Before the
// Worker has that route, falls back to the places-only screenshot reader above.
export async function readInboxItem(
  item: InboxItem,
  area: string,
  inbox: {
    applyReading: (
      itemId: string,
      read: { result: ExtractionResult; products: ReadProduct[]; tips: ReadTip[] },
    ) => { ok: boolean; message: string; added?: number };
    applyExtraction: (itemId: string, outcome: ExtractionOutcome) => { ok: boolean; message: string; added?: number };
  },
  onProgress?: (label: string) => void,
) {
  const media = item.post.capture?.media || [];
  const text = [item.post.name, item.post.caption].filter(Boolean).join("\n");
  if (!media.length && text.replace(/https?:\/\/\S+/g, "").trim().length < 8)
    return { ok: false, message: "읽을 글이나 화면이 없어요. 스크린샷을 추가해 주세요." };
  try {
    onProgress?.(media.length ? "이미지 준비 중" : "글 읽는 중");
    const images = media.length ? await uploadImages(media) : [];
    onProgress?.(images.length ? `장소·살 것·꿀팁 찾는 중 · ${images.length}장` : "장소·살 것·꿀팁 찾는 중");
    const read = await requestPostReading({
      images,
      text,
      city: area.trim(),
      platform: item.post.platform || "other",
    });
    return inbox.applyReading(item.id, read);
  } catch (e) {
    if (e instanceof ReadPostMissing) {
      if (!media.length) return { ok: false, message: "" };
      return extractInboxItem(item, area, inbox.applyExtraction, onProgress);
    }
    return { ok: false, message: e instanceof Error ? e.message : "읽지 못했어요. 다시 시도해 주세요." };
  }
}

// A post saved in a trip (Instagram import): read from its caption plus any screen text the capture
// panel already got, so a long carousel is never sent twice. Reads only the one post that is open.
export const tripPostText = (post: InspirationPost) =>
  [post.name, post.caption === post.name ? "" : post.caption, tidyScreenText(post.capture?.screenText || "")]
    .filter(Boolean)
    .join("\n");
// A recording of a carousel repeats itself: app chrome on every frame, and the same slide on several.
// Dropping both keeps every slide inside what one request can carry.
export function tidyScreenText(screenText: string) {
  const blocks: string[][] = [];
  for (const raw of screenText.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    if (/^\[[^\]]{1,60}\]/.test(l) || !blocks.length) blocks.push([]);
    blocks[blocks.length - 1].push(l.replace(/^\[[^\]]{1,60}\]\s*/, ""));
  }
  const times = new Map<string, number>();
  for (const b of blocks) for (const l of new Set(b)) times.set(l, (times.get(l) || 0) + 1);
  const chrome = (l: string) => blocks.length >= 4 && (times.get(l) || 0) > blocks.length * 0.7;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const b of blocks) {
    const own = b.filter((l) => l && !chrome(l));
    const fresh = own.filter((l) => !seen.has(l));
    own.forEach((l) => seen.add(l));
    // Mostly new: a new slide, kept whole. Mostly seen: the same slide again, only what was cut off before.
    out.push(...(fresh.length * 2 >= own.length ? own : fresh));
  }
  return out.join("\n");
}
export const readableTripPost = (post: InspirationPost) =>
  [post.caption, post.capture?.screenText]
    .filter(Boolean)
    .join("\n")
    .replace(/https?:\/\/\S+/g, "")
    .trim().length >= 8;
type Read = { ok: boolean; message: string };
// One request per post at a time: leaving the screen does not lose it, and opening a post that is
// already being read ahead joins that request instead of paying for another.
const inFlight = new Map<string, Promise<Read>>();
export function readTripPost(...args: Parameters<typeof readTripPostOnce>): Promise<Read> {
  const [tripId, post] = args;
  const id = [tripId, post.id, post.capture?.extraction.at || ""].join("|");
  const running = inFlight.get(id);
  if (running) return running;
  const started = readTripPostOnce(...args).finally(() => inFlight.delete(id));
  inFlight.set(id, started);
  return started;
}
async function readTripPostOnce(
  tripId: string,
  post: InspirationPost,
  city: string,
  inbox: {
    openTripPost: (tripId: string, post: InspirationPost) => InboxItem | undefined;
    applyReading: (
      itemId: string,
      read: { result: ExtractionResult; products: ReadProduct[]; tips: ReadTip[] },
    ) => { ok: boolean; message: string };
  },
): Promise<Read> {
  try {
    const read = await requestPostReading({ images: [], text: tripPostText(post), city, platform: post.platform || "instagram" });
    const item = inbox.openTripPost(tripId, post);
    if (!item) return { ok: false, message: "보관함을 불러오지 못해 나누지 못했어요. 앱을 닫았다가 다시 열어 주세요." };
    return inbox.applyReading(item.id, read);
  } catch (e) {
    return { ok: false, message: e instanceof Error && !(e instanceof ReadPostMissing) ? e.message : "지금은 나누지 못했어요. 잠시 후 다시 시도해 주세요." };
  }
}

import { buildExtractPayload } from "./capture";
import type { ExtractionOutcome } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { InboxItem } from "./inbox";
import type { ExtractionResult } from "./capture";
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

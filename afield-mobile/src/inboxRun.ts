import { buildExtractPayload } from "./capture";
import type { ExtractionOutcome } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { InboxItem } from "./inbox";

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

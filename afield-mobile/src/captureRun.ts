import { buildExtractPayload } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { Trip, InspirationPost } from "./data";
import type { applyExtraction } from "./capture";

type Apply = (
  tripId: string,
  postId: string,
  outcome: Parameters<typeof applyExtraction>[3],
) => { ok: boolean; message: string; added?: number };

// Reads the stored originals, sends downscaled copies, and records the outcome on the post.
// Any failure is recorded as a status on the capture; the saved originals are never removed.
export async function extractCapture(
  trip: Trip,
  post: InspirationPost,
  apply: Apply,
  onProgress?: (label: string) => void,
) {
  const at = new Date().toISOString();
  if (!post.capture?.media.length)
    return apply(trip.id, post.id, {
      ok: false,
      status: "failed",
      message: "인식할 이미지가 없어요.",
      at,
    });
  try {
    onProgress?.("이미지 준비 중");
    const images = await uploadImages(post.capture.media);
    onProgress?.(`화면 글자 읽는 중 · ${images.length}장`);
    const result = await requestScreenExtraction(buildExtractPayload(trip, post, images));
    return apply(trip.id, post.id, { ok: true, result, at });
  } catch (e) {
    return apply(trip.id, post.id, {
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

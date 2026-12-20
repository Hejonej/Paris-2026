import { buildExtractPayload } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { Trip, InspirationPost, ExtractedCandidate } from "./data";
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
  onStep?: (step: { done: number; total: number; found: string[] }) => void,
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
    // A few images per request, so progress shows per image and found places appear as they come.
    const media = post.capture.media.slice(0, 24);
    const BATCH = 4;
    const found = new Map<string, ExtractedCandidate>();
    const texts: string[] = [];
    let lastError: unknown;
    let anyOk = false;
    onStep?.({ done: 0, total: media.length, found: [] });
    for (let i = 0; i < media.length; i += BATCH) {
      const part = media.slice(i, i + BATCH);
      onProgress?.(`화면 글자 읽는 중 · ${Math.min(i + part.length, media.length)}/${media.length}`);
      try {
        const images = await uploadImages(part);
        const r = await requestScreenExtraction(buildExtractPayload(trip, post, images));
        anyOk = true;
        if (r.screenText) texts.push(r.screenText);
        for (const c of r.candidates) {
          const had = found.get(c.id);
          found.set(
            c.id,
            had
              ? {
                  ...had,
                  description: had.description || c.description,
                  evidence: had.evidence || c.evidence,
                  mediaIds: [...new Set([...(had.mediaIds || []), ...(c.mediaIds || [])])].slice(0, 10),
                }
              : c,
          );
        }
      } catch (e) {
        lastError = e;
        // The service isn't set up or is unreachable: the next batch would fail the same way.
        if (e instanceof ExtractionError && e.status === "unavailable") break;
      }
      onStep?.({ done: Math.min(i + part.length, media.length), total: media.length, found: [...found.values()].map((c) => c.name) });
    }
    if (!anyOk) throw lastError;
    const result = { candidates: [...found.values()].slice(0, 40), screenText: texts.join("\n").slice(0, 20000) };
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

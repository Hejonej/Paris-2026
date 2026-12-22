import { buildExtractPayload } from "./capture";
import { uploadImages } from "./captureMedia";
import { requestScreenExtraction, ExtractionError } from "./screenExtraction";
import type { Trip, InspirationPost, ExtractedCandidate, CaptureMedia } from "./data";
import type { applyExtraction, ExtractionResult } from "./capture";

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
    let done = 0;
    let stop = false;
    const parts: CaptureMedia[][] = [];
    for (let i = 0; i < media.length; i += BATCH) parts.push(media.slice(i, i + BATCH));
    const results: (ExtractionResult | undefined)[] = parts.map(() => undefined);
    const names = new Set<string>();
    let nextPart = 0;
    onProgress?.(`화면 글자 읽는 중 · 0/${media.length}`);
    // Three requests side by side: a 15-frame carousel recording took about a minute one by one.
    const worker = async () => {
      while (!stop && nextPart < parts.length) {
        const at = nextPart++;
        try {
          const images = await uploadImages(parts[at]);
          const r = await requestScreenExtraction(buildExtractPayload(trip, post, images));
          anyOk = true;
          results[at] = r;
          for (const c of r.candidates) names.add(c.name);
        } catch (e) {
          lastError = e;
          // The service isn't set up or is unreachable: the next batch would fail the same way.
          if (e instanceof ExtractionError && e.status === "unavailable") stop = true;
        }
        done += parts[at].length;
        onProgress?.(`화면 글자 읽는 중 · ${done}/${media.length}`);
        onStep?.({ done, total: media.length, found: [...names] });
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, parts.length) }, worker));
    // Merged in the order of the frames, whichever request finished first.
    for (const r of results) {
      if (!r) continue;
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

import { normalizeExtraction } from "./capture";
import type { ExtractionResult, buildExtractPayload } from "./capture";

// Separate Claude-built Worker (worker-proposals/afield-claude-ai.js), so the ChatGPT-built
// travel-ai Worker is never touched. The OpenAI key stays in the Worker; the app only sends
// downscaled JPEGs of the screenshots / sampled frames the user chose. Other features keep travel-ai.
export const EXTRACT_ENDPOINT =
  "https://afield-claude-ai.luckyjungheywon.workers.dev/extract-places";

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly status: "failed" | "unavailable",
  ) {
    super(message);
  }
}
export async function requestScreenExtraction(
  payload: ReturnType<typeof buildExtractPayload>,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 90000);
  try {
    let response: Response;
    try {
      response = await fetcher(EXTRACT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError")
        throw new ExtractionError(
          "인식이 너무 오래 걸려요. 이미지 수를 줄여 다시 시도해 주세요. 원본은 저장돼 있어요.",
          "failed",
        );
      throw new ExtractionError(
        "인식 서비스에 연결하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요. 원본은 저장돼 있어요.",
        "failed",
      );
    }
    const data = await response.json().catch(() => undefined);
    // 404/405 = the route is not deployed yet (current state until the Worker change is approved).
    if (response.status === 404 || response.status === 405)
      throw new ExtractionError(
        "화면 글자 인식 서버가 아직 연결되지 않았어요. 원본은 저장됐으니, 화면 글자를 붙여 넣거나 장소를 직접 추가할 수 있어요.",
        "unavailable",
      );
    if (response.status === 413)
      throw new ExtractionError(
        "이미지 용량이 커서 보내지 못했어요. 장수를 줄여 다시 시도해 주세요.",
        "failed",
      );
    if (!response.ok || !data)
      throw new ExtractionError(
        "인식 서비스가 응답하지 않아요. 잠시 후 다시 시도해 주세요. 원본은 저장돼 있어요.",
        "failed",
      );
    return normalizeExtraction(
      data,
      payload.images.map((i) => i.id),
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

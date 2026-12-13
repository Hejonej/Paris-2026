import { EXTRACT_ENDPOINT } from "./screenExtraction";
import { normalizeFlights } from "./flightCapture";
import type { FlightCandidate } from "./flightCapture";
import type { ExtractImage } from "./capture";

// Same Claude-only Worker as screen place extraction, separate route.
export const FLIGHT_ENDPOINT = EXTRACT_ENDPOINT.replace(/\/extract-places$/, "/extract-flights");

export async function requestFlightExtraction(
  images: ExtractImage[],
  year: number,
  fetcher: typeof fetch = fetch,
): Promise<FlightCandidate[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    let response: Response;
    try {
      response = await fetcher(FLIGHT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, images: images.slice(0, 6) }),
        signal: controller.signal,
      });
    } catch (e) {
      throw new Error(
        e instanceof Error && e.name === "AbortError"
          ? "인식이 너무 오래 걸려요. 다시 시도해 주세요."
          : "인식 서비스에 연결하지 못했어요. 네트워크를 확인해 주세요.",
      );
    }
    if (response.status === 404 || response.status === 405)
      throw new Error(
        "항공권 인식 서버가 아직 업데이트되지 않았어요. 그동안은 예약 글자를 복사해 붙여 넣어 주세요.",
      );
    const data = await response.json().catch(() => undefined);
    if (!response.ok || !data)
      throw new Error("인식 서비스가 응답하지 않아요. 잠시 후 다시 시도해 주세요.");
    return normalizeFlights(data);
  } finally {
    clearTimeout(timer);
  }
}

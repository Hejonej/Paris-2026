import { EXTRACT_ENDPOINT } from "./screenExtraction";
import { normalizeProducts } from "./shopping";
import type { ProductDraft } from "./shopping";
import type { ExtractImage } from "./capture";

// Same Claude-only Worker as screen place extraction, separate route: 쇼핑템 추천 screenshots →
// products (name, brand, where to buy, what the post says). Never saved without the user's pick.
export const PRODUCT_ENDPOINT = EXTRACT_ENDPOINT.replace(/\/extract-places$/, "/extract-products");
export const MAX_PRODUCT_IMAGES = 8;

export async function requestProductExtraction(
  images: ExtractImage[],
  hint: { city?: string },
  fetcher: typeof fetch = fetch,
): Promise<ProductDraft[]> {
  const sent = images.slice(0, MAX_PRODUCT_IMAGES);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    let response: Response;
    try {
      response = await fetcher(PRODUCT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: (hint.city || "").slice(0, 100), images: sent }),
        signal: controller.signal,
      });
    } catch (e) {
      throw new Error(
        e instanceof Error && e.name === "AbortError"
          ? "인식이 너무 오래 걸려요. 사진 수를 줄여 다시 시도해 주세요."
          : "인식 서비스에 연결하지 못했어요. 네트워크를 확인해 주세요.",
      );
    }
    if (response.status === 404 || response.status === 405)
      throw new Error(
        "쇼핑템 인식 서버가 아직 업데이트되지 않았어요. 사진은 그대로 붙여 두고, 상품 이름은 직접 적어 주세요.",
      );
    const data = await response.json().catch(() => undefined);
    if (response.status === 413) throw new Error("사진 용량이 커서 보내지 못했어요. 장수를 줄여 다시 시도해 주세요.");
    if (!response.ok || !data) throw new Error("인식 서비스가 응답하지 않아요. 잠시 후 다시 시도해 주세요.");
    return normalizeProducts(data, sent.map((i) => i.id));
  } finally {
    clearTimeout(timer);
  }
}

import { normalizeExtraction, placeKey } from "./capture";
import type { ExtractionResult, ExtractImage } from "./capture";
import { EXTRACT_ENDPOINT } from "./screenExtraction";
import { addShopping } from "./shopping";
import { stableId } from "./instagram";
import type { InboxItem, InboxState } from "./inbox";
import type { SourcePlatform } from "./data";

// One saved post → everything worth keeping from it, read in one call: places (the post's
// candidates, as before), things to buy (linked to the place that sells them) and tips. The traveler
// sees all three on one confirm screen and saves with one button (design decided 12-21).
export const READ_POST_ENDPOINT = EXTRACT_ENDPOINT.replace(/\/extract-places$/, "/read-post");

export type TipKind = "place" | "city" | "prep";
export type ReadProduct = {
  id: string;
  name: string;
  brand: string;
  // Name of one of the post's place candidates where it is sold ("" = not one of them).
  place: string;
  // Where to buy it when that is not one of the places (a chain, duty free, "어디서든").
  where: string;
  note: string;
  imageIds: string[];
};
export type ReadTip = { id: string; text: string; kind: TipKind; place: string };
export type PostReading = { at: string; products: ReadProduct[]; tips: ReadTip[]; savedAt?: string };

// Kept tips. City and prep tips belong to a city (and a trip when saved to one); place tips also go
// into that place's memo so they show on the place.
export type SavedTip = {
  id: string;
  text: string;
  kind: TipKind;
  city: string;
  place?: string;
  tripId?: string;
  sourceItemId?: string;
  addedAt: string;
};

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, n) : "");

// A guide post's note has one fact per line (season, varieties, how to pick): keep the lines.
const clipLines = (v: unknown, n: number) =>
  typeof v === "string"
    ? v.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean).join("\n").slice(0, n)
    : "";

export function normalizePostReading(raw: unknown, mediaIds: string[]) {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result: ExtractionResult = normalizeExtraction(raw, mediaIds);
  const places = new Map(result.candidates.map((c) => [placeKey(c.name), c.name]));
  const placeOf = (v: unknown) => places.get(placeKey(clip(v, 90))) || "";
  const products: ReadProduct[] = [];
  const seenProducts = new Set<string>();
  for (const row of Array.isArray(data.products) ? data.products.slice(0, 40) : []) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = clip(r.name, 90);
    // The reader often repeats the brand inside the name ("DJ&A Mushroom Crisps"): shown once.
    const named = clip(r.brand, 60);
    const brand = named && placeKey(name).includes(placeKey(named)) ? "" : named;
    const k = placeKey(brand + name);
    if (name.length < 1 || seenProducts.has(k)) continue;
    seenProducts.add(k);
    const place = placeOf(r.place);
    products.push({
      id: "product-" + stableId(k),
      name,
      brand,
      place,
      // A shop the model named that is not one of the places stays as plain "where" text.
      where: clip(r.where, 80) || (place ? "" : clip(r.place, 80)),
      note: clipLines(r.note, 1000),
      imageIds: Array.isArray(r.imageIds)
        ? [...new Set(r.imageIds.filter((x): x is string => typeof x === "string" && mediaIds.includes(x)))].slice(0, 6)
        : [],
    });
  }
  const tips: ReadTip[] = [];
  const seenTips = new Set<string>();
  for (const row of Array.isArray(data.tips) ? data.tips.slice(0, 20) : []) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const text = clip(r.text, 200);
    const k = placeKey(text);
    if (text.length < 4 || seenTips.has(k)) continue;
    seenTips.add(k);
    let kind: TipKind = r.kind === "place" || r.kind === "prep" ? r.kind : "city";
    const place = kind === "place" ? placeOf(r.place) : "";
    // A place tip about a place we did not keep is still useful for the city.
    if (kind === "place" && !place) kind = "city";
    tips.push({ id: "tip-" + stableId(k), text, kind, place });
  }
  return { result, products, tips };
}

export class ReadPostMissing extends Error {}

export async function requestPostReading(
  body: { images: ExtractImage[]; text: string; city: string; platform: SourcePlatform | "other" },
  fetcher: typeof fetch = fetch,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100000);
  try {
    let response: Response;
    try {
      response = await fetcher(READ_POST_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, images: body.images.slice(0, 24), text: body.text.slice(0, 16000) }),
        signal: controller.signal,
      });
    } catch (e) {
      throw new Error(
        e instanceof Error && e.name === "AbortError"
          ? "읽는 데 너무 오래 걸려요. 이미지 수를 줄여 다시 시도해 주세요. 원본은 저장돼 있어요."
          : "인식 서비스에 연결하지 못했어요. 네트워크를 확인해 주세요.",
      );
    }
    // Worker not redeployed yet: the caller falls back to places only.
    if (response.status === 404 || response.status === 405) throw new ReadPostMissing("read-post missing");
    const data = await response.json().catch(() => undefined);
    if (response.status === 413) throw new Error("이미지 용량이 커서 보내지 못했어요. 장수를 줄여 다시 시도해 주세요.");
    if (response.status === 429) throw new Error("요청이 많아요. 잠시 후 다시 시도해 주세요.");
    if (!response.ok || !data) throw new Error("인식 서비스가 응답하지 않아요. 잠시 후 다시 시도해 주세요.");
    return normalizePostReading(data, body.images.map((i) => i.id));
  } finally {
    clearTimeout(timer);
  }
}

// Stores what was read on the item: places join the post's candidates (same as screenshot
// extraction), products and tips wait on the item until the traveler saves.
export function applyPostReading(
  state: InboxState,
  itemId: string,
  read: { result: ExtractionResult; products: ReadProduct[]; tips: ReadTip[] },
  at: string,
) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { state, ok: false, added: 0, message: "보관함 항목을 찾을 수 없어요." };
  const have = new Set(item.post.candidates.map((c) => placeKey(c.name)));
  const fresh = read.result.candidates.filter((c) => !have.has(placeKey(c.name)));
  // A place the caption reader already found gets the AI's description when it had none.
  const candidates = item.post.candidates.map((c) => {
    if (c.description) return c;
    const same = read.result.candidates.find((r) => placeKey(r.name) === placeKey(c.name));
    return same?.description ? { ...c, description: same.description } : c;
  });
  const post = {
    ...item.post,
    candidates: [...candidates, ...fresh],
    capture: item.post.capture
      ? {
          ...item.post.capture,
          screenText: read.result.screenText || item.post.capture.screenText,
          extraction: { status: "done" as const, at },
        }
      : item.post.capture,
  };
  const next: InboxItem = { ...item, post, reading: { at, products: read.products, tips: read.tips } };
  const total = read.result.candidates.length + read.products.length + read.tips.length;
  return {
    state: { ...state, items: state.items.map((i) => (i.id === itemId ? next : i)) },
    ok: true,
    added: fresh.length,
    message: total ? "" : "장소·살 것·꿀팁을 찾지 못했어요. 직접 추가하거나 다른 화면을 넣어 주세요.",
  };
}

export const tipList = (state: InboxState): SavedTip[] => state.tips || [];

// One save for the whole post: products (linked to their place), tips, and place tips written into
// the place memo. The places themselves go through the existing toTrip / toLibrary right after.
export function saveReading(
  state: InboxState,
  itemId: string,
  pick: { products: ReadProduct[]; tips: ReadTip[]; tripId?: string; city: string; media: { id: string; uri: string }[] },
  now: string,
) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { state, ok: false, message: "보관함 항목을 찾을 수 없어요.", products: 0, tips: 0 };
  let next = state;
  let products = 0;
  for (const p of pick.products) {
    const r = addShopping(
      next,
      {
        name: p.name,
        brand: p.brand,
        where: p.place || p.where || pick.city,
        place: p.place || undefined,
        note: p.note,
        tripId: pick.tripId,
        sourceItemId: itemId,
        photos: p.imageIds.map((id) => pick.media.find((m) => m.id === id)?.uri || "").filter(Boolean),
      },
      now,
    );
    if (r.ok) {
      next = r.state;
      products++;
    }
  }
  const saved = tipList(next);
  const tips: SavedTip[] = [];
  for (const t of pick.tips) {
    if (saved.some((s) => placeKey(s.text) === placeKey(t.text)) || tips.some((s) => s.id === t.id)) continue;
    tips.push({
      id: t.id + "-" + stableId(now + itemId),
      text: t.text,
      kind: t.kind,
      city: pick.city.trim(),
      ...(t.place ? { place: t.place } : {}),
      ...(pick.tripId ? { tripId: pick.tripId } : {}),
      sourceItemId: itemId,
      addedAt: now,
    });
  }
  // Place tips also become part of that place's memo (the trip's place screen shows it).
  const placeTips = pick.tips.filter((t) => t.kind === "place" && t.place);
  const fresh = next.items.find((i) => i.id === itemId)!;
  const candidates = fresh.post.candidates.map((c) => {
    const add = placeTips.filter((t) => placeKey(t.place) === placeKey(c.name)).map((t) => "꿀팁: " + t.text);
    const old = c.description || "";
    const lines = add.filter((l) => !old.includes(l));
    return lines.length ? { ...c, description: [old, ...lines].filter(Boolean).join("\n").slice(0, 800) } : c;
  });
  const items = next.items.map((i) =>
    i.id === itemId
      ? {
          ...i,
          post: { ...i.post, candidates },
          reading: i.reading ? { ...i.reading, savedAt: now } : { at: now, products: [], tips: [], savedAt: now },
        }
      : i,
  );
  next = { ...next, items, ...(tips.length || next.tips ? { tips: [...tips, ...tipList(next)] } : {}) };
  return { state: next, ok: true, message: "", products, tips: tips.length };
}

// Rows the traveler picked (and merged) by hand, kept as things to buy or as tips: the row's name is
// the product or the tip's first line, its merged lines the memo. A reading still waiting stays.
export function saveLines(
  state: InboxState,
  itemId: string,
  kind: "product" | "tip",
  rows: { id: string; name: string; description?: string }[],
  opts: { tripId?: string; city: string },
  now: string,
) {
  const before = state.items.find((i) => i.id === itemId)?.reading;
  const r = saveReading(
    state,
    itemId,
    {
      products:
        kind === "product"
          ? rows.map((c) => ({ id: c.id, name: c.name, brand: "", place: "", where: "", note: c.description || "", imageIds: [] }))
          : [],
      tips:
        kind === "tip"
          ? rows.map((c) => ({ id: "tip-" + c.id, text: [c.name, c.description].filter(Boolean).join("\n"), kind: "city" as const, place: "" }))
          : [],
      tripId: opts.tripId,
      city: opts.city,
      media: [],
    },
    now,
  );
  if (!r.ok) return r;
  const items = r.state.items.map((i) => {
    if (i.id !== itemId) return i;
    const { reading: _, ...rest } = i;
    return before ? { ...rest, reading: before } : rest;
  });
  return { ...r, state: { ...r.state, items } };
}

export function validTips(list: unknown): list is SavedTip[] {
  return (
    Array.isArray(list) &&
    list.every(
      (t: any) =>
        !!t &&
        typeof t.id === "string" &&
        typeof t.text === "string" &&
        ["place", "city", "prep"].includes(t.kind) &&
        typeof t.city === "string" &&
        typeof t.addedAt === "string" &&
        (t.place === undefined || typeof t.place === "string") &&
        (t.tripId === undefined || typeof t.tripId === "string") &&
        (t.sourceItemId === undefined || typeof t.sourceItemId === "string"),
    )
  );
}
export function validReading(r: any): boolean {
  return (
    r === undefined ||
    (!!r &&
      typeof r.at === "string" &&
      (r.savedAt === undefined || typeof r.savedAt === "string") &&
      Array.isArray(r.products) &&
      r.products.every(
        (p: any) =>
          !!p && ["id", "name", "brand", "place", "where", "note"].every((k) => typeof p[k] === "string") && Array.isArray(p.imageIds),
      ) &&
      Array.isArray(r.tips) &&
      r.tips.every(
        (t: any) => !!t && typeof t.id === "string" && typeof t.text === "string" && ["place", "city", "prep"].includes(t.kind) && typeof t.place === "string",
      ))
  );
}

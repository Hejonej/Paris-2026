import type { ShoppingItem } from "./shopping";
import type { Trip } from "./data";
import { nameKey as key, plannedStops, shopChain, shopKey } from "./shopNames";

// 사고 싶은 것 order (decided 12-21): where and when you will be — places on today's plan first,
// then later days, then saved places not on the plan, then things you can buy anywhere.
// Plus a light kind filter (먹거리 · 뷰티 · 기념품·기타) guessed from the name, brand and memo.
export type ShopKind = "food" | "beauty" | "other";
export const SHOP_KINDS: { id: ShopKind; label: string }[] = [
  { id: "food", label: "먹거리" },
  { id: "beauty", label: "뷰티" },
  { id: "other", label: "기념품·기타" },
];
const FOOD =
  /과자|초콜릿|쿠키|홍차|녹차|밀크티|티백|티 틴|tea|커피|coffee|원두|드립|꿀|honey|잼|소스|라면|컵라면|젤리|사탕|캔디|스낵|snack|tim ?tam|비스킷|와인|wine|맥주|beer|위스키|술|올리브오일|오일|향신료|양념|시리얼|그래놀라|빵|크루아상|마카롱|chocolate|biscuit|nut|견과|육포|月饼|零食|茶/i;
const BEAUTY =
  /크림|cream|핸드|hand|립|lip|세럼|serum|마스크|mask|연고|papaw|로션|lotion|샴푸|shampoo|바디|body|선크림|선블록|sunscreen|향수|perfume|쿠션|파운데이션|화장|스킨|토너|toner|aesop|이솝|jurlique|쥴리크|mecca|sephora|올리브영|비타민|영양제|약국|pharmacy/i;
export function shopKind(s: Pick<ShoppingItem, "name" | "brand" | "note">): ShopKind {
  const text = `${s.brand} ${s.name}`;
  if (BEAUTY.test(text)) return "beauty";
  if (FOOD.test(text)) return "food";
  const memo = s.note || "";
  if (BEAUTY.test(memo)) return "beauty";
  if (FOOD.test(memo)) return "food";
  return "other";
}

/** key: one per shop, however it is written (shopKey). */
export type ShopPlace = { key: string; name: string; tripId?: string; date?: string; items: ShoppingItem[] };
export type ShopSection = { id: "today" | "later" | "unplanned" | "anywhere"; title: string; places: ShopPlace[] };

export function groupShopping(
  toBuy: ShoppingItem[],
  trips: Pick<Trip, "id" | "days" | "deletedAt">[],
  today: string,
  knownPlaces: string[] = [],
): ShopSection[] {
  const stops = plannedStops(trips, today);
  const known = new Set(knownPlaces.map(key));
  // The stop ahead that was named; else, for a chain, its first branch ahead.
  const stopFor = (tripId: string | undefined, name: string) => {
    const mine = stops.filter((s) => !tripId || s.tripId === tripId);
    const k = key(name);
    const chain = shopChain(name);
    return (k.length >= 2 && mine.find((s) => s.exact.includes(k))) || (chain && mine.find((s) => s.key === `#${chain.id}`)) || undefined;
  };
  const byPlace = new Map<string, ShopPlace>();
  const anywhere: ShoppingItem[] = [];
  for (const s of toBuy) {
    const name = (s.place || s.where || "").trim();
    const k = key(name);
    const chain = shopChain(name);
    const stop = stopFor(s.tripId, name);
    // A typed "where" that is a city or "어디서든" is not a place to visit.
    if (k.length < 2 || !(s.place || known.has(k) || stop || chain)) {
      anywhere.push(s);
      continue;
    }
    const tripId = s.tripId || stop?.tripId;
    const id = `${tripId || ""}|${stop && chain ? key(stop.name) : shopKey(name)}`;
    const p = byPlace.get(id) || { key: shopKey(name), name: chain ? stop?.name || chain.label : name, tripId, date: stop?.date, items: [] };
    p.items.push(s);
    byPlace.set(id, p);
  }
  // A shop not on the plan: what was written without a trip joins the list a trip already has for it.
  for (const [id, p] of byPlace) {
    if (p.tripId) continue;
    const home = [...byPlace.values()].find((x) => x.tripId && x.key === p.key);
    if (!home) continue;
    home.items.push(...p.items);
    byPlace.delete(id);
  }
  const places = [...byPlace.values()];
  const today_ = places.filter((p) => p.date === today);
  const later = places.filter((p) => p.date && p.date > today).sort((a, b) => a.date!.localeCompare(b.date!));
  const unplanned = places.filter((p) => !p.date).sort((a, b) => a.name.localeCompare(b.name));
  const sections: ShopSection[] = [];
  if (today_.length) sections.push({ id: "today", title: "오늘 들르는 곳", places: today_ });
  if (later.length) sections.push({ id: "later", title: "다른 날 들르는 곳", places: later });
  if (unplanned.length) sections.push({ id: "unplanned", title: "일정에 없는 곳", places: unplanned });
  if (anywhere.length) sections.push({ id: "anywhere", title: "어디서든", places: [{ key: "", name: "", items: anywhere }] });
  return sections;
}

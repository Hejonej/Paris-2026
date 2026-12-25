import type { ShoppingItem } from "./shopping";
import type { Trip } from "./data";

// 사고 싶은 것 order (decided 12-21): where and when you will be — places on today's plan first,
// then later days, then saved places not on the plan, then things you can buy anywhere.
// Plus a light kind filter (먹거리 · 뷰티 · 기념품·기타) guessed from the name, brand and memo.
const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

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

export type ShopPlace = { name: string; date?: string; items: ShoppingItem[] };
export type ShopSection = { id: "today" | "later" | "unplanned" | "anywhere"; title: string; places: ShopPlace[] };

// When each place is on the plan: the first day on or after today, else the last day before.
function planDates(trips: Pick<Trip, "id" | "days" | "deletedAt">[], today: string) {
  const out = new Map<string, Map<string, string[]>>();
  for (const t of trips) {
    if (t.deletedAt) continue;
    const m = new Map<string, string[]>();
    // A stop may be called something else than the saved place it is, which its location names.
    for (const d of t.days) for (const e of d.items) for (const k of new Set([key(e.name), key(e.location?.label || "")])) {
      if (k.length < 2) continue;
      m.set(k, [...(m.get(k) || []), d.date]);
    }
    out.set(t.id, m);
  }
  return (tripId: string | undefined, k: string) => {
    const dates = [...(tripId ? [out.get(tripId)] : [...out.values()])].flatMap((m) => m?.get(k) || []).sort();
    return dates.find((d) => d >= today);
  };
}

export function groupShopping(
  toBuy: ShoppingItem[],
  trips: Pick<Trip, "id" | "days" | "deletedAt">[],
  today: string,
  knownPlaces: string[] = [],
): ShopSection[] {
  const when = planDates(trips, today);
  const known = new Set(knownPlaces.map(key));
  const byPlace = new Map<string, ShopPlace>();
  const anywhere: ShoppingItem[] = [];
  for (const s of toBuy) {
    const name = (s.place || s.where || "").trim();
    const k = key(name);
    // A typed "where" that is a city or "어디서든" is not a place to visit.
    const isPlace = k.length >= 2 && (!!s.place || known.has(k) || !!when(s.tripId, k));
    if (!isPlace) {
      anywhere.push(s);
      continue;
    }
    const id = `${s.tripId || ""}|${k}`;
    const p = byPlace.get(id) || { name, date: when(s.tripId, k), items: [] };
    p.items.push(s);
    byPlace.set(id, p);
  }
  const places = [...byPlace.values()];
  const today_ = places.filter((p) => p.date === today);
  const later = places.filter((p) => p.date && p.date > today).sort((a, b) => a.date!.localeCompare(b.date!));
  const unplanned = places.filter((p) => !p.date).sort((a, b) => a.name.localeCompare(b.name));
  const sections: ShopSection[] = [];
  if (today_.length) sections.push({ id: "today", title: "오늘 들르는 곳", places: today_ });
  if (later.length) sections.push({ id: "later", title: "다른 날 들르는 곳", places: later });
  if (unplanned.length) sections.push({ id: "unplanned", title: "일정에 없는 곳", places: unplanned });
  if (anywhere.length) sections.push({ id: "anywhere", title: "어디서든", places: [{ name: "", items: anywhere }] });
  return sections;
}

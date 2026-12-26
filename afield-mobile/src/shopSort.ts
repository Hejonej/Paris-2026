import type { Trip } from "./data";
import type { InboxState } from "./inbox";
import { shoppingList, type ShoppingItem } from "./shopping";
import { groupShopping, type ShopPlace } from "./shoppingGroups";
import { nameKey, plainText, plannedStops, shopChain, shopKey, type ShopSort } from "./shopNames";

// 살 것을 가게별로: the traveler writes only a name; the app works out which shop on the plan sells it and
// asks once for the whole shop. An answer is remembered on the item, so the same thing is not asked again.

type Trips = Pick<Trip, "id" | "days" | "deletedAt" | "city" | "segments">[];
export type Shop = { key: string; name: string; date?: string; tripId?: string };

const PHARMACY =
  /치약|칫솔|toothpaste|유산균|프로바이오틱|probiotic|비타민|vitamin|영양제|콜라겐|collagen|마그네슘|magnesium|오메가|omega|프로폴리스|propolis|글루코사민|연고|ointment|선크림|썬크림|sunscreen|클렌저|클렌징|cleanser|세럼|serum|로션|lotion|샴푸|shampoo|헤어 ?미스트|립밤|lip balm|파스(?![가-힣])|감기약|eye drops|인공 ?눈물|여드름|acne|질 ?세정|femfresh|\bural\b|\b[vb]icks\b|빅스|vapo|cerave|세라비|세라베|la roche|라로슈|bepanthen|비판텐|thursday plantation|ogx|life-?space|라이프 ?스페이스|swisse|blackmores|블랙모어스|hylo|lucas|루카스|포포 ?크림|pawpaw|papaw|colgate|콜게이트|sukin|수킨|goat soap|hawaiian tropic|banana boat|cancer council|nature'?s way|ostelin|bio-?oil|바이오 ?오일|\bqv\b|dermal|hydralyte|berocca|베로카/;
const GROCERY =
  /초콜릿|초콜렛|초코|chocolate|whittaker|휘태커|휘테커|팀 ?탐|tim ?tam|젤리|gummy|confectionery|haribo|과자|쿠키|cookie|비스킷|biscuit|shapes|칩스|chips|crisps|사탕|캔디|candy|껌|불닭|라면|noodle|꿀(?!팁)|honey|잼(?![가-힣])|베지마이트|vegemite|시리얼|cereal|그래놀라|granola|뮤즐리|muesli|소스|sauce|치즈|cheese|견과|마카다미아|macadamia|티백|tea ?bags?|커피|coffee|비누|soap/;

const itemText = (s: Pick<ShoppingItem, "name" | "brand">) => plainText(`${s.brand} ${s.name}`);
const wanted = (s: Pick<ShoppingItem, "name" | "brand">): ShopSort | undefined => {
  const t = itemText(s);
  return PHARMACY.test(t) ? "pharmacy" : GROCERY.test(t) ? "grocery" : undefined;
};

const VAGUE = /^(호주|한국|중국|시드니|멜버른|상하이|서울|약국|드럭스토어|마트|슈퍼|슈퍼마켓|편의점|어디서든|아무데나|pharmacy|chemists?|supermarket|australia|sydney|melbourne|shanghai)$/;
/** No shop yet: nothing typed, or only a city or a kind of shop. */
export function needsShop(s: ShoppingItem, trips: Trips) {
  if (s.place || shopChain(s.where)) return false;
  const k = nameKey(s.where);
  if (!k || VAGUE.test(k)) return true;
  return trips.some((t) => [t.city, ...(t.segments || []).map((x) => x.city)].some((c) => nameKey(c || "") === k));
}

/** Shops the traveler can put things under: lists that already exist, then shopping stops ahead. */
export function shopChoices(items: ShoppingItem[], trips: Trips, today: string, known: string[] = []): Shop[] {
  const out: Shop[] = [];
  const add = (s: Shop) => {
    if (s.name && !out.some((o) => o.name === s.name || (o.key === s.key && (!s.date || !o.date || o.date <= s.date)))) out.push(s);
  };
  const lists = groupShopping(items.filter((s) => !s.boughtAt), trips, today, known)
    .filter((s) => s.id !== "anywhere")
    .flatMap((s) => s.places);
  for (const p of lists) add({ key: p.key, name: p.name, date: p.date, tripId: p.tripId });
  for (const p of plannedStops(trips, today)) if (p.shopping) add({ key: p.key, name: p.name, date: p.date, tripId: p.tripId });
  return out.sort((a, b) => (a.date || "9").localeCompare(b.date || "9"));
}

const fits = (s: ShoppingItem, shop: Shop) => !s.tripId || !shop.tripId || s.tripId === shop.tripId;

/** The shop that most likely sells this, or undefined. A brand's own shop comes first. */
export function guessShop(s: Pick<ShoppingItem, "name" | "brand"> & Partial<ShoppingItem>, shops: Shop[], items: ShoppingItem[]): Shop | undefined {
  const open = shops.filter((x) => fits(s as ShoppingItem, x) && !s.notAt?.includes(x.key));
  const own = shopChain(s.brand || "") || shopChain(s.name);
  // Aesop is sold at Aesop: with no Aesop ahead it is not guessed into a pharmacy.
  if (own) return open.find((x) => x.key === `#${own.id}`);
  const words = nameKey(`${s.brand} ${s.name}`);
  const named = open.find((x) => {
    const first = nameKey(x.name.trim().split(/\s+/)[0]);
    return first.length >= 4 && !shopChain(x.name) && words.startsWith(first);
  });
  if (named) return named;
  const brand = brandOf(s);
  if (brand) {
    const beside = items.find((o) => o.id !== s.id && brandOf(o) === brand && shopKey(o.place || o.where).startsWith("#") && shopKey(o.place || o.where) !== "#dutyfree");
    const shop = beside && open.find((x) => x.key === shopKey(beside.place || beside.where));
    if (shop) return shop;
  }
  const sort = wanted(s);
  return sort && open.find((x) => shopChain(x.name)?.sort === sort);
}

export type ShopOffer = { shop: Shop; items: ShoppingItem[] };
/** One offer per shop, the soonest shop first. */
export function shopOffers(items: ShoppingItem[], trips: Trips, today: string, known: string[] = []): ShopOffer[] {
  const shops = shopChoices(items, trips, today, known);
  const out = new Map<Shop, ShoppingItem[]>();
  for (const s of items) {
    if (s.boughtAt || !needsShop(s, trips)) continue;
    const shop = guessShop(s, shops, items);
    if (shop) out.set(shop, [...(out.get(shop) || []), s]);
  }
  return shops.filter((s) => out.has(s)).map((shop) => ({ shop, items: out.get(shop)! }));
}

// ---- 같은 물건 ----
const BRANDS: [RegExp, string][] = [
  [/blackmores|블랙모어스/g, "blackmores"],
  [/swisse|스위스(?! ?초콜)/g, "swisse"],
  [/life[- ]?space|라이프 ?스페이스/g, "lifespace"],
  [/cerave|세라비|세라베/g, "cerave"],
  [/la roche[- ]?posay|라로슈 ?포제/g, "laroche"],
  [/aesop|이솝/g, "aesop"],
  [/bepanthen|비판텐/g, "bepanthen"],
  [/whittaker[’']?s?|휘태커스?|휘테커스?/g, "whittakers"],
  [/colgate|콜게이트/g, "colgate"],
  [/vicks|bicks|빅스/g, "vicks"],
  [/ogx/g, "ogx"],
];
const TERMS: [RegExp, string][] = [
  [/마그네슘/g, "magnesium"], [/글리시네이트|글리시네이드/g, "glycinate"],
  [/슈가|슈거/g, "sugar"], [/밸런스|발란스|발런스/g, "balance"],
  [/유산균|프로바이오틱스?|probiotics/g, "probiotic"], [/여성용?|women'?s?/g, "women"],
  [/비타민/g, "vitamin"], [/콜라겐/g, "collagen"], [/치약|tooth ?paste/g, "toothpaste"],
  [/클렌저|클렌징/g, "cleanser"], [/세럼/g, "serum"], [/아이/g, "eye"], [/연고/g, "ointment"],
  [/초콜릿|초콜렛/g, "chocolate"], [/라즈베리/g, "raspberry"], [/크랜베리/g, "cranberry"], [/샴푸/g, "shampoo"],
  [/헤어/g, "hair"], [/미스트/g, "mist"], [/크림/g, "cream"], [/핸드/g, "hand"], [/수면/g, "sleep"],
];
const FILLER = new Set(["ultiboost", "for", "of", "the", "with", "and", "호주", "추천", "선물", "선물용", "개", "tablets", "capsules", "ml", "g", "mg"]);
function brandOf(s: Pick<ShoppingItem, "name" | "brand">) {
  const t = itemText(s);
  return BRANDS.find(([re]) => t.search(re) >= 0)?.[1] || nameKey(s.brand);
}
function productWords(s: Pick<ShoppingItem, "name" | "brand">) {
  let t = plainText(s.name);
  for (const [re] of BRANDS) t = t.replace(re, " ");
  for (const [re, to] of TERMS) t = t.replace(re, ` ${to} `);
  const own = nameKey(s.brand);
  return new Set(t.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^\d/.test(w) && !FILLER.has(w) && w !== own));
}
/** Probably the same product written twice (Korean and English, or short and full). Only ever a question. */
export function looksSame(a: ShoppingItem, b: ShoppingItem) {
  const [x, y] = [brandOf(a), brandOf(b)];
  if (x && y && x !== y) return false;
  const [short, long] = [productWords(a), productWords(b)].sort((p, q) => p.size - q.size);
  if (!short.size || ![...short].every((w) => long.has(w))) return false;
  return (!!x && x === y) || short.size >= 2 || short.size === long.size;
}
/** The first pair in one shop's list that may be the same product and was not already answered. */
export function samePair(places: ShopPlace[]): [ShoppingItem, ShoppingItem] | undefined {
  for (const p of places)
    for (let i = 0; i < p.items.length; i++)
      for (let j = i + 1; j < p.items.length; j++) {
        const [a, b] = [p.items[i], p.items[j]];
        if (a.notSame?.includes(b.id) || b.notSame?.includes(a.id) || !fits(a, { key: "", name: "", tripId: b.tripId })) continue;
        if (looksSame(a, b)) return [a, b];
      }
}

// ---- changes; each returns what the items were, so it can be taken back ----
export type ShopChange = { state: InboxState; before: ShoppingItem[] };
const patchItems = (state: InboxState, ids: string[], fn: (s: ShoppingItem) => ShoppingItem): ShopChange => {
  const list = shoppingList(state);
  return {
    before: list.filter((s) => ids.includes(s.id)),
    state: { ...state, shopping: list.map((s) => (ids.includes(s.id) ? fn(s) : s)) },
  };
};
/** Puts `ids` under the shop, and remembers that `not` are not bought there. */
export function putAtShop(state: InboxState, ids: string[], not: string[], shop: Shop): ShopChange {
  return patchItems(state, [...ids, ...not], (s) => {
    if (!ids.includes(s.id)) return { ...s, notAt: [...new Set([...(s.notAt || []), shop.key])] };
    const { place: _place, notAt, ...rest } = s;
    const others = (notAt || []).filter((k) => k !== shop.key);
    return {
      ...rest,
      where: shop.name.slice(0, 80),
      ...(others.length ? { notAt: others } : {}),
      ...(s.tripId || shop.tripId ? { tripId: s.tripId || shop.tripId } : {}),
    };
  });
}
export function keepApart(state: InboxState, a: string, b: string): ShopChange {
  return patchItems(state, [a], (s) => ({ ...s, notSame: [...new Set([...(s.notSame || []), b])] }));
}
/** Two into one: the fuller entry stays, and nothing written or photographed on the other is lost. */
export function mergeSame(state: InboxState, aId: string, bId: string): ShopChange & { kept?: ShoppingItem } {
  const list = shoppingList(state);
  const a = list.find((s) => s.id === aId);
  const b = list.find((s) => s.id === bId);
  if (!a || !b || a === b) return { state, before: [] };
  const weight = (s: ShoppingItem) => (s.photos?.length ? 4 : 0) + (s.sourceUrl ? 2 : 0) + (s.note ? 1 : 0);
  const [keep, drop] = weight(b) > weight(a) ? [b, a] : [a, b];
  const note = [keep.note, nameKey(drop.name) === nameKey(keep.name) ? "" : drop.name, drop.note && !keep.note.includes(drop.note) ? drop.note : ""]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1000);
  const photos = [...new Set([...(keep.photos || []), ...(drop.photos || [])])].slice(0, 6);
  const kept: ShoppingItem = {
    ...keep,
    brand: keep.brand || drop.brand,
    note,
    addedAt: keep.addedAt < drop.addedAt ? keep.addedAt : drop.addedAt,
    ...(keep.tripId || drop.tripId ? { tripId: keep.tripId || drop.tripId } : {}),
    ...(photos.length ? { photos } : {}),
    // The same list pasted again must not bring the merged one back.
    alsoNamed: [...new Set([...(keep.alsoNamed || []), ...(drop.alsoNamed || []), drop.brand + drop.name])],
  };
  if (!kept.sourceUrl && drop.sourceUrl)
    Object.assign(kept, { sourceUrl: drop.sourceUrl, platform: drop.platform, sourceItemId: drop.sourceItemId, candidateId: drop.candidateId });
  return {
    kept,
    before: [a, b],
    state: { ...state, shopping: list.filter((s) => s.id !== drop.id).map((s) => (s.id === keep.id ? kept : s)) },
  };
}
export function restoreItems(state: InboxState, before: ShoppingItem[]): InboxState {
  const list = shoppingList(state);
  const old = new Map(before.map((s) => [s.id, s]));
  const gone = before.filter((s) => !list.some((x) => x.id === s.id));
  return { ...state, shopping: [...gone, ...list.map((s) => old.get(s.id) || s)] };
}

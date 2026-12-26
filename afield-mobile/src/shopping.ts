import { placeNoteFromCaption, stableId } from "./instagram";
import type { SourcePlatform } from "./data";
import type { InboxState } from "./inbox";
import { shopKey } from "./shopNames";

// 쇼핑템: things to buy that SNS "쇼핑템 추천" posts mention, or the user types in. Kept next to
// the share inbox (same storage key, optional `shopping` list) so older app versions still load
// the inbox and the trips list is never touched. A shopping item may belong to a trip or to none.
export type ShoppingItem = {
  id: string;
  name: string;
  brand: string;
  // Where to buy it: a shop, a mall, a city. Free text the user can change.
  where: string;
  note: string;
  tripId?: string;
  // The shared post it came from, and which of its candidates it was.
  sourceItemId?: string;
  candidateId?: string;
  // The saved place that sells it (a place name from the same post), so the place and the item link.
  place?: string;
  sourceUrl: string;
  platform?: SourcePlatform;
  addedAt: string;
  // Set when the user checks it off as bought.
  boughtAt?: string;
  // Product photos: private file:// copies on this device (picked or from the screenshot it was read from).
  photos?: string[];
  // Answers already given, so they are not asked again: shops this is not bought at (shopKey), items
  // that look alike but are not the same, and names merged into this one.
  notAt?: string[];
  notSame?: string[];
  alsoNamed?: string[];
};
export type ShoppingInput = {
  name: string;
  brand?: string;
  where?: string;
  note?: string;
  tripId?: string;
  sourceItemId?: string;
  place?: string;
  photos?: string[];
};
export const MAX_SHOPPING_PHOTOS = 6;
const photoList = (list: string[] | undefined) =>
  [...new Set((list || []).filter((u) => typeof u === "string" && /^file:\/\//.test(u)))].slice(0, MAX_SHOPPING_PHOTOS);

const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
const one = (s: string | undefined, max: number) => (s || "").trim().replace(/\s+/g, " ").slice(0, max);
const text = (s: string | undefined, max: number) => (s || "").trim().slice(0, max);

export const shoppingList = (state: InboxState): ShoppingItem[] => state.shopping || [];

function newId(list: ShoppingItem[], seed: string) {
  let id = "shop-" + stableId(seed);
  while (list.some((s) => s.id === id)) id += "x";
  return id;
}
function sameThing(a: { name: string; brand: string }, b: { name: string; brand: string }) {
  return key(a.name) === key(b.name) && key(a.brand) === key(b.brand);
}

// Direct add (from the shopping tab, a trip, or a post). Same name+brand still to buy → not doubled.
export function addShopping(state: InboxState, input: ShoppingInput, now: string) {
  const name = one(input.name, 90);
  if (name.length < 1) return { state, ok: false, message: "상품 이름을 입력해 주세요." };
  const brand = one(input.brand, 60);
  const list = shoppingList(state);
  const dup = list.find((s) => !s.boughtAt && sameThing(s, { name, brand }));
  if (dup) return { state, ok: false, message: "이미 쇼핑 리스트에 있어요." };
  const source = input.sourceItemId ? state.items.find((i) => i.id === input.sourceItemId) : undefined;
  const item: ShoppingItem = {
    id: newId(list, [now, name, brand].join("|")),
    name,
    brand,
    where: one(input.where, 80),
    note: text(input.note, 1000),
    tripId: input.tripId || undefined,
    ...(one(input.place, 90) ? { place: one(input.place, 90) } : {}),
    sourceItemId: source?.id,
    sourceUrl: source?.post.url || "",
    platform: source?.post.platform,
    addedAt: now,
    ...(photoList(input.photos).length ? { photos: photoList(input.photos) } : {}),
  };
  return {
    ok: true,
    id: item.id,
    message: `쇼핑 리스트에 ‘${name}’을(를) 담았어요.`,
    state: { ...state, shopping: [item, ...list] },
  };
}

// Candidates the post reader found are sometimes products, not places. They move to the shopping
// list with the post's own words about them as the memo, and leave the place review.
export function candidatesToShopping(
  state: InboxState,
  itemId: string,
  candidateIds: string[],
  opts: { where?: string; tripId?: string },
  now: string,
) {
  const source = state.items.find((i) => i.id === itemId);
  if (!source) return { state, ok: false, message: "보관함 항목을 찾을 수 없어요.", added: 0 };
  const chosen = source.post.candidates.filter((c) => candidateIds.includes(c.id));
  if (!chosen.length) return { state, ok: false, message: "쇼핑템으로 옮길 항목을 골라 주세요.", added: 0 };
  const list = [...shoppingList(state)];
  const others = source.post.candidates.map((c) => c.name);
  let added = 0;
  for (const c of chosen) {
    if (list.some((s) => s.sourceItemId === itemId && s.candidateId === c.id)) continue;
    const note = placeNoteFromCaption(source.post.caption, c.name, others) || (c.evidence || "");
    list.unshift({
      id: newId(list, [itemId, c.id].join("|")),
      name: one(c.name, 90),
      brand: "",
      where: one(opts.where, 80),
      note: text(note, 1000),
      tripId: opts.tripId || undefined,
      sourceItemId: itemId,
      candidateId: c.id,
      sourceUrl: source.post.url,
      platform: source.post.platform,
      addedAt: now,
    });
    added++;
  }
  const ids = new Set(chosen.map((c) => c.id));
  return {
    ok: true,
    added,
    message: `쇼핑템 ${chosen.length}개를 쇼핑 리스트에 담았어요.`,
    state: {
      ...state,
      shopping: list,
      items: state.items.map((i) =>
        i.id === itemId ? { ...i, shopped: [...new Set([...(i.shopped || []), ...ids])] } : i,
      ),
    },
  };
}

export function updateShopping(state: InboxState, id: string, patch: Partial<ShoppingInput>) {
  const list = shoppingList(state);
  const old = list.find((s) => s.id === id);
  if (!old) return { state, ok: false, message: "쇼핑템을 찾을 수 없어요." };
  const name = patch.name === undefined ? old.name : one(patch.name, 90);
  if (!name) return { state, ok: false, message: "상품 이름을 입력해 주세요." };
  const next: ShoppingItem = {
    ...old,
    name,
    brand: patch.brand === undefined ? old.brand : one(patch.brand, 60),
    where: patch.where === undefined ? old.where : one(patch.where, 80),
    note: patch.note === undefined ? old.note : text(patch.note, 1000),
    tripId: patch.tripId === undefined ? old.tripId : patch.tripId || undefined,
    photos: patch.photos === undefined ? old.photos : photoList(patch.photos).length ? photoList(patch.photos) : undefined,
  };
  if (!next.photos) delete next.photos;
  // A shop typed by hand wins over the place the post named, or the item would stay in the old list.
  if (next.place && next.where !== old.where && key(next.where) !== key(next.place)) delete next.place;
  return { state: { ...state, shopping: list.map((s) => (s.id === id ? next : s)) }, ok: true, message: "저장했어요." };
}

export function setBought(state: InboxState, id: string, bought: boolean, now: string) {
  const list = shoppingList(state);
  const item = list.find((s) => s.id === id);
  if (!item) return { state, ok: false, message: "쇼핑템을 찾을 수 없어요." };
  return {
    ok: true,
    message: bought ? `‘${item.name}’ 구매완료!` : `‘${item.name}’을(를) 다시 살 것으로 돌렸어요.`,
    state: { ...state, shopping: list.map((s) => (s.id === id ? { ...s, boughtAt: bought ? now : undefined } : s)) },
  };
}

// Removing an item that came from a post's candidate puts that candidate back in the place review.
export function removeShopping(state: InboxState, id: string) {
  const list = shoppingList(state);
  const item = list.find((s) => s.id === id);
  if (!item) return { state, ok: false, message: "쇼핑템을 찾을 수 없어요." };
  return {
    ok: true,
    message: `‘${item.name}’을(를) 쇼핑 리스트에서 지웠어요.`,
    state: {
      ...state,
      shopping: list.filter((s) => s.id !== id),
      items: item.candidateId
        ? state.items.map((i) =>
            i.id === item.sourceItemId ? { ...i, shopped: (i.shopped || []).filter((c) => c !== item.candidateId) } : i,
          )
        : state.items,
    },
  };
}

// Not bought first (oldest first, the order they were planned), then bought (most recent first).
export function sortShopping(list: ShoppingItem[]) {
  const toBuy = list.filter((s) => !s.boughtAt).sort((a, b) => (a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : 0));
  const bought = list.filter((s) => s.boughtAt).sort((a, b) => (a.boughtAt! < b.boughtAt! ? 1 : -1));
  return { toBuy, bought };
}
export function shoppingCounts(state: InboxState, tripId?: string) {
  const list = shoppingList(state).filter((s) => tripId === undefined || s.tripId === tripId);
  const bought = list.filter((s) => s.boughtAt).length;
  return { total: list.length, bought, left: list.length - bought };
}

const str = (v: unknown) => typeof v === "string";
const optStr = (v: unknown) => v === undefined || typeof v === "string";
export function validShopping(list: unknown): list is ShoppingItem[] {
  return (
    Array.isArray(list) &&
    list.every(
      (s: any) =>
        !!s &&
        str(s.id) &&
        str(s.name) &&
        str(s.brand) &&
        str(s.where) &&
        str(s.note) &&
        str(s.sourceUrl) &&
        str(s.addedAt) &&
        optStr(s.tripId) &&
        optStr(s.sourceItemId) &&
        optStr(s.candidateId) &&
        optStr(s.place) &&
        optStr(s.platform) &&
        optStr(s.boughtAt) &&
        [s.notAt, s.notSame, s.alsoNamed].every((l) => l === undefined || (Array.isArray(l) && l.every(str))) &&
        (s.photos === undefined || (Array.isArray(s.photos) && s.photos.every(str))),
    )
  );
}

// What the screenshot reader found: products to review before they go on the list.
export type ProductDraft = { name: string; brand: string; where: string; note: string; imageIds: string[] };
export function normalizeProducts(raw: unknown, imageIds: string[]): ProductDraft[] {
  const list = Array.isArray((raw as any)?.products) ? (raw as any).products : [];
  const known = new Set(imageIds);
  const out: ProductDraft[] = [];
  for (const p of list.slice(0, 40)) {
    if (!p || typeof p !== "object") continue;
    const name = one(typeof p.name === "string" ? p.name : "", 90);
    if (!name) continue;
    const brand = one(typeof p.brand === "string" ? p.brand : "", 60);
    if (out.some((o) => sameThing(o, { name, brand }))) continue;
    out.push({
      name,
      brand,
      where: one(typeof p.where === "string" ? p.where : "", 80),
      note: text(typeof p.note === "string" ? p.note : "", 500),
      imageIds: Array.isArray(p.imageIds) ? p.imageIds.filter((x: unknown) => typeof x === "string" && known.has(x)) : [],
    });
  }
  return out;
}
// Adds the chosen drafts; each gets the screenshot(s) it was read from as its photo.
export function addProducts(
  state: InboxState,
  drafts: ProductDraft[],
  media: { id: string; uri: string }[],
  opts: { tripId?: string; where?: string; sourceItemId?: string },
  now: string,
) {
  let next = state;
  let added = 0;
  let skipped = 0;
  for (const d of drafts) {
    const photos = d.imageIds.map((id) => media.find((m) => m.id === id)?.uri || "").filter(Boolean);
    const r = addShopping(
      next,
      { name: d.name, brand: d.brand, where: d.where || opts.where, note: d.note, tripId: opts.tripId, sourceItemId: opts.sourceItemId, photos },
      now,
    );
    if (r.ok) {
      next = r.state;
      added++;
    } else skipped++;
  }
  return {
    state: next,
    ok: added > 0,
    added,
    message: added
      ? `쇼핑템 ${added}개를 담았어요.${skipped ? ` ${skipped}개는 이미 있어요.` : ""}`
      : "이미 쇼핑 리스트에 있는 것들이에요.",
  };
}

// Things to buy at one place: linked by the post reader (`place`) or typed as the shop (`where`), in any
// way of writing the same chain. What was written for another branch on the plan (`otherStops`) stays
// with that branch. Items of another trip stay out; items with no trip show everywhere that place is.
export function placeShopping(
  list: ShoppingItem[],
  placeName: string | (string | undefined)[],
  tripId?: string,
  otherStops: string[] = [],
) {
  const given = [placeName].flat().map((n) => n || "");
  const names = new Set(given.map(key).filter((k) => k.length >= 2));
  if (!names.size) return [];
  const chains = new Set(given.map(shopKey).filter((k) => k.startsWith("#")));
  const elsewhere = new Set(otherStops.map(key).filter((k) => !names.has(k)));
  const here = (name: string) => {
    const k = key(name);
    return names.has(k) || (!elsewhere.has(k) && chains.has(shopKey(name)));
  };
  return list.filter((s) => (here(s.place || "") || here(s.where)) && (!s.tripId || !tripId || s.tripId === tripId));
}

export type PlaceShoppingInput = { name: string; note?: string; bought?: boolean; place: string };
/**
 * A whole list for the places of one trip, in the order given. An item already on the list for that
 * place, bought or not, is left as it is, so the same list can come in twice.
 */
export function newPlaceShopping(list: ShoppingItem[], inputs: PlaceShoppingInput[], tripId: string): PlaceShoppingInput[] {
  const seen = new Set(list.filter((s) => !s.tripId || s.tripId === tripId).flatMap((s) => [s.brand + s.name, ...(s.alsoNamed || [])].map((n) => `${key(n)}|${key(s.place || s.where)}`)));
  const out: PlaceShoppingInput[] = [];
  for (const x of inputs) {
    const item = { ...x, name: one(x.name, 90), place: one(x.place, 90) };
    const id = `${key(item.name)}|${key(item.place)}`;
    if (!item.name || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}
export function addPlaceShopping(state: InboxState, inputs: PlaceShoppingInput[], tripId: string, now: string) {
  const list = shoppingList(state);
  const fresh: ShoppingItem[] = [];
  for (const { name, place, ...x } of newPlaceShopping(list, inputs, tripId))
    fresh.push({
      id: newId([...list, ...fresh], ["place", tripId, place, name].join("|")),
      name,
      brand: "",
      where: one(place, 80),
      note: text(x.note, 1000),
      tripId,
      ...(place ? { place } : {}),
      sourceUrl: "",
      addedAt: now,
      ...(x.bought ? { boughtAt: now } : {}),
    });
  return { state: fresh.length ? { ...state, shopping: [...fresh, ...list] } : state, added: fresh.length };
}

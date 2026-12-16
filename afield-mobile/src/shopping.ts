import { placeNoteFromCaption, stableId } from "./instagram";
import type { SourcePlatform } from "./data";
import type { InboxState } from "./inbox";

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
  sourceUrl: string;
  platform?: SourcePlatform;
  addedAt: string;
  // Set when the user checks it off as bought.
  boughtAt?: string;
};
export type ShoppingInput = {
  name: string;
  brand?: string;
  where?: string;
  note?: string;
  tripId?: string;
  sourceItemId?: string;
};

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
    note: text(input.note, 500),
    tripId: input.tripId || undefined,
    sourceItemId: source?.id,
    sourceUrl: source?.post.url || "",
    platform: source?.post.platform,
    addedAt: now,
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
      note: text(note, 500),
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
    note: patch.note === undefined ? old.note : text(patch.note, 500),
    tripId: patch.tripId === undefined ? old.tripId : patch.tripId || undefined,
  };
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
        optStr(s.platform) &&
        optStr(s.boughtAt),
    )
  );
}

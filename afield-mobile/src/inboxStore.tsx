import React, { createContext, useContext, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  INBOX_KEY,
  emptyInbox,
  validInbox,
  createInboxItem,
  sharedError,
  addInboxItem,
  openTripPost,
  addInboxCandidate,
  attachInboxMedia,
  applyInboxExtraction,
  rejectCandidates,
  undoDecision,
  archiveItem,
  deleteItem,
  saveToLibrary,
  markSavedToTrip,
  libraryPost,
  libraryCandidateId,
  markLibraryLinked,
  unlinkLibrary,
  removeLibraryPlace,
} from "./inbox";
import type { InboxItem, InboxState, SharedInput } from "./inbox";
import { addPlaceShopping, addProducts, addShopping, candidatesToShopping, updateShopping, setBought, removeShopping } from "./shopping";
import type { PlaceShoppingInput, ShoppingInput, ProductDraft } from "./shopping";
import { keepApart, mergeSame, putAtShop, restoreItems, type Shop } from "./shopSort";
import type { ShoppingItem } from "./shopping";
import { applyPostReading, saveLines, saveReading } from "./postReading";
import type { ReadProduct, ReadTip } from "./postReading";
import type { ExtractionResult } from "./capture";
import type { ExtractionOutcome } from "./capture";
import { extractionMessage } from "./capture";
import { mergeInbox } from "./backup";
import { useTrips } from "./store";
import type { CaptureMedia, CaptureSource, InspirationPost } from "./data";

type Result = { ok: boolean; message: string; itemId?: string; candidateId?: string };
type ShopResult = Result & { before?: ShoppingItem[] };
type Inbox = {
  ready: boolean;
  // The saved inbox could not be read. Nothing is written until the app restarts, so the stored
  // value is never replaced by an empty inbox.
  failed: boolean;
  error: string;
  state: InboxState;
  receive: (input: Omit<SharedInput, "now">) => Promise<Result>;
  // The item that holds the reading of a post saved in a trip (made on first use).
  openTripPost: (tripId: string, post: InspirationPost) => InboxItem | undefined;
  addCandidate: (itemId: string, name: string) => Result;
  attachMedia: (
    itemId: string,
    picked: { kind: CaptureSource["kind"]; media: CaptureMedia[]; videoDurationMs?: number },
  ) => Result;
  applyExtraction: (itemId: string, outcome: ExtractionOutcome) => Result & { added?: number };
  reject: (itemId: string, candidateIds: string[]) => Result;
  undo: (itemId: string, candidateId: string) => Result;
  archive: (itemId: string, archived?: boolean) => Result;
  remove: (itemId: string) => Result;
  toLibrary: (itemId: string, candidateIds: string[], area: string) => Result;
  toTrip: (itemId: string, candidateIds: string[], tripId: string) => Result;
  linkLibrary: (placeId: string, tripId: string) => Result;
  /** Remembers (or forgets) that these places are in the trip; the trip itself is not touched. */
  markLinked: (placeIds: string[], tripId: string, linked: boolean) => void;
  removeLibrary: (placeId: string) => Result;
  restore: (incoming: InboxState) => Result & { added?: number };
  addShopping: (input: ShoppingInput) => Result & { id?: string };
  addPlaceShopping: (inputs: PlaceShoppingInput[], tripId: string) => Result & { added?: number };
  shopCandidates: (itemId: string, candidateIds: string[], opts: { where?: string; tripId?: string }) => Result;
  editShopping: (id: string, patch: Partial<ShoppingInput>) => Result;
  setBought: (id: string, bought: boolean) => Result;
  removeShopping: (id: string) => Result;
  /** Lists by shop. `before` goes to restoreShopping to take the change back. */
  putAtShop: (ids: string[], not: string[], shop: Shop) => ShopResult;
  mergeShopping: (a: string, b: string) => ShopResult;
  keepShoppingApart: (a: string, b: string) => ShopResult;
  restoreShopping: (before: ShoppingItem[]) => Result;
  applyReading: (
    itemId: string,
    read: { result: ExtractionResult; products: ReadProduct[]; tips: ReadTip[] },
  ) => Result & { added?: number };
  saveReading: (
    itemId: string,
    pick: { products: ReadProduct[]; tips: ReadTip[]; tripId?: string; city: string; media: { id: string; uri: string }[] },
  ) => Result & { products?: number; tips?: number };
  saveLines: (
    itemId: string,
    kind: "product" | "tip",
    rows: { id: string; name: string; description?: string }[],
    opts: { tripId?: string; city: string },
  ) => Result & { products?: number; tips?: number };
  addProducts: (
    drafts: ProductDraft[],
    media: { id: string; uri: string }[],
    opts: { tripId?: string; where?: string; sourceItemId?: string },
  ) => Result;
};
const Context = createContext<Inbox | null>(null);
const blocked = {
  ok: false,
  message: "보관함을 불러오지 못해 저장을 멈췄어요. 앱을 완전히 닫았다가 다시 열어 주세요.",
};

export function InboxProvider({ children }: { children: React.ReactNode }) {
  const trips = useTrips();
  const [state, setState] = useState<InboxState>(emptyInbox);
  const current = useRef(state);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const failedRef = useRef(false);
  const queue = useRef(Promise.resolve());
  const loaded = useRef<Promise<void> | null>(null);
  if (!loaded.current)
    loaded.current = AsyncStorage.getItem(INBOX_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (!validInbox(parsed)) throw Error("invalid");
        current.current = parsed;
        setState(parsed);
      })
      .catch(() => {
        failedRef.current = true;
        setFailed(true);
      })
      .finally(() => setReady(true));

  function save(next: InboxState) {
    current.current = next;
    setState(next);
    queue.current = queue.current
      .then(() => AsyncStorage.setItem(INBOX_KEY, JSON.stringify(next)))
      .then(() => setError(""))
      .catch(() => setError("보관함을 기기에 저장하지 못했어요. 앱을 닫으면 방금 저장한 항목이 사라질 수 있어요."));
  }
  const now = () => new Date().toISOString();
  const guard = () => failedRef.current;

  const value: Inbox = {
    ready,
    failed,
    error,
    state,
    receive: async (input) => {
      await loaded.current;
      if (guard()) return blocked;
      const full = { ...input, now: now() };
      const invalid = sharedError(full);
      if (invalid) return { ok: false, message: invalid };
      const r = addInboxItem(current.current, createInboxItem(full));
      save(r.state);
      return { ok: true, message: r.message, itemId: r.itemId };
    },
    openTripPost: (tripId, post) => {
      if (guard()) return undefined;
      const r = openTripPost(current.current, tripId, post, now());
      save(r.state);
      return r.item;
    },
    addCandidate: (itemId, name) => {
      if (guard()) return blocked;
      const r = addInboxCandidate(current.current, itemId, name);
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message, candidateId: "candidateId" in r ? r.candidateId : undefined };
    },
    attachMedia: (itemId, picked) => {
      if (guard()) return blocked;
      const r = attachInboxMedia(current.current, itemId, picked, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    applyExtraction: (itemId, outcome) => {
      if (guard()) return blocked;
      const r = applyInboxExtraction(current.current, itemId, outcome);
      if (r.state !== current.current) save(r.state);
      return { ok: outcome.ok, message: extractionMessage(outcome, r.added), added: r.added };
    },
    reject: (itemId, ids) => {
      if (guard()) return blocked;
      save(rejectCandidates(current.current, itemId, ids, now()));
      return { ok: true, message: `${ids.length}개를 ‘장소 아님’으로 정리했어요.` };
    },
    undo: (itemId, candidateId) => {
      if (guard()) return blocked;
      save(undoDecision(current.current, itemId, candidateId));
      return { ok: true, message: "다시 확인할 후보로 돌렸어요. 이미 저장한 장소는 그대로 있어요." };
    },
    archive: (itemId, archived = true) => {
      if (guard()) return blocked;
      save(archiveItem(current.current, itemId, now(), archived));
      return { ok: true, message: archived ? "정리 완료로 옮겼어요." : "다시 확인할 목록으로 옮겼어요." };
    },
    remove: (itemId) => {
      if (guard()) return blocked;
      save(deleteItem(current.current, itemId));
      return { ok: true, message: "보관함에서 지웠어요. 이미 저장한 장소는 그대로 있어요." };
    },
    toLibrary: (itemId, ids, area) => {
      if (guard()) return blocked;
      const r = saveToLibrary(current.current, itemId, ids, area, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    toTrip: (itemId, ids, tripId) => {
      if (guard()) return blocked;
      const item = current.current.items.find((i) => i.id === itemId);
      if (!item) return { ok: false, message: "보관함 항목을 찾을 수 없어요." };
      if (!ids.length) return { ok: false, message: "저장할 장소를 골라 주세요." };
      // Trip first: the inbox is marked only once the trip actually holds the places.
      const r = trips.importShared(tripId, item.post, ids);
      if (!r.ok) return r;
      save(markSavedToTrip(current.current, itemId, ids, tripId, now()));
      return { ok: true, message: r.message };
    },
    linkLibrary: (placeId, tripId) => {
      if (guard()) return blocked;
      const place = current.current.library.find((p) => p.id === placeId);
      const post = libraryPost(current.current, placeId);
      if (!place || !post) return { ok: false, message: "보관함 장소를 찾을 수 없어요." };
      const r = trips.importShared(tripId, post, [libraryCandidateId(post, place.name)]);
      if (!r.ok) return r;
      save(markLibraryLinked(current.current, placeId, tripId));
      return { ok: true, message: r.message };
    },
    markLinked: (ids, tripId, linked) => {
      if (guard() || !ids.length) return;
      save(
        linked
          ? ids.reduce((s, id) => markLibraryLinked(s, id, tripId), current.current)
          : unlinkLibrary(current.current, ids, tripId),
      );
    },
    removeLibrary: (placeId) => {
      if (guard()) return blocked;
      save(removeLibraryPlace(current.current, placeId));
      return { ok: true, message: "내 보관함에서 지웠어요. 여행에 연결한 장소는 그대로 있어요." };
    },
    restore: (incoming) => {
      if (guard()) return blocked;
      const r = mergeInbox(current.current, incoming);
      if (r.added) save(r.inbox);
      return { ok: true, added: r.added, message: r.added ? `보관함 항목 ${r.added}개를 가져왔어요.` : "" };
    },
    addShopping: (input) => {
      if (guard()) return blocked;
      const r = addShopping(current.current, input, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message, id: "id" in r ? r.id : undefined };
    },
    addPlaceShopping: (inputs, tripId) => {
      if (guard()) return blocked;
      const r = addPlaceShopping(current.current, inputs, tripId, now());
      if (r.added) save(r.state);
      return { ok: true, added: r.added, message: `살 것 ${r.added}개를 담았어요.` };
    },
    shopCandidates: (itemId, ids, opts) => {
      if (guard()) return blocked;
      const r = candidatesToShopping(current.current, itemId, ids, opts, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    editShopping: (id, patch) => {
      if (guard()) return blocked;
      const r = updateShopping(current.current, id, patch);
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    setBought: (id, bought) => {
      if (guard()) return blocked;
      const r = setBought(current.current, id, bought, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    applyReading: (itemId, read) => {
      if (guard()) return blocked;
      const r = applyPostReading(current.current, itemId, read, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message, added: r.added };
    },
    saveReading: (itemId, pick) => {
      if (guard()) return blocked;
      const r = saveReading(current.current, itemId, pick, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message, products: r.products, tips: r.tips };
    },
    saveLines: (itemId, kind, rows, opts) => {
      if (guard()) return blocked;
      const r = saveLines(current.current, itemId, kind, rows, opts, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message, products: r.products, tips: r.tips };
    },
    addProducts: (drafts, media, opts) => {
      if (guard()) return blocked;
      const r = addProducts(current.current, drafts, media, opts, now());
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
    putAtShop: (ids, not, shop) => {
      if (guard()) return blocked;
      const r = putAtShop(current.current, ids, not, shop);
      save(r.state);
      return { ok: true, before: r.before, message: ids.length ? `${shop.name}에 ${ids.length}개를 넣었어요.` : `${shop.name}에서 살 것이 아닌 걸로 기억할게요.` };
    },
    mergeShopping: (a, b) => {
      if (guard()) return blocked;
      const r = mergeSame(current.current, a, b);
      if (!r.kept) return { ok: false, message: "쇼핑템을 찾을 수 없어요." };
      save(r.state);
      return { ok: true, before: r.before, message: `‘${r.kept.name}’ 하나로 합쳤어요.` };
    },
    keepShoppingApart: (a, b) => {
      if (guard()) return blocked;
      const r = keepApart(current.current, a, b);
      save(r.state);
      return { ok: true, before: r.before, message: "따로 둘게요." };
    },
    restoreShopping: (before) => {
      if (guard()) return blocked;
      save(restoreItems(current.current, before));
      return { ok: true, message: "되돌렸어요." };
    },
    removeShopping: (id) => {
      if (guard()) return blocked;
      const r = removeShopping(current.current, id);
      if (r.ok) save(r.state);
      return { ok: r.ok, message: r.message };
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
// For pieces that also render outside the provider (tests mount single screens): null, never a throw.
export function useOptionalInbox() {
  return useContext(Context);
}
export function useInbox() {
  const v = useContext(Context);
  if (!v) throw Error("InboxProvider missing");
  return v;
}

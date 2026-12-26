import React, { useRef, useState } from "react";
import { View, Text, Pressable, Linking, Image, ScrollView, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Action, Field } from "./ui";
import { ui } from "./theme";
import { useInbox, useOptionalInbox } from "./inboxStore";
import { useTrips } from "./store";
import { Chip } from "./inboxUI";
import { platformLabel } from "./capture";
import { shoppingList, sortShopping, placeShopping, MAX_SHOPPING_PHOTOS } from "./shopping";
import { Ionicons } from "@expo/vector-icons";
import { tripPlaces } from "./data";
import { groupShopping, shopKind, SHOP_KINDS } from "./shoppingGroups";
import type { ShopKind } from "./shoppingGroups";
import { localToday } from "./planner";
import { plannedStops } from "./shopNames";
import { guessShop, needsShop, samePair, shopChoices, shopOffers, type Shop } from "./shopSort";
import { SamePairCard, ShopChips, ShopOfferCard, ShopPickSheet } from "./shopSortUI";
import type { ShoppingItem, ShoppingInput, ProductDraft } from "./shopping";
import { pickPhotos, uploadImages } from "./captureMedia";
import { requestProductExtraction, MAX_PRODUCT_IMAGES } from "./productExtraction";
import type { CaptureMedia } from "./data";

const errText = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as any).message) : "사진을 읽지 못했어요.");

// Reads products off screenshots. The photos are kept either way; on failure the caller can still
// attach them to an item the user names.
export async function readProducts(
  media: CaptureMedia[],
  city: string,
  onBusy: (label: string) => void,
): Promise<{ drafts: ProductDraft[]; message: string }> {
  try {
    onBusy("사진 준비 중");
    const images = await uploadImages(media.slice(0, MAX_PRODUCT_IMAGES));
    onBusy("쇼핑템 찾는 중 (최대 1분)");
    const drafts = await requestProductExtraction(images, { city });
    return {
      drafts,
      message: drafts.length ? `쇼핑템 ${drafts.length}개를 찾았어요. 담을 것만 남기고 눌러 주세요.` : "사진에서 상품을 찾지 못했어요. 직접 적어 주세요.",
    };
  } catch (e) {
    return { drafts: [], message: errText(e) };
  }
}

export function PhotoStrip({
  photos,
  size = 64,
  onRemove,
  onAdd,
}: {
  photos: string[];
  size?: number;
  onRemove?: (uri: string) => void;
  onAdd?: () => void;
}) {
  if (!photos.length && !onAdd) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 6 }}>
      {photos.map((uri) => (
        <View key={uri}>
          <Image source={{ uri }} accessibilityLabel="상품 사진" style={{ width: size, height: size, borderRadius: 6, backgroundColor: ui.line }} />
          {onRemove && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="사진 빼기"
              hitSlop={8}
              onPress={() => onRemove(uri)}
              style={{ position: "absolute", top: 2, right: 2, width: 20, height: 20, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ color: "white", fontSize: 12, fontWeight: "700" }}>×</Text>
            </Pressable>
          )}
        </View>
      ))}
      {onAdd && photos.length < MAX_SHOPPING_PHOTOS && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="상품 사진 추가"
          onPress={onAdd}
          style={{ width: size, height: size, borderRadius: 6, borderWidth: 1, borderColor: ui.line, borderStyle: "dashed", alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, color: ui.muted }}>＋ 사진</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

// Products the reader found, all picked by default; only the ones left checked are added.
export function ProductReview({
  drafts,
  media,
  onAdd,
  onCancel,
}: {
  drafts: ProductDraft[];
  media: CaptureMedia[];
  onAdd: (chosen: ProductDraft[]) => void;
  onCancel: () => void;
}) {
  const [off, setOff] = useState<Set<number>>(new Set());
  const chosen = drafts.filter((_, i) => !off.has(i));
  return (
    <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: ui.line, paddingVertical: 6, marginVertical: 8 }}>
      {drafts.map((d, i) => {
        const on = !off.has(i);
        const photo = media.find((m) => d.imageIds.includes(m.id))?.uri;
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => {
              const next = new Set(off);
              on ? next.add(i) : next.delete(i);
              setOff(next);
            }}
            style={{ flexDirection: "row", gap: 10, paddingVertical: 8, alignItems: "flex-start" }}
          >
            <View style={{ width: 20, height: 20, marginTop: 1, borderRadius: 4, borderWidth: 1.5, borderColor: on ? ui.ink : ui.muted, backgroundColor: on ? ui.ink : "transparent", alignItems: "center", justifyContent: "center" }}>
              {on && <Text style={{ color: ui.surface, fontSize: 16, fontWeight: "700" }}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, color: ui.ink }}>
                {d.name}
                {d.brand ? <Text style={{ color: ui.muted }}>{`  ${d.brand}`}</Text> : null}
              </Text>
              {!!d.where && <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>{d.where}</Text>}
              {!!d.note && <Text numberOfLines={3} style={{ fontSize: 16, color: ui.ink, marginTop: 2, lineHeight: 22 }}>{d.note}</Text>}
            </View>
            {!!photo && <Image source={{ uri: photo }} style={{ width: 44, height: 44, borderRadius: 6, backgroundColor: ui.line }} />}
          </Pressable>
        );
      })}
      <Action title={chosen.length ? `${chosen.length}개 쇼핑 리스트에 담기` : "담을 쇼핑템을 골라 주세요"} tone="primary" disabled={!chosen.length} onPress={() => onAdd(chosen)} />
      <Action title="취소" tone="link" onPress={onCancel} />
    </View>
  );
}

// "all" | "none" (여행 미정) | a trip id
export type ShoppingFilter = string;

export function BoughtBox({ item, onToggle }: { item: ShoppingItem; onToggle: () => void }) {
  const on = !!item.boughtAt;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${item.name} 구매완료`}
      accessibilityState={{ checked: on }}
      hitSlop={10}
      onPress={onToggle}
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: on ? ui.ink : ui.muted,
        backgroundColor: on ? ui.ink : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {on && <Text style={{ color: ui.surface, fontSize: 16, fontWeight: "700" }}>✓</Text>}
    </Pressable>
  );
}

// One dense row: ○ name · brand / where · trip · source / memo.
// The saved place that sells this item, in its trip (or any trip when the item has none).
function usePlaceLink(item: ShoppingItem) {
  const router = useRouter();
  const { trips } = useTrips();
  const name = item.place || item.where;
  if (!name) return null;
  const k = name.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  if (k.length < 2) return null;
  for (const t of trips.filter((t) => !t.deletedAt && (!item.tripId || t.id === item.tripId))) {
    const p = tripPlaces(t).find((x) => x.name.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === k);
    if (p)
      return {
        name: p.name,
        open: () => router.push({ pathname: "/trip/[tripId]/place/[placeId]", params: { tripId: t.id, placeId: p.id } }),
      };
  }
  return item.place ? { name: item.place, open: undefined } : null;
}

const STOP_ROWS = 6;
// 일정의 장소를 펼쳤을 때 '살 것': the same list as on the place screen, ticked right there. A long
// one shows its first rows until opened.
export function StopShopping({ items, name, shop, tripId }: { items: ShoppingItem[]; name: string; shop: string; tripId: string }) {
  const inbox = useOptionalInbox();
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  if (!inbox || !items.length) return null;
  const { toBuy, bought } = sortShopping(items);
  const rows = [...toBuy, ...bought];
  const long = rows.length > STOP_ROWS + 1;
  return (
    <View style={{ marginTop: 8, marginBottom: 4 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>{toBuy.length ? `살 것 ${toBuy.length}` : "다 샀어요"}</Text>
      {(long && !all ? rows.slice(0, STOP_ROWS) : rows).map((x) => (
        <ShopCheck key={x.id} item={x} onToggle={() => inbox.setBought(x.id, !x.boughtAt)} />
      ))}
      {long && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name} 살 것 ${all ? "접기" : "모두 보기"}`}
          onPress={() => setAll(!all)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}>{all ? "접기" : `${rows.length - STOP_ROWS}개 더 보기`}</Text>
        </Pressable>
      )}
      {adding ? (
        <AddHere placeName={shop} tripId={tripId} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}에서 살 것 추가`} onPress={() => setAdding(true)} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}>＋ 살 것 추가</Text>
        </Pressable>
      )}
    </View>
  );
}

// A name and 추가, straight into this place's list.
function AddHere({ placeName, tripId }: { placeName: string; tripId: string }) {
  const inbox = useOptionalInbox();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  if (!inbox) return null;
  return (
    <View style={{ marginTop: 6 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field
            accessibilityLabel="여기서 살 것 추가"
            placeholder="여기서 살 것 · 예: 티 틴 세트"
            value={text}
            onChangeText={setText}
            maxLength={90}
            style={{ marginBottom: 0, minHeight: 44 }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!text.trim()}
          onPress={() => {
            const r = inbox.addShopping({ name: text, where: placeName, place: placeName, tripId });
            setProblem(r.ok ? "" : r.message);
            if (r.ok) setText("");
          }}
          style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: "center", borderRadius: 10, backgroundColor: ui.ink, opacity: text.trim() ? 1 : 0.3 }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#fff" }}>추가</Text>
        </Pressable>
      </View>
      {!!problem && <Text style={{ fontSize: 16, color: ui.muted, marginTop: 6 }}>{problem}</Text>}
    </View>
  );
}

function ShopCheck({ item: x, onToggle }: { item: ShoppingItem; onToggle: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 9 }}>
      <View style={{ paddingTop: 1 }}>
        <BoughtBox item={x} onToggle={onToggle} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, color: x.boughtAt ? ui.muted : ui.ink, textDecorationLine: x.boughtAt ? "line-through" : "none" }}>
          {[x.brand, x.name].filter(Boolean).join(" ")}
        </Text>
        {!!x.note && !x.boughtAt && (
          <Text numberOfLines={2} style={{ fontSize: 15, color: ui.muted, marginTop: 2, lineHeight: 21 }}>{x.note}</Text>
        )}
      </View>
    </View>
  );
}

// 장소 화면 '여기서 살 것': items linked to this place; ticking here ticks the shopping list too.
export function PlaceShopping({ placeName, tripId }: { placeName: string; tripId: string }) {
  const maybe = useOptionalInbox();
  const [open, setOpen] = useState(false);
  const { trips } = useTrips();
  if (!maybe) return null;
  const otherStops = plannedStops(trips.filter((t) => t.id === tripId), localToday()).flatMap((x) => x.names);
  const inbox = maybe;
  const items = placeShopping(shoppingList(inbox.state), placeName, tripId, otherStops);
  const { toBuy, bought } = sortShopping(items);
  if (!items.length && !open)
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}>＋ 여기서 살 것 추가</Text>
      </Pressable>
    );
  return (
    <View>
      {[...toBuy, ...bought].map((x) => (
        <ShopCheck key={x.id} item={x} onToggle={() => inbox.setBought(x.id, !x.boughtAt)} />
      ))}
      <AddHere placeName={placeName} tripId={tripId} />
    </View>
  );
}

export function ShoppingRow({
  item,
  tripName,
  expanded,
  onToggle,
  onPress,
  hidePlace,
}: {
  item: ShoppingItem;
  tripName?: string;
  hidePlace?: boolean;
  expanded?: boolean;
  onToggle: () => void;
  onPress?: () => void;
}) {
  const done = !!item.boughtAt;
  const link = usePlaceLink(item);
  const placeLink = hidePlace ? null : link;
  const meta = [link ? "" : item.where, tripName, item.sourceUrl ? platformLabel(item.platform) : ""].filter(Boolean).join(" · ");
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 10 }}>
      <View style={{ paddingTop: 1 }}>
        <BoughtBox item={item} onToggle={onToggle} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !!expanded }}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}
      >
        <Text
          style={{
            fontSize: 16,
            color: done ? ui.muted : ui.ink,
            textDecorationLine: done ? "line-through" : "none",
          }}
        >
          {item.name}
          {item.brand ? <Text style={{ color: ui.muted }}>{`  ${item.brand}`}</Text> : null}
        </Text>
        {!!placeLink && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${placeLink.name} 장소 보기`}
            onPress={placeLink.open}
            hitSlop={6}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", marginTop: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: ui.subtle }}
          >
            <Ionicons name="location-outline" size={15} color={ui.ink} />
            <Text style={{ fontSize: 15, fontWeight: "600", color: ui.ink }}>{placeLink.name}</Text>
          </Pressable>
        )}
        {!!meta && <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>{meta}</Text>}
        {!!item.note && !expanded && (
          <Text numberOfLines={2} style={{ fontSize: 16, color: done ? ui.muted : ui.ink, marginTop: 3, lineHeight: 22 }}>
            {item.note}
          </Text>
        )}
      </Pressable>
      {!!item.photos?.length && !expanded && (
        <Image
          source={{ uri: item.photos[0] }}
          accessibilityLabel="상품 사진"
          style={{ width: 48, height: 48, borderRadius: 6, backgroundColor: ui.line, opacity: done ? 0.5 : 1 }}
        />
      )}
    </View>
  );
}

// Name, brand, where, memo, trip. Used both to add a new item and to edit one.
function ShoppingForm({
  initial,
  submitTitle,
  onSubmit,
  shops,
  items,
}: {
  initial: ShoppingInput;
  shops: Shop[];
  items: ShoppingItem[];
  submitTitle: string;
  onSubmit: (v: ShoppingInput) => boolean;
}) {
  const { trips } = useTrips();
  const live = trips.filter((t) => !t.deletedAt);
  const [v, setV] = useState<ShoppingInput>(initial);
  const set = (patch: Partial<ShoppingInput>) => setV((o) => ({ ...o, ...patch }));
  const small = { marginBottom: 8, minHeight: 42 };
  const near = shops.filter((x) => !v.tripId || !x.tripId || x.tripId === v.tripId);
  const guess = v.name?.trim() ? guessShop({ name: v.name, brand: v.brand || "", tripId: v.tripId || undefined }, near, items) : undefined;
  const [photoError, setPhotoError] = useState("");
  const picking = useRef(false);
  async function addPhotos() {
    if (picking.current) return;
    picking.current = true;
    setPhotoError("");
    try {
      const have = v.photos || [];
      const picked = await pickPhotos(MAX_SHOPPING_PHOTOS - have.length);
      if (picked) set({ photos: [...have, ...picked.map((m) => m.uri)] });
    } catch (e) {
      setPhotoError(errText(e));
    } finally {
      picking.current = false;
    }
  }
  return (
    <View style={{ paddingBottom: 8 }}>
      <PhotoStrip
        photos={v.photos || []}
        onAdd={addPhotos}
        onRemove={(uri) => set({ photos: (v.photos || []).filter((p) => p !== uri) })}
      />
      {!!photoError && <Text style={{ fontSize: 16, color: ui.danger, marginBottom: 6 }}>{photoError}</Text>}
      <Field accessibilityLabel="상품 이름" placeholder="상품 이름 · 예: 핸드크림" value={v.name} onChangeText={(name) => set({ name })} maxLength={90} style={small} />
      <ShopChips shops={near} guess={guess} value={v.where || ""} onPick={(where) => set({ where })} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field accessibilityLabel="브랜드" placeholder="브랜드 (선택)" value={v.brand} onChangeText={(brand) => set({ brand })} maxLength={60} style={small} />
        </View>
        <View style={{ flex: 1 }}>
          <Field accessibilityLabel="파는 곳" placeholder="파는 곳 · 매장, 도시" value={v.where} onChangeText={(where) => set({ where })} maxLength={80} style={small} />
        </View>
      </View>
      <Field accessibilityLabel="메모" placeholder="메모 (가격, 색상, 선물용 등)" value={v.note} onChangeText={(note) => set({ note })} maxLength={1000} multiline style={small} />
      {live.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
          <Chip label="여행 미정" selected={!v.tripId} onPress={() => set({ tripId: "" })} />
          {live.map((t) => (
            <Chip key={t.id} label={t.name} selected={v.tripId === t.id} onPress={() => set({ tripId: t.id })} />
          ))}
        </View>
      )}
      <Action
        title={submitTitle}
        tone="primary"
        disabled={!v.name?.trim()}
        onPress={() => {
          if (onSubmit(v)) setV({ ...initial, tripId: v.tripId, name: "", brand: "", note: "", photos: [] });
        }}
      />
    </View>
  );
}

// The 쇼핑템 tab of the inbox: add, check off as bought, edit, filter by trip.
export function ShoppingPanel({ initialFilter = "all" }: { initialFilter?: ShoppingFilter }) {
  const router = useRouter();
  const inbox = useInbox();
  const { trips } = useTrips();
  const live = trips.filter((t) => !t.deletedAt);
  const [filter, setFilter] = useState<ShoppingFilter>(initialFilter);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState("");
  const [message, say] = useState("");
  // The items as they were before the last change by shop; any other message ends the offer to undo.
  const [undo, setUndo] = useState<ShoppingItem[] | null>(null);
  const [pick, setPick] = useState<Shop | null>(null);
  const setMessage = (text: string) => {
    say(text);
    setUndo(null);
  };
  const [showBought, setShowBought] = useState(true);
  const [kind, setKind] = useState<ShopKind | "">("");
  const [busy, setBusy] = useState("");
  const [scan, setScan] = useState<{ media: CaptureMedia[]; drafts: ProductDraft[] } | null>(null);
  const [prefill, setPrefill] = useState<string[]>([]);
  const scanning = useRef(false);
  async function scanScreens() {
    if (scanning.current) return;
    scanning.current = true;
    setMessage("");
    setScan(null);
    try {
      const media = await pickPhotos(MAX_PRODUCT_IMAGES);
      if (!media) return;
      const trip = live.find((t) => t.id === defaultTrip);
      const r = await readProducts(media, trip?.city || "", setBusy);
      setMessage(r.message);
      if (r.drafts.length) setScan({ media, drafts: r.drafts });
      else {
        // Nothing read (or the server is not updated yet): keep the photos on a new item to name.
        setPrefill(media.map((m) => m.uri).slice(0, MAX_SHOPPING_PHOTOS));
        setAdding(true);
      }
    } catch (e) {
      setMessage(errText(e));
    } finally {
      scanning.current = false;
      setBusy("");
    }
  }
  const today = localToday();
  const known = live.flatMap((t) => tripPlaces(t).map((p) => p.name));
  const all = shoppingList(inbox.state);
  const inTrip = all.filter((s) => (filter === "all" ? true : filter === "none" ? !s.tripId : s.tripId === filter));
  const kinds = SHOP_KINDS.filter((k) => inTrip.some((s) => !s.boughtAt && shopKind(s) === k.id));
  const shown = inTrip.filter((s) => !kind || shopKind(s) === kind);
  const { toBuy, bought } = sortShopping(shown);
  const sections = groupShopping(
    toBuy,
    live,
    today,
    known,
  );
  // What the app asks about: this trip's things and those written without a trip.
  const scope = all.filter((s) => !s.boughtAt && (filter === "all" || !s.tripId || s.tripId === filter));
  const shops = shopChoices(all, live, today, known);
  const offers = shopOffers(scope, live, today, known);
  const pair = offers.length ? undefined : samePair(sections.filter((x) => x.id !== "anywhere").flatMap((x) => x.places));
  const loose = scope.filter((s) => needsShop(s, live));
  const likely = pick ? offers.find((o) => o.shop.name === pick.name)?.items || [] : [];
  function done(r: { ok: boolean; message: string; before?: ShoppingItem[] }) {
    setMessage(r.message);
    setUndo(r.ok ? r.before || null : null);
  }
  const tripName = (id?: string) => (id ? live.find((t) => t.id === id)?.name : undefined);
  const tripsWithItems = live.filter((t) => all.some((s) => s.tripId === t.id) || t.id === initialFilter);
  const defaultTrip = filter !== "all" && filter !== "none" ? filter : "";

  const row = (s: ShoppingItem, grouped = false) => {
    const expanded = open === s.id;
    return (
      <View key={s.id} style={{ borderBottomWidth: 1, borderBottomColor: ui.line }}>
        <ShoppingRow
          item={s}
          tripName={filter === "all" ? tripName(s.tripId) : undefined}
          hidePlace={grouped}
          expanded={expanded}
          onToggle={() => setMessage(inbox.setBought(s.id, !s.boughtAt).message)}
          onPress={() => setOpen(expanded ? "" : s.id)}
        />
        {expanded && (
          <View style={{ paddingLeft: 36 }}>
            <ShoppingForm
              key={s.id}
              shops={shops}
              items={all}
              initial={{ name: s.name, brand: s.brand, where: s.where, note: s.note, tripId: s.tripId || "", photos: s.photos || [] }}
              submitTitle="저장"
              onSubmit={(v) => {
                const r = inbox.editShopping(s.id, v);
                setMessage(r.message);
                if (r.ok) setOpen("");
                return false;
              }}
            />
            <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
              {!!s.sourceItemId && inbox.state.items.some((i) => i.id === s.sourceItemId) && (
                <Action
                  title="게시물 보기"
                  tone="link"
                  onPress={() => {
                    const from = inbox.state.items.find((i) => i.id === s.sourceItemId);
                    if (from?.tripPost)
                      router.push({
                        pathname: "/trip/[tripId]/inspiration/[postId]",
                        params: { tripId: from.tripPost.tripId, postId: from.post.id },
                      });
                    else router.push({ pathname: "/inbox/[itemId]", params: { itemId: s.sourceItemId! } });
                  }}
                />
              )}
              {!!s.sourceUrl && <Action title="원본 열기" tone="link" onPress={() => Linking.openURL(s.sourceUrl)} />}
              <Action
                title="지우기"
                tone="link"
                onPress={() => {
                  setOpen("");
                  setMessage(inbox.removeShopping(s.id).message);
                }}
              />
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <>
      <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 8, lineHeight: 22 }}>
        SNS에서 본 쇼핑템을 사진과 함께 모아 두고, 산 건 동그라미를 눌러 구매완료로 체크하세요.
      </Text>
      {(tripsWithItems.length > 0 || all.some((s) => !s.tripId)) && all.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          <Chip label={`전체 ${all.filter((s) => !s.boughtAt).length}`} selected={filter === "all"} onPress={() => setFilter("all")} />
          {tripsWithItems.map((t) => (
            <Chip
              key={t.id}
              label={`${t.name} ${all.filter((s) => s.tripId === t.id && !s.boughtAt).length}`}
              selected={filter === t.id}
              onPress={() => setFilter(t.id)}
            />
          ))}
          {all.some((s) => !s.tripId) && (
            <Chip label="여행 미정" selected={filter === "none"} onPress={() => setFilter("none")} />
          )}
        </View>
      )}
      {adding ? (
        <View style={{ paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: ui.line, marginBottom: 6 }}>
          <ShoppingForm
            shops={shops}
            items={all}
            key={"add-" + defaultTrip + prefill.join("|")}
            initial={{ name: "", brand: "", where: "", note: "", tripId: defaultTrip, photos: prefill }}
            submitTitle="쇼핑 리스트에 담기"
            onSubmit={(v) => {
              const r = inbox.addShopping(v);
              setMessage(r.message);
              if (r.ok) setPrefill([]);
              return r.ok;
            }}
          />
          <Action
            title="닫기"
            tone="link"
            onPress={() => {
              setAdding(false);
              setPrefill([]);
            }}
          />
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Action title="＋ 직접 추가" tone="secondary" onPress={() => setAdding(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <Action title="스크린샷에서 찾기" tone="secondary" disabled={!!busy} onPress={scanScreens} />
          </View>
        </View>
      )}
      {!!busy && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 }}>
          <ActivityIndicator />
          <Text style={{ fontSize: 16, color: ui.muted }}>{busy}</Text>
        </View>
      )}
      {scan && (
        <ProductReview
          drafts={scan.drafts}
          media={scan.media}
          onCancel={() => setScan(null)}
          onAdd={(chosen) => {
            setMessage(inbox.addProducts(chosen, scan.media, { tripId: defaultTrip || undefined }).message);
            setScan(null);
          }}
        />
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginTop: 8 }}>
          {message}
        </Text>
      )}
      {!!undo && (
        <Action
          title="되돌리기"
          tone="link"
          onPress={() => setMessage(inbox.restoreShopping(undo).message)}
        />
      )}
      {!!offers.length && <ShopOfferCard offer={offers[0]} onOpen={() => setPick(offers[0].shop)} />}
      {!!pair && (
        <SamePairCard
          pair={pair}
          onMerge={() => done(inbox.mergeShopping(pair[0].id, pair[1].id))}
          onKeep={() => done(inbox.keepShoppingApart(pair[0].id, pair[1].id))}
        />
      )}
      {pick && (
        <ShopPickSheet
          key={pick.name}
          shop={pick}
          likely={likely}
          rest={loose.filter((s) => !likely.some((x) => x.id === s.id) && (!s.tripId || !pick.tripId || s.tripId === pick.tripId))}
          onClose={() => setPick(null)}
          onPut={(ids, not) => {
            done(inbox.putAtShop(ids, not, pick));
            setPick(null);
          }}
          onAdd={(name) => {
            const r = inbox.addShopping({ name, where: pick.name, tripId: pick.tripId || defaultTrip });
            setMessage(r.message);
            return r.ok;
          }}
        />
      )}
      {!all.length && (
        <Text style={{ fontSize: 16, color: ui.muted, marginTop: 10, lineHeight: 22 }}>
          아직 쇼핑템이 없어요. 직접 추가하거나, 쇼핑템 추천 스크린샷을 올리면 상품을 찾아 드려요. 받은 공유 게시물에서 ‘쇼핑템으로’를 눌러도 여기 모여요.
        </Text>
      )}
      {!!shown.length && (
        <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, marginTop: 14 }}>
          살 것 · {toBuy.length}
        </Text>
      )}
      {!!shown.length && !toBuy.length && (
        <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>다 샀어요!</Text>
      )}
      {kinds.length > 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          <Chip label="모든 종류" selected={!kind} onPress={() => setKind("")} />
          {kinds.map((k) => (
            <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(kind === k.id ? "" : k.id)} />
          ))}
        </View>
      )}
      {sections.map((sec) => (
        <View key={sec.id} style={{ marginTop: 14 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: sec.id === "today" ? ui.ink : ui.muted }}>{sec.title}</Text>
          {sec.places.map((p) => (
            <View
              key={p.name + (p.date || "")}
              style={{ marginTop: 8, paddingHorizontal: 14, paddingTop: p.name ? 10 : 2, borderRadius: 14, backgroundColor: ui.surface }}
            >
              {!!p.name && (
                <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>
                  {p.name}
                  {p.date && sec.id !== "today" ? (
                    <Text style={{ fontSize: 15, fontWeight: "500", color: ui.muted }}>{`  ${Number(p.date.slice(5, 7))}/${Number(p.date.slice(8, 10))}`}</Text>
                  ) : null}
                </Text>
              )}
              {p.items.map((x) => row(x, true))}
              {!!p.name && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name}에 살 것 넣기`}
                  onPress={() => setPick({ key: p.key, name: p.name, date: p.date, tripId: p.tripId })}
                  style={{ minHeight: 48, justifyContent: "center" }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}>＋ 여기서 살 것 넣기</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      ))}
      {bought.length > 0 && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showBought }}
            onPress={() => setShowBought(!showBought)}
            style={{ minHeight: 40, justifyContent: "center", marginTop: 12 }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: ui.muted }}>
              구매완료 · {bought.length} {showBought ? "▾" : "▸"}
            </Text>
          </Pressable>
          {showBought && bought.map((x) => row(x))}
        </>
      )}
    </>
  );
}

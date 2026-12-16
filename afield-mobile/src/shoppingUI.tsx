import React, { useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import { useRouter } from "expo-router";
import { Action, Field } from "./ui";
import { ui } from "./theme";
import { useInbox } from "./inboxStore";
import { useTrips } from "./store";
import { Chip } from "./inboxUI";
import { platformLabel } from "./capture";
import { shoppingList, sortShopping } from "./shopping";
import type { ShoppingItem, ShoppingInput } from "./shopping";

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
      {on && <Text style={{ color: ui.surface, fontSize: 13, fontWeight: "700" }}>✓</Text>}
    </Pressable>
  );
}

// One dense row: ○ name · brand / where · trip · source / memo.
export function ShoppingRow({
  item,
  tripName,
  expanded,
  onToggle,
  onPress,
}: {
  item: ShoppingItem;
  tripName?: string;
  expanded?: boolean;
  onToggle: () => void;
  onPress?: () => void;
}) {
  const done = !!item.boughtAt;
  const meta = [item.where, tripName, item.sourceUrl ? platformLabel(item.platform) : ""].filter(Boolean).join(" · ");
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
            fontSize: 15,
            color: done ? ui.muted : ui.ink,
            textDecorationLine: done ? "line-through" : "none",
          }}
        >
          {item.name}
          {item.brand ? <Text style={{ color: ui.muted }}>{`  ${item.brand}`}</Text> : null}
        </Text>
        {!!meta && <Text style={{ fontSize: 13, color: ui.muted, marginTop: 2 }}>{meta}</Text>}
        {!!item.note && !expanded && (
          <Text numberOfLines={2} style={{ fontSize: 13, color: done ? ui.muted : ui.ink, marginTop: 3, lineHeight: 19 }}>
            {item.note}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

// Name, brand, where, memo, trip. Used both to add a new item and to edit one.
function ShoppingForm({
  initial,
  submitTitle,
  onSubmit,
}: {
  initial: ShoppingInput;
  submitTitle: string;
  onSubmit: (v: ShoppingInput) => boolean;
}) {
  const { trips } = useTrips();
  const live = trips.filter((t) => !t.deletedAt);
  const [v, setV] = useState<ShoppingInput>(initial);
  const set = (patch: Partial<ShoppingInput>) => setV((o) => ({ ...o, ...patch }));
  const small = { marginBottom: 8, minHeight: 42 };
  return (
    <View style={{ paddingBottom: 8 }}>
      <Field accessibilityLabel="상품 이름" placeholder="상품 이름 · 예: 핸드크림" value={v.name} onChangeText={(name) => set({ name })} maxLength={90} style={small} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field accessibilityLabel="브랜드" placeholder="브랜드 (선택)" value={v.brand} onChangeText={(brand) => set({ brand })} maxLength={60} style={small} />
        </View>
        <View style={{ flex: 1 }}>
          <Field accessibilityLabel="파는 곳" placeholder="파는 곳 · 매장, 도시" value={v.where} onChangeText={(where) => set({ where })} maxLength={80} style={small} />
        </View>
      </View>
      <Field accessibilityLabel="메모" placeholder="메모 (가격, 색상, 선물용 등)" value={v.note} onChangeText={(note) => set({ note })} maxLength={500} multiline style={small} />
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
          if (onSubmit(v)) setV({ ...initial, name: "", brand: "", note: "" });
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
  const [message, setMessage] = useState("");
  const [showBought, setShowBought] = useState(true);
  const all = shoppingList(inbox.state);
  const shown = all.filter((s) => (filter === "all" ? true : filter === "none" ? !s.tripId : s.tripId === filter));
  const { toBuy, bought } = sortShopping(shown);
  const tripName = (id?: string) => (id ? live.find((t) => t.id === id)?.name : undefined);
  const tripsWithItems = live.filter((t) => all.some((s) => s.tripId === t.id) || t.id === initialFilter);
  const defaultTrip = filter !== "all" && filter !== "none" ? filter : "";

  const row = (s: ShoppingItem) => {
    const expanded = open === s.id;
    return (
      <View key={s.id} style={{ borderBottomWidth: 1, borderBottomColor: ui.line }}>
        <ShoppingRow
          item={s}
          tripName={filter === "all" ? tripName(s.tripId) : undefined}
          expanded={expanded}
          onToggle={() => setMessage(inbox.setBought(s.id, !s.boughtAt).message)}
          onPress={() => setOpen(expanded ? "" : s.id)}
        />
        {expanded && (
          <View style={{ paddingLeft: 36 }}>
            <ShoppingForm
              key={s.id}
              initial={{ name: s.name, brand: s.brand, where: s.where, note: s.note, tripId: s.tripId || "" }}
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
                  onPress={() => router.push({ pathname: "/inbox/[itemId]", params: { itemId: s.sourceItemId! } })}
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
      <Text style={{ fontSize: 13, color: ui.muted, marginBottom: 8, lineHeight: 19 }}>
        SNS에서 본 쇼핑템을 모아 두고, 산 건 동그라미를 눌러 구매완료로 체크하세요.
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
            key={"add-" + defaultTrip}
            initial={{ name: "", brand: "", where: "", note: "", tripId: defaultTrip }}
            submitTitle="쇼핑 리스트에 담기"
            onSubmit={(v) => {
              const r = inbox.addShopping(v);
              setMessage(r.message);
              return r.ok;
            }}
          />
          <Action title="닫기" tone="link" onPress={() => setAdding(false)} />
        </View>
      ) : (
        <Action title="＋ 쇼핑템 직접 추가" tone="secondary" onPress={() => setAdding(true)} />
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, color: ui.ink, marginTop: 8 }}>
          {message}
        </Text>
      )}
      {!all.length && (
        <Text style={{ fontSize: 14, color: ui.muted, marginTop: 10, lineHeight: 21 }}>
          아직 쇼핑템이 없어요. 직접 추가하거나, 받은 공유 게시물에서 상품을 골라 ‘쇼핑템으로’를 누르면 여기 모여요.
        </Text>
      )}
      {!!shown.length && (
        <Text style={{ fontSize: 14, fontWeight: "700", color: ui.ink, marginTop: 14 }}>
          살 것 · {toBuy.length}
        </Text>
      )}
      {!!shown.length && !toBuy.length && (
        <Text style={{ fontSize: 13, color: ui.muted, marginTop: 4 }}>다 샀어요!</Text>
      )}
      {toBuy.map(row)}
      {bought.length > 0 && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showBought }}
            onPress={() => setShowBought(!showBought)}
            style={{ minHeight: 40, justifyContent: "center", marginTop: 12 }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: ui.muted }}>
              구매완료 · {bought.length} {showBought ? "▾" : "▸"}
            </Text>
          </Pressable>
          {showBought && bought.map(row)}
        </>
      )}
    </>
  );
}

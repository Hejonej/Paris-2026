import React, { useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { Action, Field } from "./ui";
import { Sheet } from "./sheet";
import { Tick } from "./tick";
import { radius, ui } from "./theme";
import type { ShoppingItem } from "./shopping";
import type { Shop, ShopOffer } from "./shopSort";

const title = (s: ShoppingItem) => [s.brand && !s.name.toLowerCase().includes(s.brand.toLowerCase()) ? s.brand : "", s.name].filter(Boolean).join(" ");
const day = (date?: string) => (date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ` : "");
const card = { marginTop: 14, padding: 16, borderRadius: radius.card, backgroundColor: ui.lemon } as const;

/** 앱이 먼저 묻는 한 줄: which shop, how many, a few names. One shop at a time, the soonest first. */
export function ShopOfferCard({ offer, onOpen }: { offer: ShopOffer; onOpen: () => void }) {
  const names = offer.items.map(title);
  return (
    <View style={card}>
      <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink, lineHeight: 24 }}>
        {`${offer.shop.name}에서 살 것 같은 ${offer.items.length}개`}
      </Text>
      <Text numberOfLines={2} style={{ fontSize: 16, color: ui.muted, marginTop: 4, marginBottom: 10, lineHeight: 22 }}>
        {names.join(", ")}
      </Text>
      <Action title="확인하고 넣기" tone="primary" onPress={onOpen} />
    </View>
  );
}

/** Two entries that may be one product. */
export function SamePairCard({ pair, onMerge, onKeep }: { pair: [ShoppingItem, ShoppingItem]; onMerge: () => void; onKeep: () => void }) {
  return (
    <View style={card}>
      <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink, marginBottom: 6 }}>같은 물건인가요?</Text>
      {pair.map((s) => (
        <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 }}>
          {!!s.photos?.length && <Image source={{ uri: s.photos[0] }} style={{ width: 36, height: 36, borderRadius: radius.media, backgroundColor: ui.line }} />}
          <Text style={{ flex: 1, fontSize: 16, color: ui.ink, lineHeight: 22 }}>{title(s)}</Text>
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
        <View style={{ flex: 1 }}>
          <Action title="따로 두기" tone="secondary" onPress={onKeep} />
        </View>
        <View style={{ flex: 1 }}>
          <Action title="하나로 합치기" tone="primary" onPress={onMerge} />
        </View>
      </View>
    </View>
  );
}

function PickRow({ item, on, onPress }: { item: ShoppingItem; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={title(item)}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: ui.line }}
    >
      <Tick on={on} />
      <Text style={{ flex: 1, fontSize: 16, color: ui.ink, lineHeight: 22 }}>{title(item)}</Text>
      {!!item.photos?.length && <Image source={{ uri: item.photos[0] }} style={{ width: 36, height: 36, borderRadius: radius.media, backgroundColor: ui.line }} />}
    </Pressable>
  );
}

/**
 * Everything that has no shop yet, for one shop: the likely ones ticked on top, the rest below to tick.
 * A likely one the traveler unticks is remembered as not from here.
 */
export function ShopPickSheet({
  shop,
  likely,
  rest,
  onClose,
  onPut,
  onAdd,
}: {
  shop: Shop;
  likely: ShoppingItem[];
  rest: ShoppingItem[];
  onClose: () => void;
  onPut: (ids: string[], not: string[]) => void;
  /** Writes a new thing straight into this shop; true when it was added. */
  onAdd: (name: string) => boolean;
}) {
  const [off, setOff] = useState<string[]>([]);
  const [on, setOn] = useState<string[]>([]);
  const [name, setName] = useState("");
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const ids = [...likely.filter((s) => !off.includes(s.id)), ...rest.filter((s) => on.includes(s.id))].map((s) => s.id);
  const not = likely.filter((s) => off.includes(s.id)).map((s) => s.id);
  const heading = { fontSize: 16, fontWeight: "700", color: ui.ink, marginTop: 16, marginBottom: 2 } as const;
  return (
    <Sheet visible fill title={shop.name} onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ paddingBottom: 16 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field accessibilityLabel={`${shop.name}에서 살 것 새로 적기`} placeholder="새로 적기 · 예: 립밤" value={name} onChangeText={setName} maxLength={90} style={{ marginBottom: 0, minHeight: 48 }} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="새로 적은 것 추가"
          disabled={!name.trim()}
          onPress={() => onAdd(name) && setName("")}
          style={{ minHeight: 48, paddingHorizontal: 16, justifyContent: "center", borderRadius: radius.control, borderWidth: 1, borderColor: ui.line, opacity: name.trim() ? 1 : 0.4 }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>추가</Text>
        </Pressable>
      </View>
      {!!likely.length && <Text style={heading}>여기서 살 것 같아요</Text>}
      {likely.map((s) => (
        <PickRow key={s.id} item={s} on={!off.includes(s.id)} onPress={() => setOff(flip(off, s.id))} />
      ))}
      {!!rest.length && <Text style={heading}>가게를 안 정한 것</Text>}
      {rest.map((s) => (
        <PickRow key={s.id} item={s} on={on.includes(s.id)} onPress={() => setOn(flip(on, s.id))} />
      ))}
      </ScrollView>
      <View style={{ paddingTop: 10, borderTopWidth: 1, borderColor: ui.line }}>
        <Action
          title={ids.length ? `${ids.length}개 넣기` : not.length ? "모두 여기서 안 사요" : "넣을 것을 골라 주세요"}
          tone="primary"
          disabled={!ids.length && !not.length}
          onPress={() => onPut(ids, not)}
        />
      </View>
    </Sheet>
  );
}
/** 어디서 살지: the shops ahead as one-tap chips, the likely one first and marked. */
export function ShopChips({ shops, guess, value, onPick }: { shops: Shop[]; guess?: Shop; value: string; onPick: (name: string) => void }) {
  const list = [...(guess ? [guess] : []), ...shops.filter((s) => s !== guess)].slice(0, 5);
  if (!list.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
      {list.map((s) => {
        const on = value === s.name;
        const hint = s === guess && !value.trim();
        return (
          <Pressable
            key={s.name}
            accessibilityRole="button"
            accessibilityLabel={`파는 곳 ${s.name}${hint ? " 추천" : ""}`}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(on ? "" : s.name)}
            style={{ minHeight: 40, paddingHorizontal: 14, justifyContent: "center", borderRadius: radius.chip, borderWidth: 1, borderColor: on ? ui.ink : ui.line, backgroundColor: on || hint ? ui.lemon : ui.surface }}
          >
            <Text style={{ fontSize: 16, fontWeight: on ? "600" : "400", color: ui.ink }}>
              <Text style={{ color: ui.muted }}>{day(s.date)}</Text>
              {s.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

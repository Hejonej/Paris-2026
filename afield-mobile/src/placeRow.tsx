import React from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { imageSource } from "./images";
import { chapterLabel } from "./placeBook";
import type { ChapterId } from "./placeBook";
import { ui } from "./theme";
import { usePlacePhoto } from "./placePhotoUI";
import type { PhotoTarget } from "./placePhotos";

// One saved place, looking the same in 가고 싶은 곳 and 저장한 곳:
// picture or 종류 icon · name · memo (one line) · 종류 · city · schedule.
export const KIND_ICON: Record<ChapterId, React.ComponentProps<typeof Ionicons>["name"]> = {
// picture (Google photo once it arrives) or 종류 icon · name · memo (one line) · 종류 · city · schedule.
  meal: "restaurant-outline",
  bakery: "ice-cream-outline",
  cafe: "cafe-outline",
  bar: "beer-outline",
  shopping: "bag-handle-outline",
  sights: "camera-outline",
  culture: "color-palette-outline",
  stay: "bed-outline",
  etc: "location-outline",
};
export function PlaceRowBody({
  name,
  note,
  image,
  photo,
  kind = "etc",
  times = 0,
  meta,
  status,
  tone = "plain",
}: {
  name: string;
  note?: string;
  image?: string;
  /** Google photo to show over the icon. The list asks for it only while the row is on screen. */
  photo?: PhotoTarget;
  kind?: ChapterId;
  /** How many saved posts recommend it. */
  times?: number;
  meta: string[];
  status?: string;
  tone?: "plain" | "scheduled" | "unconfirmed";
}) {
  const google = usePlacePhoto(image ? undefined : photo);
  const about = meta.filter(Boolean).join(" · ");
  return (
    <>
      {image ? (
        <Image source={imageSource(image)} style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: ui.line }} />
      ) : (
        <View
          style={{
            width: 52,
            height: 52,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: tone === "unconfirmed" ? "#FFF4E5" : ui.subtle,
          }}
        >
          <Ionicons name={KIND_ICON[kind]} size={24} color={tone === "unconfirmed" ? "#B54708" : ui.ink} />
          {!!google && (
            <Image
              key={google.uri}
              source={{ uri: google.uri }}
              onError={google.failed}
              style={{ position: "absolute", width: 52, height: 52, borderRadius: 12 }}
            />
          )}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink }} numberOfLines={2}>
          {name}
        </Text>
        {!!note && (
          <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginTop: 2 }}>
            {note}
          </Text>
        )}
        <View style={{ flexDirection: "row", marginTop: 4 }}>
          {!!times && (
            <Text
              accessibilityLabel={`저장한 게시물 ${times}개가 추천`}
              style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: ui.ink }}
            >
              {`추천 ${times}번${about || status ? " · " : ""}`}
            </Text>
          )}
          {!!about && (
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 22, color: ui.muted }}>
              {about}
              {status ? " · " : ""}
            </Text>
          )}
          {!!status && (
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: 16,
                lineHeight: 22,
                color: tone === "unconfirmed" ? "#B54708" : tone === "scheduled" ? ui.ink : ui.muted,
                fontWeight: tone === "plain" ? "400" : "600",
              }}
            >
              {status}
            </Text>
          )}
        </View>
      </View>
      <Text style={{ alignSelf: "center", color: ui.muted, fontSize: 22 }}>›</Text>
    </>
  );
}

/** 종류 picker over a list: 전체 · 식사 102 · 빵·디저트 42 … in one line that slides sideways. */
export function KindChips({
  kinds,
  value,
  onChange,
}: {
  kinds: { id: ChapterId; count: number }[];
  value: ChapterId | "";
  onChange: (id: ChapterId | "") => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -20, marginTop: 14, marginBottom: 6, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
    >
      {[{ id: "" as const, count: 0 }, ...kinds].map((k) => {
        const on = value === k.id;
        const label = k.id ? chapterLabel(k.id) : "전체";
        return (
          <Pressable
            key={k.id || "all"}
            accessibilityRole="button"
            accessibilityLabel={k.id ? `${label} ${k.count}곳만 보기` : "모든 종류 보기"}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(k.id)}
            style={{
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 13,
              borderRadius: 22,
              borderWidth: on ? 1.5 : 1,
              borderColor: on ? ui.ink : ui.line,
              backgroundColor: on ? ui.lemon : ui.surface,
            }}
          >
            {!!k.id && <Ionicons name={KIND_ICON[k.id]} size={18} color={ui.ink} />}
            <Text style={{ fontSize: 16, fontWeight: on ? "700" : "500", color: ui.ink }}>
              {k.id ? `${label} ${k.count}` : label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

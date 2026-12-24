import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { imageSource } from "./images";
import { cityName, tripSegments } from "./segments";
import { PhotoCredit, usePlacePhoto } from "./placePhotoUI";
import type { PhotoTarget } from "./placePhotos";
import { dateRange, daysBetween, tripCover, tripTime } from "./tripCover";
import { placeText } from "./placeText";
import { cover } from "./data";
import type { Trip } from "./data";
import { radius, ui } from "./theme";

/**
 * A picture that is there from the first frame; Google's city photo takes its place when it arrives.
 * `small`: many side by side, where the same stand-in landscape again and again would say nothing,
 * so a pin on grey waits there instead.
 */
export function CoverImage({ uri, google, small }: { uri: string; google?: PhotoTarget; small?: boolean }) {
  const photo = usePlacePhoto(google, "large");
  return (
    <>
      {small && uri === cover("") ? (
        <View style={[StyleSheet.absoluteFill, styles.pin]}>
          <Ionicons name="location-outline" size={26} color={ui.faint} />
        </View>
      ) : (
        <Image source={imageSource(uri)} style={[StyleSheet.absoluteFill, styles.photo]} />
      )}
      {!!photo && (
        <Image key={photo.uri} source={{ uri: photo.uri }} onError={photo.failed} style={[StyleSheet.absoluteFill, styles.photo]} />
      )}
    </>
  );
}
/** Google asks for the author's name near a big photo. */
export function CoverCredit({ google }: { google?: PhotoTarget }) {
  const photo = usePlacePhoto(google, "large");
  return photo ? <PhotoCredit credits={photo.credits} /> : null;
}

/** Darker toward the bottom so white text reads on any photo; no gradient library needed. */
const SHADE = Array.from({ length: 36 }, (_, i) => 0.78 * (i / 35) ** 1.3);
function Shade() {
  return (
    <View pointerEvents="none" style={styles.shade}>
      {SHADE.map((o, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: `rgba(0,0,0,${o.toFixed(3)})` }} />
      ))}
    </View>
  );
}

/** "Sydney → Uluru → Melbourne → Sydney": every stay in order, a city visited twice shows twice. */
function Route({ trip, today, light, lines = 1 }: { trip: Trip; today: string; light?: boolean; lines?: number }) {
  const stays = tripSegments(trip);
  const here = tripTime(trip, today) === "now" && stays.length > 1 ? stays.map((s) => s.start <= today && today <= s.end).lastIndexOf(true) : -1;
  return (
    <Text numberOfLines={lines} style={[styles.small, { color: light ? "rgba(255,255,255,0.86)" : ui.muted }]}>
      {stays.map((s, i) => (
        <Text key={s.id} style={i === here ? { fontWeight: "700", color: light ? "#fff" : ui.ink } : undefined}>
          {(i ? " → " : "") + cityName(s.city)}
        </Text>
      ))}
    </Text>
  );
}
const stateLabel = (trip: Trip, today: string) => {
  const time = tripTime(trip, today);
  if (time === "now") return `여행 중 · ${daysBetween(trip.start, today) + 1}일째`;
  if (time === "soon") return `D-${daysBetween(today, trip.start)}`;
  return time === "idea" ? "구상 중" : "다녀온 여행";
};

export function MainTrip({ trip, today, onOpen, onToday }: { trip: Trip; today: string; onOpen: () => void; onToday: () => void }) {
  const { uri, google } = tripCover(trip, today);
  const now = tripTime(trip, today) === "now";
  const next = now ? trip.days.find((d) => d.date === today)?.items.find((e) => !e.visitedOn) : undefined;
  return (
    <View>
      <View style={styles.main}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${trip.name}, ${stateLabel(trip, today)}, 여행 열기`}
          onPress={onOpen}
          style={({ pressed }) => [styles.mainPress, { opacity: pressed ? 0.88 : 1 }]}
        >
          <CoverImage uri={uri} google={google} />
          <Shade />
          <View style={[styles.pill, now && { backgroundColor: ui.lemon }]}>
            <Text style={styles.pillText}>{stateLabel(trip, today)}</Text>
          </View>
          <View style={{ padding: 20, paddingBottom: now ? 14 : 20 }}>
            <Text numberOfLines={2} lineBreakStrategyIOS="hangul-word" style={styles.mainName}>{trip.name}</Text>
            <Text style={[styles.small, { color: "#fff", marginTop: 4 }]}>{dateRange(trip.start, trip.end)}</Text>
            <Route trip={trip} today={today} light lines={2} />
          </View>
        </Pressable>
        {now && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={next ? `오늘 이어가기, 다음은 ${placeText(next.name)}` : "오늘 이어가기"}
            onPress={onToday}
            style={({ pressed }) => [styles.today, { opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.todayTitle}>오늘 이어가기</Text>
              {!!next && <Text numberOfLines={1} style={styles.small}>{`다음 · ${placeText(next.name)}`}</Text>}
            </View>
            <Ionicons name="arrow-forward" size={20} color={ui.ink} />
          </Pressable>
        )}
      </View>
      <CoverCredit google={google} />
    </View>
  );
}

/** Two to a row; a lone one takes the full width instead of leaving a hole beside it. */
export function TripTile({ trip, today, wide, onOpen }: { trip: Trip; today: string; wide?: boolean; onOpen: () => void }) {
  const { uri, google } = tripCover(trip, today);
  const soon = tripTime(trip, today) === "soon" || tripTime(trip, today) === "now";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}, ${stateLabel(trip, today)}, 여행 열기`}
      onPress={onOpen}
      style={({ pressed }) => ({ width: wide ? "100%" : "48%", opacity: pressed ? 0.75 : 1 })}
    >
      <View style={[styles.tile, { aspectRatio: wide ? 16 / 9 : 1 }]}>
        <CoverImage uri={uri} google={google} small />
        {soon && (
          <View style={styles.pill}>
            <Text style={styles.pillText}>{stateLabel(trip, today)}</Text>
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={styles.tileName}>{trip.name}</Text>
      <Text numberOfLines={2} style={styles.small}>{dateRange(trip.start, trip.end, true)}</Text>
      <Route trip={trip} today={today} />
    </Pressable>
  );
}

/** Many trips: a compact line each, small picture first. Also the row of 여행 관리. */
export function TripRow({
  trip,
  today,
  onPress,
  left,
  right,
  ...a11y
}: {
  trip: Trip;
  today: string;
  onPress?: () => void;
  left?: React.ReactNode;
  right?: React.ReactNode;
  accessibilityRole?: "button" | "checkbox";
  accessibilityState?: { checked: boolean };
  accessibilityLabel?: string;
}) {
  const { uri, google } = tripCover(trip, today);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}, ${stateLabel(trip, today)}, 여행 열기`}
      {...a11y}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      {left}
      <View style={styles.thumb}>
        <CoverImage uri={uri} google={google} small />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.rowName}>{trip.name}</Text>
        <Text numberOfLines={1} style={styles.small}>{dateRange(trip.start, trip.end, true)}</Text>
        <Route trip={trip} today={today} />
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pin: { alignItems: "center", justifyContent: "center", backgroundColor: ui.subtle },
  photo: { width: "100%", height: "100%", resizeMode: "cover" },
  main: { borderRadius: radius.card, overflow: "hidden", backgroundColor: ui.line },
  mainPress: { height: 400, justifyContent: "flex-end" },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%" },
  mainName: { fontSize: 30, lineHeight: 37, fontWeight: "700", letterSpacing: -0.6, color: "#fff" },
  small: { fontSize: 16, lineHeight: 22, color: ui.muted },
  pill: { position: "absolute", top: 12, left: 12, paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.chip, backgroundColor: ui.surface },
  pillText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  today: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 20, paddingVertical: 10, backgroundColor: ui.surface, borderWidth: 1, borderTopWidth: 0, borderColor: ui.hair, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  todayTitle: { fontSize: 17, fontWeight: "600", color: ui.ink },
  tile: { borderRadius: radius.control, overflow: "hidden", backgroundColor: ui.line, marginBottom: 8 },
  tileName: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: ui.hair },
  thumb: { width: 64, height: 64, borderRadius: 12, overflow: "hidden", backgroundColor: ui.line },
  rowName: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
});

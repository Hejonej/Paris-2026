import React, { useEffect, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { ImageStyle, StyleProp } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dateLabel, type JournalEntry } from "./data";
import { photoSources, type DiaryDay, type DiaryStop } from "./journalDiary";
import { placeText } from "./placeText";
import { ui } from "./theme";

/** A saved record photo; says so when the file can no longer be found instead of leaving a blank. */
export function JournalPhoto({
  uri,
  label,
  style,
  contain = false,
}: {
  uri: string;
  label: string;
  style: StyleProp<ImageStyle>;
  contain?: boolean;
}) {
  const sources = photoSources(uri, FileSystem.documentDirectory);
  const [tried, setTried] = useState(0);
  useEffect(() => setTried(0), [uri]);
  if (tried >= sources.length)
    return (
      <View accessibilityLabel={`${label} 파일을 찾을 수 없어요`} style={[style as object, d.missing]}>
        <Ionicons name="image-outline" size={24} color={ui.muted} />
      </View>
    );
  return (
    <Image
      source={{ uri: sources[tried] }}
      accessibilityLabel={label}
      resizeMode={contain ? "contain" : "cover"}
      onError={() => setTried((n) => n + 1)}
      style={style}
    />
  );
}

/** One place: a big photo, up to three more in a row below it, then the memo. */
function Stop({
  stop,
  onPhoto,
  onEdit,
}: {
  stop: DiaryStop;
  onPhoto: (record: JournalEntry) => void;
  onEdit: (record: JournalEntry) => void;
}) {
  const [first, ...rest] = stop.photos;
  const more = rest.length - 3;
  const notes = stop.records.filter((r) => r.note);
  const photo = (record: JournalEntry, style: StyleProp<ImageStyle>, extra = 0) => (
    <>
      <JournalPhoto uri={record.photoUri!} label={`${stop.placeName} 기록 사진`} style={style} />
      {extra > 0 && (
        <View style={d.more}>
          <Text style={{ fontSize: 20, fontWeight: "700", color: "#FFFFFF" }}>+{extra}</Text>
        </View>
      )}
    </>
  );
  return (
    <View style={{ marginBottom: 28 }}>
      {!!first && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${stop.placeName} 사진 크게 보기`}
          onPress={() => onPhoto(first)}
        >
          {photo(first, d.big)}
        </Pressable>
      )}
      {!!rest.length && (
        <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
          {rest.slice(0, 3).map((r, i) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityLabel={`${stop.placeName} 사진 ${i + 2} 크게 보기`}
              onPress={() => onPhoto(r)}
              style={{ flex: 1, borderRadius: 12, overflow: "hidden" }}
            >
              {photo(r, d.small, i === 2 ? more : 0)}
            </Pressable>
          ))}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${stop.placeName} 기록 수정`}
        onPress={() => onEdit(notes[0] || stop.records[0])}
        style={{ paddingTop: first ? 12 : 0, minHeight: 44 }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <Text style={d.place}>{stop.placeName}</Text>
          <Ionicons name="create-outline" size={20} color={ui.muted} style={{ marginTop: 2 }} />
        </View>
        {!!notes[0] && <Text style={d.note}>{notes[0].note}</Text>}
      </Pressable>
      {notes.slice(1).map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="button"
          accessibilityLabel={`${stop.placeName} 기록 수정`}
          onPress={() => onEdit(r)}
          style={{ paddingTop: 6 }}
        >
          <Text style={d.note}>{r.note}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function DiaryDayBlock({
  day,
  last,
  onPhoto,
  onEdit,
  onFootprints,
}: {
  day: DiaryDay;
  last: boolean;
  onPhoto: (record: JournalEntry) => void;
  onEdit: (record: JournalEntry) => void;
  onFootprints: () => void;
}) {
  return (
    <View style={{ flexDirection: "row" }}>
      <View style={{ width: 20 }}>
        <View style={d.dot} />
        {!last && <View style={d.rail} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, marginBottom: 6 }}>
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "800", color: ui.ink }}>
              {dateLabel(day.date)}
            </Text>
            {!!day.city && <Text style={{ fontSize: 16, color: ui.muted }}>{day.city}</Text>}
          </View>
          {day.visited > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${dateLabel(day.date)} 발자취 보기`}
              onPress={onFootprints}
              style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 12 }}
            >
              <Ionicons name="footsteps-outline" size={18} color={ui.ink} />
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>발자취</Text>
            </Pressable>
          )}
        </View>
        {day.stops.map((stop) => (
          <Stop key={stop.key} stop={stop} onPhoto={onPhoto} onEdit={onEdit} />
        ))}
        {!!day.missed.length && (
          <View accessible accessibilityLabel={`못 간 곳 ${day.missed.map(placeText).join(", ")}`} style={{ marginBottom: 28 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: "600", color: ui.muted }}>못 간 곳</Text>
            {day.missed.map((name, i) => (
              <Text key={i} style={{ fontSize: 17, lineHeight: 26, color: ui.muted, marginTop: 2 }}>{placeText(name)}</Text>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

/** The day's photos full screen, swiped sideways. */
export function PhotoViewer({
  photos,
  startId,
  onClose,
  onEdit,
}: {
  photos: JournalEntry[];
  startId: string;
  onClose: () => void;
  onEdit?: (record: JournalEntry) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const start = Math.max(0, photos.findIndex((r) => r.id === startId));
  const [index, setIndex] = useState(start);
  const now = photos[index] || photos[start];
  if (!now) return null;
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#000000", paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="사진 닫기" onPress={onClose} style={d.viewerButton}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
          <Text style={{ flex: 1, textAlign: "center", fontSize: 16, color: "#FFFFFF" }}>
            {photos.length > 1 ? `${index + 1} / ${photos.length}` : ""}
          </Text>
          {onEdit ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="이 사진의 기록 수정"
              onPress={() => onEdit(now)}
              style={d.viewerButton}
            >
              <Text style={{ fontSize: 16, fontWeight: "600", color: "#FFFFFF" }}>수정</Text>
            </Pressable>
          ) : (
            <View style={d.viewerButton} />
          )}
        </View>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: width * start, y: 0 }}
          onMomentumScrollEnd={(e) =>
            setIndex(Math.min(photos.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))))
          }
          style={{ flex: 1 }}
        >
          {photos.map((r) => (
            <View key={r.id} style={{ width, justifyContent: "center" }}>
              <JournalPhoto uri={r.photoUri!} label={`${r.placeName} 기록 사진`} contain style={{ width, height: height * 0.6 }} />
            </View>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: 20, paddingTop: 12, minHeight: 110 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: "#FFFFFF" }}>{now.placeName}</Text>
          <Text style={{ fontSize: 16, lineHeight: 24, color: "#D6D6D6", marginTop: 4 }}>
            {now.note || dateLabel(now.date)}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const d = StyleSheet.create({
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: ui.ink, marginTop: 18 },
  rail: { position: "absolute", left: 4, top: 33, bottom: -12, width: 1, backgroundColor: ui.line },
  big: { width: "100%", aspectRatio: 4 / 3, borderRadius: 16, backgroundColor: ui.line },
  small: { width: "100%", aspectRatio: 1, borderRadius: 12, backgroundColor: ui.line },
  more: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#00000080" },
  missing: { alignItems: "center", justifyContent: "center", backgroundColor: ui.subtle },
  place: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: "700", color: ui.ink },
  note: { fontSize: 17, lineHeight: 26, color: ui.ink, marginTop: 4 },
  viewerButton: { minWidth: 56, minHeight: 44, alignItems: "center", justifyContent: "center" },
});

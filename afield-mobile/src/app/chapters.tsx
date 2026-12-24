import React, { useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppHeader } from "../appHeader";
import { Page } from "../ui";
import { Sheet } from "../sheet";
import { useTrips } from "../store";
import { useInbox } from "../inboxStore";
import { inboxCounts } from "../inbox";
import { buildBook, emptyOverrides } from "../placeBook";
import { localToday } from "../planner";
import { MainTrip, TripRow, TripTile } from "../tripCards";
import { DiscoverBox, LinkRow, StartChoices } from "../startUI";
import { useCoverPhotos } from "../placePhotoUI";
import type { PhotoTarget } from "../placePhotos";
import { tripCover, tripShelf, tripTime } from "../tripCover";
import { ui } from "../theme";
import type { Trip } from "../data";

/** More than this in one section and the pictures give way to compact lines. */
const TILES = 6;

// The first screen, by moment: travelling → today; preparing → that trip, big; just found a place →
// save it without a trip; nothing yet → how did the trip start. Managing trips lives behind ···.
export default function Chapters() {
  const router = useRouter();
  const { trips, deletedTrips } = useTrips();
  const inbox = useInbox();
  const [menu, setMenu] = useState(false);
  const today = localToday();
  const { main, ahead, past } = useMemo(() => tripShelf(trips, today), [trips, today]);
  const saved = useMemo(() => buildBook(trips, inbox.state, emptyOverrides()).length, [trips, inbox.state]);
  const toReview = inboxCounts(inbox.state).to_review;
  const travelling = !!main && tripTime(main, today) === "now";
  // City photos only for what is shown as a picture; compact lines keep the bundled one.
  const pictured = main ? [main, ...(ahead.length > TILES ? [] : ahead), ...(past.length > TILES ? [] : past)] : [];
  useCoverPhotos(pictured.map((t) => tripCover(t, today).google).filter((g): g is PhotoTarget => !!g));

  const open = (t: Trip) => router.push({ pathname: "/trip/[tripId]", params: { tripId: t.id } });
  const go = (path: "/manage-trips" | "/inbox" | "/backup") => {
    setMenu(false);
    router.push(path);
  };
  const section = (title: string, list: Trip[]) =>
    list.length > 0 && (
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
        {list.length > TILES ? (
          list.map((t) => <TripRow key={t.id} trip={t} today={today} onPress={() => open(t)} />)
        ) : (
          <View style={styles.tiles}>
            {list.map((t, i) => (
              <TripTile key={t.id} trip={t} today={today} wide={i === 0 && list.length % 2 === 1} onOpen={() => open(t)} />
            ))}
          </View>
        )}
      </View>
    );
  const discover = <DiscoverBox empty={!main} />;
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <AppHeader
        title="Afield"
        back={false}
        large
        line={false}
        right={
          <>
            {!!main && <IconButton icon="add" label="새 여행" onPress={() => router.push("/new-trip")} />}
            <IconButton icon="ellipsis-horizontal" label="더 보기" onPress={() => setMenu(true)} />
          </>
        }
      />
      <Page>
        {!travelling && (
          <>
            <Text accessibilityRole="header" style={styles.title}>어디든, 가고 싶은 곳부터.</Text>
            {discover}
          </>
        )}
        {main ? (
          <View style={{ marginTop: travelling ? 0 : 24 }}>
            <MainTrip
              trip={main}
              today={today}
              onOpen={() => open(main)}
              onToday={() => router.push({ pathname: "/trip/[tripId]/itinerary", params: { tripId: main.id, date: today } })}
            />
          </View>
        ) : (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>여행은 어떻게 시작됐나요?</Text>
            <StartChoices onPick={(way) => router.push({ pathname: "/new-trip", params: { way } })} onCollect={() => router.push("/inbox")} />
          </View>
        )}
        {travelling && <View style={{ marginTop: 20 }}>{discover}</View>}
        <View style={{ marginTop: 16 }}>
          <LinkRow icon="bookmark-outline" text="내 보관함" detail={saved ? `${saved}곳` : undefined} onPress={() => router.push("/places")} last={!toReview} />
          {!!toReview && <LinkRow icon="albums-outline" text="장소를 확인할 게시물" detail={`${toReview}개`} onPress={() => router.push("/inbox")} last />}
        </View>
        {section(ahead.some((t) => tripTime(t, today) === "now") ? "다른 여행" : "준비 중", ahead)}
        {section("지난 여행", past)}
      </Page>
      <Sheet visible={menu} title="더 보기" onClose={() => setMenu(false)}>
        <LinkRow icon="create-outline" text="여행 관리" detail={deletedTrips.length ? `삭제한 여행 ${deletedTrips.length}` : undefined} onPress={() => go("/manage-trips")} />
        <LinkRow icon="file-tray-outline" text="받은 공유·쇼핑 리스트" onPress={() => go("/inbox")} />
        <LinkRow icon="cloud-upload-outline" text="백업·옮기기" onPress={() => go("/backup")} last />
        <Text style={styles.source}>도시 정보 GeoNames (CC BY 4.0)</Text>
      </Sheet>
    </View>
  );
}
function IconButton({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}>
      <Ionicons name={icon} size={26} color={ui.ink} />
    </Pressable>
  );
}
const styles = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 36, fontWeight: "700", letterSpacing: -0.7, color: ui.ink, marginBottom: 16 },
  section: { marginTop: 28 },
  sectionTitle: { fontSize: 20, lineHeight: 28, fontWeight: "700", letterSpacing: -0.4, color: ui.ink, marginBottom: 12 },
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 20 },
  source: { fontSize: 16, lineHeight: 22, color: ui.faint, marginTop: 16 },
});

import { placeIdOfEntry, stopMemo, type StopMemo } from "../../../../entryPlace";
import { MemoEditor, MemoLine } from "../../../../stopMemoUI";
import { TripShareSheet } from "../../../../tripShareUI";
import { dayVisits, visitEligible } from "../../../../visits";
import { Sheet } from "../../../../sheet";
import { LiveRow, StaticRow, useLiveReorder } from "../../../../liveReorder";
import { MEALS, type Meal, type Token, dayMeals, dayTokens, dropToken, slotId, stretchLabels, tokenId, withMeals } from "../../../../mealSlots";
import { moveItem, nearestOrder, pathKm, pinnedTime, reorderedDays } from "../../../../dayReorder";
import { locatePlaces } from "../../../../liveRoutes";
import { QuickAdd } from "../../../../quickAddUI";
import { PlanPaste } from "../../../../planPasteUI";
import { ChatBox } from "../../../../planChatUI";
import { askItineraryChat } from "../../../../itineraryChat";
import { editSnapshot } from "../../../../manualEditing";
import { RouteEnds, RouteTime } from "../../../../routeTimeUI";
import { dayBase, planningModes } from "../../../../planner";
import { editHaptic } from "../../../../haptics";
import { rememberVisit } from "../../../../footprints";
import { localToday } from "../../../../planner";
import { departAt, exactTime, partOfDay, whenLabel } from "../../../../timeOfDay";
import { placeText } from "../../../../placeText";
import { Ionicons } from "@expo/vector-icons";
import { routeMode } from "../../../../planner";
import { inspirationProgress } from "../../../../inspirationProgress";
import { ActivityButton } from "../../../../activityUI";
import { activityLabels, entryActivity, visitWindow } from "../../../../activities";
import { kmText } from "../../../../dayMap";
import { KIND_ICON } from "../../../../placeRow";
import { placeCity } from "../../../../tripCity";
import {
  journeyStop,
  missingPlacePrompt,
  isMaraisWalk,
} from "../../../../journey";
import { dayArrival, stopNumbers } from "../../../../dayStops";
import { flightStep, sameFlight } from "../../../../flightStep";
import React, { useEffect, useRef, useState } from "react";
import {
  Text,
  View,
  Pressable,
  FlatList,
  Alert,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Page, P, Action } from "../../../../ui";
import { WeatherPill } from "../../../../dayWeatherUI";
import { dateLabel, tripPlaces } from "../../../../data";
import type { Day, Entry, MoveHistory, Trip } from "../../../../data";
import { useTrips } from "../../../../store";
import { useTripParams } from "../../../../route";
import {
  entryLocation,
  entryDescription,
  currentRouteNote,
  entryNote,
  NOTHING_YET,
  outdatedAutoLine,
  typedLine,
  navigationUrl,
  directionsUrl,
  legKey,
  modeLabels,
  travelModes,
} from "../../../../routing";
import { cardLayer, radius, ui } from "../../../../theme";
import { HoursSource, StopHours, useHoursList } from "../../../../placeHoursUI";
import { withChatHours } from "../../../../placeHoursStore";
import { photoTarget } from "../../../../placePhotos";
import { NextPhoto, NextPhotoCredit } from "../../../../placePhotoUI";
import { JournalPhoto } from "../../../../journalUI";
import { Keep } from "../../../../keep";
import { cityName, citiesOn } from "../../../../segments";
import { openMap } from "../../../../openMap";
import { CantGo } from "../../../../cantGoUI";
import { canFallThrough, kindsOf } from "../../../../cantGo";
import { type DayRow, type SkippedStop, addMissed, undoAddMissed, canSkip, removeSkipped, skipStop, dayRows, placeMissed, rowId, skippedStops, skippedToWish, unskipStop } from "../../../../skipped";
import { MissedMenu, MissedRow } from "../../../../skippedUI";
import { MoveDay } from "../../../../moveDayUI";
import { shownWhen } from "../../../../moveDay";
import { useInbox } from "../../../../inboxStore";
import { DayTips } from "../../../../tipsUI";
import { plannedStops } from "../../../../shopNames";
import { placeShopping, shoppingList } from "../../../../shopping";
import { StopShopping } from "../../../../shoppingUI";
/**
 * The same building written two ways ("the lane house hotel" and its full address): no move to show.
 * Two addresses that differ stay two places, so a chain's branches are never merged.
 */
function sameSpot(a: { query: string }, b: { query: string }) {
  const [short, long] = [a, b]
    .map((v) => v.query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))
    .sort((x, y) => x.length - y.length);
  return short === long || (short.length >= 8 && long.startsWith(short));
}
export default function Itinerary() {
  const { tripId, date, updatedEntry, addedPlace, planApplied, manualEdited, cantGo, movedNote } =
    useTripParams();
  const {
    trips,
    setMode,
    setTag,
    undoManualEdit,
    changeSkipped,
    canUndoManualEdit,
    setVisit,
    applyChatDays,
    excludeStop,
    confirmPlace,
    setPlaceNote,
    setEntryLine,
  } = useTrips();
  const inbox = useInbox();
  const trip = trips.find((t) => t.id === tripId);
  const japanTransit =
    /japan|일본|日本|東京|tokyo|도쿄|osaka|오사카|kyoto|교토|fukuoka|후쿠오카|sapporo|삿포로|nagoya|나고야|yokohama|요코하마/i.test(
      (trip?.country || "") + " " + (trip?.city || ""),
    );
  const { pendingPosts } = inspirationProgress(trip);
  const [selection, setSelection] = useState(date || "");
  // Stops start folded (number, name, kind, red warnings); the triangle opens notes and buttons.
  const [openStops, setOpenStops] = useState<Set<string>>(() => new Set());
  const toggleStop = (id: string) =>
    setOpenStops((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  // Per date: the first move opened or folded by hand.
  const [openDepartures, setOpenDepartures] = useState<Record<string, boolean>>({});
  const [expandedReasons, setExpandedReasons] = useState<Set<string>>(
    new Set(),
  );
  const [editNotice, setEditNotice] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cityOpen, setCityOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  // Fix the 아침/점심/오후/저녁/밤 label by hand (order and times stay).
  const [mealFor, setMealFor] = useState<Entry | null>(null);
  const [slotFor, setSlotFor] = useState<Meal | null>(null);
  // Quick 가까운 순 sort (no AI): pick stops, then reorder by straight-line distance.
  const [sortPick, setSortPick] = useState<Set<string> | null>(null);
  const [sortBusy, setSortBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  // The next card's ···: what to do with that stop instead.
  const [changeFor, setChangeFor] = useState<Entry | null>(null);
  // Opened from a row of the list: that row's own actions come first.
  const [changeRow, setChangeRow] = useState(false);
  // 다른 곳으로 바꾸기 (a stop that falls through): the stop's id, or "" to pick the stop first.
  const [cantGoFor, setCantGoFor] = useState<string | null>(null);
  // 날짜 변경: the stop's id, or "" to pick the stop first.
  const [moveFor, setMoveFor] = useState<string | null>(null);
  // 메모: the stop being written on, and where its memo is kept.
  const [memoFor, setMemoFor] = useState<{ entry: Entry; date: string; memo: StopMemo } | null>(null);
  // Closing the sheet by accident keeps what was typed until it is saved.
  const memoDrafts = useRef(new Map<string, string>());
  const memoKey = (m: { entry: Entry; memo: StopMemo }) => m.memo.placeId || `entry:${m.entry.id}`;
  const [error, setError] = useState("");
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Small phones: the next card's three buttons fit only as short words without icons.
  const narrow = width < 380;
  // Five dates and the round + fit side by side.
  const stripWidth = width - 40 - 56;
  const dateWidth = Math.max(52, stripWidth / Math.min(trip?.days.length || 1, 5));
  useEffect(() => {
    if (date) setSelection(date);
    setError("");
  }, [date, tripId]);
  // Opened from the place screen for one stop.
  useEffect(() => {
    if (!cantGo) return;
    setCantGoFor(cantGo);
    router.setParams({ cantGo: "" });
  }, [cantGo]);
  const day =
    trip?.days.find((d) => d.date === selection) ||
    trip?.days.find((d) => d.date === localToday()) ||
    trip?.days[0];
  const here = trip && day ? citiesOn(trip, day.date) : undefined;
  // The date strip follows the open day: a long trip's later days start off screen.
  const dateStrip = useRef<FlatList<Day> | null>(null);
  function showOpenDate(animated: boolean) {
    const index = trip?.days.findIndex((d) => d.date === day?.date) ?? -1;
    if (!trip || index < 0) return;
    const visible = stripWidth;
    const end = Math.max(0, trip.days.length * dateWidth - visible);
    const centred = index * dateWidth - (visible - dateWidth) / 2;
    dateStrip.current?.scrollToOffset({ offset: Math.min(end, Math.max(0, centred)), animated });
  }
  useEffect(() => showOpenDate(true), [day?.date, dateWidth]);
  const visits = trip && day ? dayVisits(trip, day) : null;
  const footprintTitle =
    day?.date === localToday() ? "오늘의 발자취" : "이날의 발자취";
  function openFootprints() {
    if (!day) return;
    router.push({
      pathname: "/trip/[tripId]/footprints",
      params: { tripId, date: day.date },
    });
  }
  // Decided 12-19: after 완료 on a place, offer one photo for the record (fades away on its own).
  const [photoAsk, setPhotoAsk] = useState<{ id: string; date: string; name: string } | null>(null);
  const photoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (photoTimer.current) clearTimeout(photoTimer.current);
  }, []);
  function toggleVisit(item: Entry) {
    if (!day) return;
    const r = setVisit(tripId, day.date, item.id, !item.visitedOn);
    if (r.ok) {
      editHaptic();
      void rememberVisit(tripId, day.date, item.id, !item.visitedOn);
      if (!item.visitedOn && trip && visitEligible(item, trip) && !trip.journal?.some((j) => j.entryId === item.id)) {
        setPhotoAsk({ id: item.id, date: day.date, name: placeText(item.name) });
        if (photoTimer.current) clearTimeout(photoTimer.current);
        photoTimer.current = setTimeout(() => setPhotoAsk(null), 6000);
      } else setPhotoAsk(null);
    } else setError(r.message);
  }
  const base =
    trip?.planning && day ? dayBase(trip, trip.planning, day.date) : undefined;
  const locatedStops =
    trip && day
      ? day.items
          .map((_, i) => journeyStop(trip, day, i))
          .filter((stop) => !!stop.location)
      : [];
  // The arrival card sits on top only when the day starts with landing.
  const { flight: arrivalFlight, entry: arrivalEntry } = dayArrival(trip, day);
  const numbers = day ? stopNumbers(trip, day, arrivalEntry?.id) : undefined;
  const airportNext = arrivalFlight
    ? locatedStops.find(
        (stop) =>
          stop.entry.id !== arrivalEntry?.id &&
          stop.location?.query.trim().toLowerCase() !==
            arrivalFlight.query.trim().toLowerCase() &&
          stop.entry.time >= arrivalFlight.time,
      )
    : undefined;
  // Hold a stop to drag it, swipe left to delete; saved at once with an undo toast.
  const pageScroll = useRef<ScrollView | null>(null);
  const pageOffset = useRef(0);
  const [toast, setToast] = useState("");
  /** What 되돌리기 in the toast does; "none" hides it. */
  const toastUndo = useRef<"edit" | "none" | (() => { ok: boolean; message: string })>("edit");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  function showToast(message: string, undo: typeof toastUndo.current = "edit") {
    toastUndo.current = undo;
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 7000);
  }
  // A stop's day was changed on the place screen: show its new day and what moved.
  useEffect(() => {
    if (!movedNote) return;
    if (date) setSelection(date);
    showToast(movedNote);
    router.setParams({ movedNote: "" });
  }, [movedNote]);
  /** Saves with 되돌리기 in the toast; returns the problem, or "" when saved. */
  function saveDays(days: Day[], message: string, sendBack: boolean | Entry[] = true, moved?: MoveHistory): string {
    if (!trip) return "";
    const r = applyChatDays(trip.id, days, editSnapshot(trip), Array.isArray(sendBack) ? sendBack : sendBack ? removedStops(trip.days, days) : undefined, moved);
    if (!r.ok) {
      setError(r.message);
      return r.message;
    }
    setError("");
    editHaptic();
    showToast(message);
    return "";
  }
  function openMemo(entry: Entry, own = false) {
    if (trip && day) setMemoFor({ entry, date: day.date, memo: stopMemo(trip, entry, own) });
  }
  /** Returns the problem, or "" when saved. */
  function saveMemo(text: string): string {
    if (!memoFor) return "";
    const { entry, date, memo } = memoFor;
    const write = (v: string) => (memo.placeId ? setPlaceNote(tripId, memo.placeId, v) : setEntryLine(tripId, date, entry.id, v));
    const r = write(text);
    if (!r.ok) return r.message;
    memoDrafts.current.delete(memoKey(memoFor));
    setMemoFor(null);
    setError("");
    editHaptic();
    showToast(r.message, () => write(memo.text));
    return "";
  }
  const skippedAt = useRef(0);
  /** 건너뛰기 · 못 갔어요: off the plan, kept on this day as 못 간 곳. */
  function skip(entry: Entry) {
    // The next stop's button lands in the same place, so a double tap must not skip that one too.
    if (!trip || !day || Date.now() - skippedAt.current < 700) return;
    const date = day.date;
    const booked = pinnedTime(trip, date, entry);
    if (changeMissed((t) => skipStop(t, date, entry.id), `${placeText(entry.name)}, 못 간 곳으로 남겼어요.${booked ? " 예약 취소는 직접 해 주세요." : ""}`, (t) => unskipStop(t, date, entry.id)))
      skippedAt.current = Date.now();
  }
  function changeMissed(change: (t: Trip) => Trip | undefined, message: string, undo?: (t: Trip) => Trip | undefined) {
    const r = changeSkipped(tripId, change);
    if (!r.ok) return setError(r.message), false;
    setError("");
    editHaptic();
    showToast(message, undo ? () => changeSkipped(tripId, undo) : "none");
    return true;
  }
  const [missedFor, setMissedFor] = useState<SkippedStop | null>(null);
  const missedToWish = (x: SkippedStop) =>
    void changeMissed((t) => skippedToWish(t, x.date, x.entry.id), `${placeText(x.entry.name)}, 가고 싶은 곳으로 보냈어요.`);
  const eraseMissed = (x: SkippedStop) => {
    const old = trip?.skipped;
    changeMissed(
      (t) => removeSkipped(t, x.date, x.entry.id),
      `${placeText(x.entry.name)}, 못 간 곳에서 지웠어요.`,
      (t) => ({ ...t, skipped: old }),
    );
  };
  const visibleItems = day?.items.filter((e) => e.id !== arrivalEntry?.id) || [];
  // Meal slots (아침 · 점심 · 저녁): a stop dropped under an empty slot becomes that meal.
  const mealKind = (e: Entry) => (trip && flightStep(e, trip) ? ("flight" as const) : entryActivity(e, trip));
  const meals = day ? dayMeals(day, visibleItems, mealKind) : {};
  const tokens: Token[] = day ? dayTokens(visibleItems, meals, day.skipMeals) : [];
  const stretch = stretchLabels(tokens);
  // What is on the screen, top to bottom: stops, empty meals and 못 간 곳. All of them take part in a drag.
  const missedStops = trip && day ? skippedStops(trip, day.date) : [];
  const rowsOf = (list: Token[]) => dayRows(list, missedStops);
  const rows = rowsOf(tokens);
  function withArrival(order: Entry[]) {
    if (!day || !arrivalEntry) return order;
    const at = day.items.findIndex((e) => e.id === arrivalEntry.id);
    return at >= 0 ? [...order.slice(0, at), arrivalEntry, ...order.slice(at)] : order;
  }
  function saveMeals(order: Entry[], next: Record<string, Meal>, message: string, skip?: string[]): string {
    if (!trip || !day) return "";
    const sameOrder = order.every((e, i) => e.id === visibleItems[i]?.id);
    const days = sameOrder ? trip.days : reorderedDays(trip, day.date, withArrival(order));
    return saveDays(
      days.map((d) => (d.date === day.date ? withMeals(d, d.items, next, skip) : d)),
      message,
      false,
    );
  }
  /** `to` counts stops and empty meals. `shown`: the whole new order after a drag, 못 간 곳 included. */
  function dropAt(id: string, to: number, shown?: DayRow[]) {
    if (!trip || !day) return;
    const at = shown?.findIndex((x) => rowId(x) === id) ?? -1;
    const r = dropToken(tokens, id, to, !shown || shown[at - 1]?.type !== "missed");
    const item = visibleItems.find((e) => e.id === id);
    if (!r || !item) return;
    const meal = r.meals[id];
    // Only passed a 못 간 곳: the plan itself is the same, so there is nothing to retime.
    if (shown && meal === meals[id] && r.order.every((e, i) => e.id === visibleItems[i].id)) {
      const old = trip.skipped;
      changeMissed((t) => placeMissed(t, day.date, shown, undefined, tokens), `${placeText(item.name)}, 자리를 옮겼어요.`, (t) => ({ ...t, skipped: old }));
      return;
    }
    confirmPinned(item, "옮길까요", () => {
      const failed = saveMeals(
        r.order,
        r.meals,
        meal && meal !== meals[id] ? `${placeText(item.name)}을 ${meal}으로 넣었어요.` : "순서를 바꾸고 시간을 다시 맞췄어요.",
      );
      if (failed || !shown || !missedStops.length) return;
      // The 못 간 곳 stay where they are on the screen, and 되돌리기 brings both back.
      const old = trip.skipped;
      changeSkipped(tripId, (t) => {
        // From the day as saved: its new times decide where the empty meals are now.
        const saved = t.days.find((d) => d.date === day.date)!.items.filter((e) => e.id !== arrivalEntry?.id);
        return placeMissed(t, day.date, shown, undefined, dayTokens(saved, r.meals, day.skipMeals));
      });
      toastUndo.current = () => {
        const undone = undoManualEdit(tripId);
        if (undone.ok) changeSkipped(tripId, (t) => ({ ...t, skipped: old }));
        return undone;
      };
    });
  }
  function dropRow(id: string, to: number) {
    if (!trip || !day) return;
    const shown = moveItem(rows, rows.findIndex((x) => rowId(x) === id), to);
    const moved = rows.find((x) => rowId(x) === id);
    if (moved?.type === "missed") {
      const old = trip.skipped;
      changeMissed(
        (t) => placeMissed(t, day.date, shown, moved.stop.entry.id),
        `${placeText(moved.stop.entry.name)}, 자리를 옮겼어요.`,
        (t) => ({ ...t, skipped: old }),
      );
    } else if (moved?.type === "item")
      dropAt(id, shown.slice(0, shown.indexOf(moved)).filter((x) => x.type !== "missed").length, shown);
  }
  const live = useLiveReorder({
    ids: rows.map(rowId),
    scroll: pageScroll,
    scrollY: pageOffset,
    onDrop: dropRow,
  });
  /** Put a stop into an empty slot, as if it were dragged right under it. */
  function fillSlot(meal: Meal, id: string) {
    const from = tokens.findIndex((t) => tokenId(t) === id);
    const at = tokens.findIndex((t) => tokenId(t) === slotId(meal));
    if (from < 0 || at < 0) return;
    dropAt(id, (from < at ? at - 1 : at) + 1);
  }
  function setMeal(item: Entry, meal: Meal | null) {
    const next: Record<string, Meal> = {};
    for (const [k, v] of Object.entries(meals)) if (k !== item.id && v !== meal) next[k] = v;
    if (meal) next[item.id] = meal;
    saveMeals(
      visibleItems,
      next,
      meal ? `${placeText(item.name)}을 ${meal}으로 정했어요.` : `${placeText(item.name)}을 끼니에서 뺐어요.`,
      (day?.skipMeals || []).filter((m) => m !== meal),
    );
  }
  function toggleSkip(meal: Meal) {
    if (!day) return;
    const skip = day.skipMeals || [];
    const on = skip.includes(meal);
    saveMeals(visibleItems, meals, on ? `${meal} 칸을 다시 열었어요.` : `${meal}은 건너뛸게요.`, on ? skip.filter((m) => m !== meal) : [...skip, meal]);
  }
  function renderSlot(t: Extract<Token, { type: "slot" }>) {
    const id = slotId(t.meal);
    const props = live.rowProps(id);
    return (
      <StaticRow key={id} id={id} shift={props.shift} slow={props.slow} boxes={props.boxes}>
        {t.skipped ? (
          <View style={styles.slotSkipped}>
            <Rail top={railTop(id)} bottom={railBottom(id)} dot />
            <Text style={styles.slotSkippedText}>{t.meal} · 건너뜀</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t.meal} 칸 다시 열기`}
              onPress={() => toggleSkip(t.meal)}
              hitSlop={8}
            >
              <Text style={styles.slotSkippedText}>되돌리기</Text>
            </Pressable>
          </View>
        ) : (
          <View>
          <Rail top={railTop(id)} bottom={railBottom(id)} />
          <View style={styles.slot}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t.meal} 칸에 넣을 장소 고르기`}
              disabled={!!sortPick}
              onPress={() => !live.pressBlocked() && setSlotFor(t.meal)}
              style={styles.slotBody}
            >
              <View style={styles.markerCell}>
                <View style={styles.marker}>
                  <Ionicons name="restaurant-outline" size={17} color={ui.ink} />
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.slotTitle}>{t.meal}</Text>
                <Text style={styles.slotHint} numberOfLines={1}>장소를 추가해 보세요</Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t.meal} 건너뛰기`}
              disabled={!!sortPick}
              onPress={() => toggleSkip(t.meal)}
              hitSlop={6}
              style={styles.slotSkip}
            >
              <Text style={styles.slotHint}>건너뛰기</Text>
            </Pressable>
            {/* The same as tapping the row; screen readers already have that one. */}
            <Pressable
              accessible={false}
              disabled={!!sortPick}
              onPress={() => !live.pressBlocked() && setSlotFor(t.meal)}
              hitSlop={4}
              style={styles.slotAdd}
            >
              <Ionicons name="add" size={22} color={ui.ink} />
            </Pressable>
          </View>
          </View>
        )}
      </StaticRow>
    );
  }
  // Flights and reservations have a fixed clock time: ask once before moving or removing them.
  function confirmPinned(item: Entry, verb: string, go: () => void) {
    if (!trip || !day || !pinnedTime(trip, day.date, item)) return go();
    Alert.alert(
      `${placeText(item.name)}`,
      `시간이 정해진 예약·항공 일정이에요. 그래도 ${verb}?`,
      [
        { text: "취소", style: "cancel" },
        { text: "네", onPress: go },
      ],
    );
  }
  // Taking a stop off the day sends it back to "가고 싶은 곳" (it is not lost).
  function deleteEntry(item: Entry) {
    if (!trip || !day) return;
    confirmPinned(item, "일정에서 뺄까요", () =>
      saveDays(
        trip.days.map((d) =>
          d.date === day.date ? { ...d, items: d.items.filter((e) => e.id !== item.id) } : d,
        ),
        item.anchorKey
          ? `${placeText(item.name)} 일정에서 뺐어요.`
          : `${placeText(item.name)}, 가고 싶은 곳으로 돌려보냈어요.`,
      ),
    );
  }
  // 삭제: gone for good (duplicates), not sent back to 가고 싶은 곳.
  function eraseEntry(item: Entry) {
    if (!trip || !day) return;
    confirmPinned(item, "일정에서 삭제할까요", () =>
      saveDays(
        trip.days.map((d) =>
          d.date === day.date ? { ...d, items: d.items.filter((e) => e.id !== item.id) } : d,
        ),
        `${placeText(item.name)} 삭제했어요.`,
        false,
      ),
    );
  }
  // 이번 여행에서 제외: off this day and out of 가고 싶은 곳 too; the toast brings both back.
  function exclude(item: Entry) {
    if (!trip || !day) return;
    confirmPinned(item, "이번 여행에서 제외할까요", () => {
      const r = excludeStop(trip.id, day.date, item.id);
      if (!r.ok) return setError(r.message);
      setError("");
      editHaptic();
      showToast(r.message);
    });
  }
  const sortable = (e: Entry) => !!trip && !!day && !pinnedTime(trip, day.date, e) && !!entryLocation(e);
  const allToSort = () =>
    new Set((day?.items || []).filter((e) => sortable(e) && !e.visitedOn && !e.anchorKey).map((e) => e.id));
  function startSort() {
    if (!day) return;
    editHaptic();
    setSortPick(allToSort());
  }
  async function runSort(picked: Set<string>) {
    if (!trip || !day || sortBusy) return;
    editHaptic();
    setSortBusy(true);
    try {
      const at = (e: Entry) => entryLocation(e)?.query || "";
      const coords = await locatePlaces(day.items.map(at).filter(Boolean));
      const where = (e: Entry) => coords.get(at(e));
      const order = nearestOrder(trip, day.date, day.items, picked, where);
      if (day.items.filter((e) => picked.has(e.id) && where(e)).length < 2) throw Error("no coordinates");
      const saved = pathKm(day.items, where) - pathKm(order, where);
      // Always taking the nearest next stop can still end up longer overall: then today's order stays.
      if (saved < 0.05) showToast("이미 가까운 순이에요.");
      else {
        const message = `직선거리로 ${kmText(saved)} 줄었어요.`;
        // Meals that kept their place also keep their name, instead of being guessed again from the new order.
        const shown = order.filter((e) => e.id !== arrivalEntry?.id);
        await live.glideTo(rowsOf(dayTokens(shown, meals, day.skipMeals)).map(rowId), () => {
          if (Object.keys(meals).some((id) => picked.has(id))) saveDays(reorderedDays(trip, day.date, order), message, false);
          else saveMeals(shown, meals, message);
        });
      }
      setSortPick(null);
    } catch {
      setError("위치를 불러오지 못했어요. 잠시 뒤 다시 해 주세요.");
    } finally {
      setSortBusy(false);
    }
  }
  const stopNames = trip ? plannedStops([trip], localToday()).flatMap((x) => x.names) : [];
  const isToday = day?.date === localToday();
  // Opening hours only where they still matter: stops ahead, at places with a confirmed address.
  const savedPlaces = new Map(tripPlaces(trip).map((p) => [p.id, p]));
  // One tap: what still lies ahead and can happen at any hour. Meals, bookings and places that belong
  // to a time of day (a brunch, a bar) stay where they are, and the rest is ordered around them.
  const easyToMove = (day?.items || []).filter(
    (e) =>
      sortable(e) && !e.visitedOn && !e.anchorKey && !meals[e.id] &&
      !visitWindow(e.name, `${e.customTag || ""} ${savedPlaces.get(entryLocation(e)?.placeId || e.placeId || "")?.category || ""}`),
  );
  const hoursOf = (e?: Entry) => {
    const p = e && savedPlaces.get(entryLocation(e)?.placeId || e.placeId || "");
    if (!p || !trip || !day || !canFallThrough(trip, day.date, e)) return undefined;
    return photoTarget(p, !("matchStatus" in p) || p.matchStatus === "confirmed");
  };
  const dayHours = (day?.items || []).map(hoursOf).filter((t) => !!t);
  useHoursList(dayHours);
  // The day does not close at midnight: on an earlier day the same card asks about each stop left unticked.
  const isPast = !!day && day.date < localToday();
  const unticked = isPast && trip ? visibleItems.filter((e) => !e.visitedOn && canSkip(trip, day.date, e)) : [];
  const nextUp = isToday ? visibleItems.find((e) => !e.visitedOn) : unticked[0];
  // Clock time only for bookings, flights and check-in/out; otherwise 아침 · 점심 · 오후 · 저녁.
  const nextLocation = nextUp ? entryLocation(nextUp) : undefined;
  const firstStop = locatedStops[0]?.location;
  const lastStop = locatedStops[locatedStops.length - 1]?.location;
  const updatedIndex = day?.items.findIndex((e) => e.id === updatedEntry) ?? -1;
  const updatedWalk =
    trip && day && updatedIndex > 0
      ? journeyStop(trip, day, updatedIndex - 1).suggestion
      : undefined;
  // The one Google photo on this screen (each counts against the free monthly limit).
  const nextSaved = nextUp && savedPlaces.get(nextLocation?.placeId || nextUp.placeId || "");
  // Google photos are paid for by the view: only today's card asks for one.
  const nextPhoto =
    isToday && nextSaved
      ? photoTarget(nextSaved, !("matchStatus" in nextSaved) || nextSaved.matchStatus === "confirmed")
      : undefined;
  // Leaving the hotel: one quiet line before the first stop. On a day with a flight or two cities
  // it opens by itself; a tap opens or folds it on any day.
  const departure =
    !arrivalFlight &&
    base?.startsFrom &&
    firstStop &&
    !sameSpot(base.startsFrom, firstStop)
      ? { origin: base.startsFrom, stop: firstStop, entry: locatedStops[0].entry }
      : undefined;
  const travelDay =
    !!trip && !!day && (day.items.some((e) => !!flightStep(e, trip)) || citiesOn(trip, day.date).length > 1);
  const departureOpen = (day && openDepartures[day.date]) ?? travelDay;
  // The day's first and last row: the hotel on the timeline, with the move to or from it as a pill.
  function renderEnd(end: {
    key: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    title: string;
    line: string;
    from: { name: string; query: string };
    to: { name: string; query: string };
    legId: string;
    entry: Entry;
    open: boolean;
    leaving: boolean;
  }) {
    const { from, to, entry } = end;
    const time = (compact: boolean) => (
      <RouteTime
        here={here}
        compact={compact}
        line={compact}
        key={from.query + to.query}
        unavailableTransit={japanTransit}
        from={from.query}
        to={to.query}
        departAt={departAt(trip, day!.date, day!.items, day!.items.findIndex((e) => e.id === entry.id))}
        mode={
          day?.travelModes?.[end.legId] ||
          (entry.needsTransitCheck ? "transit" : planningModes(trip?.planning)[0])
        }
        pendingTransit={!!entry.needsTransitCheck}
      />
    );
    const toggle = () => !live.pressBlocked() && setOpenDepartures((old) => ({ ...old, [end.key]: !end.open }));
    const hotel = (
      <View style={styles.entry}>
        <Rail top={!end.leaving} bottom={end.leaving} />
        <View style={styles.markerCell}>
          <View style={styles.marker}>
            <Ionicons name={end.icon} size={17} color={ui.ink} />
          </View>
        </View>
        <View style={[styles.content, { justifyContent: "center" }]}>
          <Text style={styles.title}>{end.leaving ? from.name : to.name}</Text>
          <Text style={styles.metaText}>{end.leaving ? "숙소에서 출발" : "숙소로 돌아가기"}</Text>
        </View>
      </View>
    );
    const move = (
      <View>
        <Rail top bottom />
        {end.open ? (
          <View style={styles.leg}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${end.line}, 접기`}
              accessibilityState={{ expanded: true }}
              onPress={toggle}
              style={styles.legHead}
            >
              <Text style={[styles.legTitle, { flex: 1, marginBottom: 0 }]}>{end.title}</Text>
              <Ionicons name="chevron-up" size={18} color={ui.faint} />
            </Pressable>
            <RouteEnds from={from.name} to={to.name} />
            {time(false)}
          </View>
        ) : (
          <MovePill label={`${end.line}, 자세히 보기`} onPress={toggle}>
            {time(true)}
          </MovePill>
        )}
      </View>
    );
    return end.leaving ? (
      <>
        {hotel}
        {move}
      </>
    ) : (
      <>
        {move}
        {hotel}
      </>
    );
  }
  function renderDeparture() {
    if (!departure || !day) return null;
    const { origin, stop, entry } = departure;
    return renderEnd({
      key: day.date,
      icon: "bed-outline",
      leaving: true,
      title: "첫 이동",
      line: `${origin.name}에서 출발`,
      from: origin,
      to: { name: placeText(entry.name), query: stop.query },
      legId: legKey("origin", entry.id),
      entry,
      open: departureOpen,
    });
  }
  function renderReturn() {
    const destination = base?.destination;
    const entry = locatedStops[locatedStops.length - 1]?.entry;
    if (!day || !destination || !lastStop || !entry) return null;
    if (sameSpot(destination, lastStop)) return null;
    const key = `${day.date}|end`;
    return renderEnd({
      key,
      icon: "bed-outline",
      leaving: false,
      title: "마지막 이동",
      line: `${destination.name}까지`,
      from: { name: placeText(entry.name), query: lastStop.query },
      to: destination,
      legId: legKey(entry.id, "destination"),
      entry,
      open: openDepartures[key] ?? false,
    });
  }
  const returnRow = renderReturn();
  const missedCount = missedStops.length;
  // The line runs from the first marker of the day to the last one.
  const firstRow = rows.length ? rowId(rows[0]) : "";
  const lastRow = rows.length ? rowId(rows[rows.length - 1]) : "";
  const railTop = (id: string) => id !== firstRow || !!departure;
  const railBottom = (id: string) => id !== lastRow || !!returnRow;
  /** What is shown above a stop ("" = after the last one): empty meals and 못 간 곳. */
  function renderGap(key: string) {
    const end = key ? rows.findIndex((x) => rowId(x) === key) : rows.length;
    let start = end;
    while (start > 0 && rows[start - 1].type !== "item") start--;
    return rows.slice(start, end).map((x) => (x.type === "slot" ? renderSlot(x) : x.type === "missed" ? renderMissed(x.stop) : null));
  }
  function renderMissed(x: SkippedStop) {
    const id = `missed:${x.entry.id}`;
    const name = placeText(x.entry.name);
    const detailId = trip && placeIdOfEntry(trip, x.date, x.entry);
    return (
      <LiveRow
        key={id}
        {...live.rowProps(id)}
        label={`${name} 못 간 곳`}
        onDelete={() => missedToWish(x)}
        onErase={() => eraseMissed(x)}
        onSwiping={live.setSwiping}
      >
        <MissedRow
          stop={x}
          when={whenLabel(trip, x.date, x.entry)}
          compact={!!live.active}
          blocked={live.pressBlocked}
          rail={!live.active && <Rail top={railTop(id)} bottom={railBottom(id)} />}
          onOpen={detailId ? () => router.push({ pathname: "/trip/[tripId]/place/[placeId]", params: { tripId, placeId: detailId } }) : undefined}
          onMenu={() => {
            editHaptic();
            setMissedFor(x);
          }}
        />
      </LiveRow>
    );
  }
  const cities = trip && day ? citiesOn(trip, day.date) : [];
  const jumpCities = (trip?.segments?.length || 0) > 1;
  /** The bookmark on a row: a stop to keep whatever else changes. */
  function toggleMust(item: Entry) {
    if (!trip || !day) return;
    saveDays(
      trip.days.map((d) =>
        d.date === day.date
          ? { ...d, items: d.items.map((e) => (e.id === item.id ? { ...e, must: !e.must || undefined } : e)) }
          : d,
      ),
      item.must ? `${placeText(item.name)} 꼭 갈 곳 표시를 뺐어요.` : `${placeText(item.name)}을 꼭 갈 곳으로 표시했어요.`,
      false,
    );
  }
  const manualEdit = (entryId?: string) => {
    editHaptic();
    router.push({
      pathname: "/trip/[tripId]/edit-itinerary",
      params: { tripId, date: day?.date, ...(entryId ? { entryId } : {}) },
    });
  };
  const editLocation = (item: Entry) =>
    router.push({
      pathname: "/trip/[tripId]/entry/[entryId]",
      params: { tripId, date: day!.date, entryId: item.id },
    });
  const open = (url: string) =>
    openMap(url).catch(() =>
      setError("지도를 열지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요."),
    );
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }} onTouchStart={live.rescue}>
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.headerSide}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="여행 홈으로"
          onPress={() => router.navigate({ pathname: "/trip/[tripId]", params: { tripId } })}
          style={styles.headerButton}
        >
          <Ionicons name="chevron-back" size={26} color={ui.ink} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole={jumpCities ? "button" : "header"}
        accessibilityLabel={jumpCities ? `${cities.map((c) => cityName(c.city)).join(", ")}, 다른 도시 일정 보기` : undefined}
        disabled={!jumpCities}
        onPress={() => setCityOpen(true)}
        style={styles.headerTitle}
      >
        <Text style={styles.headerText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {cities.map((c) => cityName(c.city)).filter(Boolean).join(" → ") || "일정"}
        </Text>
        {jumpCities && <Ionicons name="chevron-down" size={18} color={ui.ink} />}
      </Pressable>
      <View style={[styles.headerSide, { justifyContent: "flex-end" }]}>
        {!!day && locatedStops.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="이 날 동선 지도에서 보기"
            onPress={() => router.push({ pathname: "/trip/[tripId]/day-map", params: { tripId, date: day.date } })}
            style={styles.headerButton}
          >
            <Ionicons name="map-outline" size={22} color={ui.ink} />
          </Pressable>
        )}
        {!!trip && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="일정 메뉴 더 보기"
            onPress={() => {
              editHaptic();
              setMenuOpen(true);
            }}
            style={styles.headerButton}
          >
            <Ionicons name="ellipsis-horizontal" size={22} color={ui.ink} />
          </Pressable>
        )}
      </View>
    </View>
    <Page
      stickyHeaderIndices={[0]}
      scrollEnabled={!live.scrollLocked}
      scrollRef={pageScroll}
      offsetRef={pageOffset}
    >
      <View
        style={{
          backgroundColor: ui.bg,
          // Full width, so card shadows never show beside the sticky strip.
          marginHorizontal: -20,
          paddingHorizontal: 20,
          borderBottomWidth: 1,
          borderColor: ui.hair,
          marginBottom: 20,
        }}
      >
        {/* On iPhone a sticky header's own style moves to a wrapper around it, so the row needs its own view. */}
        <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Keep deps={[trip?.days, day?.date, dateWidth]} render={() => (
        <FlatList
          ref={dateStrip}
          getItemLayout={(_, index) => ({ length: dateWidth, offset: dateWidth * index, index })}
          onContentSizeChange={() => showOpenDate(false)}
          data={trip?.days || []}
          keyExtractor={(d) => d.date}
          extraData={day?.date}
          horizontal
          style={{ width: stripWidth, flexGrow: 0, flexShrink: 0, height: 84 }}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 0 }}
          renderItem={({ item: d, index: i }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: day?.date === d.date }}
              accessibilityLabel={dateLabel(d.date)}
              key={d.date}
              onPress={() => {
                setSelection(d.date);
                setError("");
              }}
              style={{ width: dateWidth, height: 80, alignItems: "center", justifyContent: "center" }}
            >
              <View style={[styles.date, day?.date === d.date && { backgroundColor: ui.footprint }]}>
                <Text style={[styles.dateNumber, day?.date === d.date && { fontWeight: "700" }]}>
                  {Number(d.date.slice(8))}
                </Text>
                <Text style={[styles.dateDay, day?.date === d.date && { color: ui.ink }]}>
                  {["일", "월", "화", "수", "목", "금", "토"][new Date(d.date + "T12:00:00").getDay()]}
                </Text>
              </View>
            </Pressable>
          )}
        />
        )} />
        {!!trip?.days.length && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="여행 날짜 늘리기·바꾸기"
            onPress={() => router.push({ pathname: "/trip/[tripId]/edit", params: { tripId } })}
            style={[styles.roundButton, { marginLeft: 12 }]}
          >
            <Ionicons name="add" size={22} color={ui.ink} />
          </Pressable>
        )}
        </View>
      </View>
      {!!error && (
        <Text
          accessibilityRole="alert"
          style={{ color: "#A23C2B", marginBottom: 12 }}
        >
          {error}
        </Text>
      )}
      {manualEdited === "1" && (
        <View
          style={{
            padding: 12,
            backgroundColor: ui.subtle,
            marginBottom: 16,
            borderRadius: 8,
          }}
        >
          <Text style={{ fontSize: 16, color: ui.ink }}>
            {editNotice || "수동 편집을 저장했어요."}
          </Text>
          {canUndoManualEdit(tripId) && (
            <Action
              title="방금 편집 되돌리기"
              tone="link"
              onPress={() => {
                const r = undoManualEdit(tripId);
                if (r.ok) setEditNotice(r.message);
                else setError(r.message);
              }}
            />
          )}
        </View>
      )}
      {day ? (
        <>
          {!!planApplied && /^\d+$/.test(planApplied) && (
            <Text
              accessibilityRole="alert"
              style={{
                fontSize: 16,
                lineHeight: 24,
                color: ui.accent,
                marginBottom: 12,
              }}
            >
              AI 제안 {planApplied}곳과 식사·고정 일정을 추가했어요.
            </Text>
          )}
          <View style={{ paddingTop: 4, marginBottom: 20 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  accessibilityRole="header"
                  style={{ fontSize: 26, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5, color: ui.ink }}
                >
                  {dateLabel(day.date)}
                </Text>
              </View>
              {!!trip && cities.length > 0 && (
                <WeatherPill
                  city={cities[cities.length - 1].city}
                  country={cities[cities.length - 1].country || ""}
                  name={cityName(cities[cities.length - 1].city)}
                  date={day.date}
                />
              )}
            </View>
            <Text
              style={styles.dayCount}
              numberOfLines={2}
              {...(visits?.places.length
                ? {
                    accessibilityRole: "progressbar" as const,
                    accessibilityValue: {
                      min: 0,
                      max: visits.places.length,
                      now: visits.done.length,
                      text: `${visits.places.length}곳 중 ${visits.done.length}곳 방문`,
                    },
                  }
                : {})}
            >
              {[
                cities.map((c) => cityName(c.city)).filter(Boolean).join(" → "),
                `${day.items.length + (arrivalFlight && !arrivalEntry ? 1 : 0)}개 일정`,
                visits?.places.length ? `방문 ${visits.done.length}/${visits.places.length}` : "",
                missedCount ? `못 간 곳 ${missedCount}` : "",
              ].filter(Boolean).join(" · ")}
            </Text>
          </View>
          {!!trip && <DayTips trip={trip} date={day.date} />}
          {!!nextUp && (
            <View style={styles.next}>
              <View style={styles.nextBody}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
                <NextPhoto
                  target={nextPhoto}
                  label={`${placeText(nextUp.name)} 사진`}
                  icon={KIND_ICON[(trip && kindsOf(trip, nextUp)[0]) || "etc"]}
                />
                <View
                  accessible
                  accessibilityLabel={`${isPast ? "다녀왔는지 확인할 곳" : "다음 일정"} ${whenLabel(trip, day.date, nextUp)} ${placeText(nextUp.name)}`}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <Text style={styles.nextLabel}>
                    {isPast ? `여기 다녀왔나요? · ${unticked.length}곳 남음` : `다음 · ${whenLabel(trip, day.date, nextUp)}`}
                  </Text>
                  <Text style={styles.nextName} numberOfLines={2}>
                    {placeText(nextUp.name)}
                  </Text>
                  <Text style={styles.nextLabel} numberOfLines={1}>
                    {[
                      nextUp.customTag || nextSaved?.category || activityLabels[entryActivity(nextUp, trip)],
                      trip && nextSaved ? cityName(placeCity(trip, nextSaved)) : "",
                    ].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                {!!trip && canFallThrough(trip, day.date, nextUp) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${placeText(nextUp.name)} 일정 관리`}
                    onPress={() => {
                      editHaptic();
                      setChangeRow(false);
                      setChangeFor(nextUp);
                    }}
                    style={styles.nextMore}
                  >
                    <Ionicons name="ellipsis-horizontal" size={20} color={ui.muted} />
                  </Pressable>
                )}
              </View>
              <View style={styles.nextRow}>
                {!!nextLocation && !isPast && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${placeText(nextUp.name)} 길찾기`}
                    onPress={() => open(navigationUrl(nextLocation, day.travelModes?.[legKey("origin", nextUp.id)] || planningModes(trip?.planning)[0], here))}
                    style={styles.nextButton}
                  >
                    {!narrow && <Ionicons name="navigate" size={16} color={ui.ink} />}
                    <Text style={styles.nextButtonText} numberOfLines={1}>길찾기</Text>
                  </Pressable>
                )}
                {!!trip && canSkip(trip, day.date, nextUp) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${placeText(nextUp.name)} ${isPast ? "못 갔어요" : "건너뛰기"}`}
                    onPress={() => skip(nextUp)}
                    style={styles.nextButton}
                  >
                    <Text style={styles.nextButtonText} numberOfLines={1}>{isPast ? "못 갔어요" : "건너뛰기"}</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${placeText(nextUp.name)} ${isPast ? "다녀왔어요" : "완료"}`}
                  onPress={() => toggleVisit(nextUp)}
                  style={[styles.nextButton, { flex: narrow ? 1 : 1.25, backgroundColor: ui.ink, borderColor: ui.ink }]}
                >
                  {!narrow && <Ionicons name="checkmark" size={18} color="#fff" />}
                  <Text style={[styles.nextButtonText, { color: "#fff" }]} numberOfLines={1}>
                    {isPast ? "다녀왔어요" : !narrow && trip && visitEligible(nextUp, trip) ? "방문 완료" : "완료"}
                  </Text>
                </Pressable>
              </View>
              <NextPhotoCredit target={nextPhoto} />
              </View>
            </View>
          )}
          {trip?.replanHistory?.flatMap((h) =>
            h.changes
              .filter((c) => c.fromDate === day.date)
              .map((c) => (
                <Text
                  key={h.id + c.entryId}
                  style={{
                    fontSize: 16,
                    lineHeight: 22,
                    color: ui.muted,
                    marginBottom: 8,
                  }}
                >
                  옮김 · {placeText(c.name)} → {dateLabel(c.toDate)} {partOfDay(c.toTime)}
                </Text>
              )),
          )}
          {!!addedPlace && day.items.some((e) => e.placeId === addedPlace) && (
            <Text
              accessibilityRole="alert"
              style={{
                fontSize: 16,
                lineHeight: 24,
                color: ui.accent,
                marginBottom: 12,
              }}
            >
              선택한 장소를 이 날짜의 일정에 추가했어요.
            </Text>
          )}
          {!!updatedEntry && day.items.some((e) => e.id === updatedEntry) && (
            <View
              accessibilityRole="alert"
              style={{
                padding: 14,
                backgroundColor: "#F1F1F1",
                borderRadius: 12,
                marginBottom: 12,
              }}
            >
              <Text style={{ color: ui.accent, fontSize: 16, lineHeight: 23 }}>
                {updatedWalk?.linkedEntryId === updatedEntry
                  ? `방문할 장소를 연결했어요. 앞 산책은 ${updatedWalk.location.label}에서 시작하도록 추천했어요.`
                  : "방문할 장소를 연결했어요. 이제 경로 찾기로 이동할 수 있어요."}
              </Text>
            </View>
          )}
          {day.items.length > 1 && !sortPick && (
            <View style={styles.orderRow}>
              {easyToMove.length > 1 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="가까운 순으로 정렬"
                  accessibilityHint="끼니와 예약은 그대로 두고 남은 장소만 가까운 순으로 바꿔요"
                  accessibilityState={{ busy: sortBusy, disabled: sortBusy }}
                  disabled={sortBusy}
                  onPress={() => runSort(new Set(easyToMove.map((e) => e.id)))}
                  hitSlop={{ top: 4, bottom: 4 }}
                  style={styles.nearPill}
                >
                  <View style={styles.nearIcon}>
                    <Ionicons name="sparkles" size={14} color={ui.ink} />
                  </View>
                  <Text style={styles.nearText}>{sortBusy ? "찾는 중…" : "가까운 순"}</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="이 날 순서 편집"
                onPress={() => manualEdit()}
                hitSlop={4}
                style={[styles.roundButton, { width: 38, height: 38 }]}
              >
                <Ionicons name="swap-vertical" size={18} color={ui.ink} />
              </Pressable>
            </View>
          )}
          {arrivalFlight && (
            <View style={[styles.entry, styles.event]}>
              <View style={[styles.markerCell, { justifyContent: "center" }]}>
                {arrivalEntry ? (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={`공항 도착 완료`}
                    accessibilityState={{
                      checked: arrivalEntry.visitedOn === day.date,
                    }}
                    onPress={() => toggleVisit(arrivalEntry)}
                    style={{
                      width: 44,
                      height: 44,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <StopMarker
                      visited={!!arrivalEntry.visitedOn}
                      kind="flight"
                    />
                  </Pressable>
                ) : (
                  <Ionicons name="airplane-outline" size={22} color={ui.ink} />
                )}
              </View>
              <View style={styles.content}>
                <Text style={styles.eventLabel}>
                  <Text style={styles.eventTime}>{arrivalFlight.time}</Text>
                  {`  공항 도착${arrivalFlight.number ? ` · ${arrivalFlight.number}` : ""}`}
                </Text>
                <Text style={styles.title}>{arrivalFlight.toAirport || arrivalFlight.query}</Text>
                <Text style={styles.eventLabel}>입국·수하물 수령 후 이동</Text>
                {airportNext?.location && (
                  <View style={styles.eventNext}>
                    <Text style={styles.legTitle}>
                      다음 · {placeText(airportNext.entry.name)}
                    </Text>
                    <RouteTime
                      here={here}
                      from={arrivalFlight.query}
                      to={airportNext.location.query}
                      departAt={`${day.date}T${arrivalFlight.time}`}
                      mode={
                        day.travelModes?.[
                          legKey(
                            arrivalEntry?.id || "origin",
                            airportNext.entry.id,
                          )
                        ] || planningModes(trip?.planning)[0]
                      }
                      unavailableTransit={japanTransit}
                      pendingTransit={!!airportNext.entry.needsTransitCheck}
                    />
                  </View>
                )}
              </View>
            </View>
          )}
          {renderDeparture()}
          {day.items.map((item, index) => {
            if (item.id === arrivalEntry?.id) return null;
            // While any stop is dragged every row is one title line; otherwise folded unless opened.
            // During a drag, parts are hidden with display:none, never unmounted: removing the view a
            // finger is on loses that touch's end, and the drag would never finish (screen stuck).
            const compact = !!live.active;
            const unfolded = openStops.has(item.id);
            const hide = compact ? styles.gone : undefined;
            const row = live.rowProps(item.id);
            return (
              <React.Fragment key={item.id}>
              {renderGap(item.id)}
              {/* `trips` covers the day, its order, meals and visits: any saved change makes a new one. */}
              <Keep
                deps={[
                  trips, tripId, day.date, compact, unfolded, row.dragging, row.shift, sortPick, inbox.state,
                  expandedReasons.has(item.id), railTop(item.id), railBottom(item.id),
                ]}
                render={() => {
            const flight = trip ? flightStep(item, trip) : undefined;
            const kind = flight ? "flight" : entryActivity(item, trip);
            const stopNumber = numbers?.get(item.id);
            const stop = journeyStop(trip!, day, index);
            const location = stop.location;
            const leaves = departAt(trip, day.date, day.items, index);
            const next = day.items[index + 1];
            const storedMode =
              next && day.travelModes?.[legKey(item.id, next.id)];
            const mode =
              storedMode && travelModes.includes(storedMode)
                ? storedMode
                : "walking";
            const nextStop = next
              ? journeyStop(trip!, day, index + 1)
              : undefined;
            const laterLocated =
              trip && next && !nextStop?.location
                ? day.items
                    .slice(index + 2)
                    .map((_, i) => journeyStop(trip, day, index + 2 + i))
                    .find((s) => !!s.location)
                : undefined;
            // In the air: no walking, transit or driving between the two airports of one flight.
            const flying = !!trip && !!next && sameFlight(item, next, trip);
            const flyingLater =
              !!trip && !!laterLocated && sameFlight(item, laterLocated.entry, trip);
            const sameStart =
              !!nextStop?.suggestion &&
              nextStop.suggestion.basis === "previous" &&
              nextStop.suggestion.linkedEntryId === item.id;
            const note = entryNote(item, trip);
            const route =
              nextStop &&
              !sameStart &&
              directionsUrl(stop.entry, nextStop.entry, mode, here);
            const mealHere = meals[item.id];
            const detailId = trip && placeIdOfEntry(trip, day.date, item);
            const done = !!item.visitedOn;
            const exact = !!trip && exactTime(trip, day.date, item);
            const booked = !!trip && !flight && pinnedTime(trip, day.date, item);
            // What the stop says about itself. Folded, its first line shows with 더보기; a stop with
            // nothing to say shows only its name and 종류, so the line itself means "there is more".
            const typed = typedLine(item);
            const stale = outdatedAutoLine(item, trip);
            const about = stale
              ? typed
              : item.note?.trim() || entryLocation(item)
                ? typed || currentRouteNote(
                    entryDescription(stop.suggestion ? stop.entry : item),
                    [
                      ...day.items.slice(0, index).flatMap((e) => [e.name, entryLocation(e)?.label || ""]),
                      ...(trip!.planning?.stays || []).map((s) => s.name),
                    ],
                  )
                : "";
            const described = (about || entryDescription(item)).trim();
            const shownAbout = stale || described === NOTHING_YET ? "" : described;
            const buys = placeShopping(shoppingList(inbox.state), [item.name, entryLocation(item)?.label], tripId, stopNames);
            const left = buys.filter((x) => !x.boughtAt).length;
            const preview = [left ? `살 것 ${left}` : "", (note || about || "").trim().replace(/\s+/g, " ")].filter(Boolean).join(" · ");
            const more = (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${flight ? flight.airport : placeText(item.name)} ${unfolded ? "접기" : "자세히 보기"}`}
                accessibilityState={{ expanded: unfolded }}
                onPress={() => !live.pressBlocked() && toggleStop(item.id)}
                hitSlop={{ top: 8, bottom: 10 }}
                style={[styles.more, !!flight && { flexGrow: 0 }, hide]}
              >
                {/* A row whose only line was the app's own keeps its arrow. */}
                {(unfolded || !!flight || (stale && !preview)) && (
                  <Ionicons name={unfolded ? "chevron-up" : "chevron-down"} size={16} color={ui.faint} />
                )}
              </Pressable>
            );
            const myPhoto = trip?.journal?.find((x) => x.entryId === item.id && x.photoUri)?.photoUri;
            return (
              <LiveRow
                {...row}
                label={placeText(item.name)}
                onDelete={() => deleteEntry(item)}
                onErase={() => eraseEntry(item)}
                onSwiping={live.setSwiping}
              >
                {!compact && <Rail top={railTop(item.id)} bottom={railBottom(item.id)} />}
                <View style={[styles.entry, !!flight && styles.event, compact && styles.entryCompact]}>
                  <View style={styles.markerCell}>
                    {!!trip && (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${placeText(item.name)} ${visitEligible(item, trip) ? "방문 완료" : "완료"}`}
                        accessibilityState={{
                          checked: item.visitedOn === day.date,
                        }}
                        onPress={() => {
                          if (live.pressBlocked()) return;
                          if (!sortPick) return toggleVisit(item);
                          if (!sortable(item)) return;
                          const next = new Set(sortPick);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          setSortPick(next);
                        }}
                        style={{
                          width: 44,
                          height: 44,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                        hitSlop={{ left: 8 }}
                      >
                        {sortPick ? (
                          <Ionicons
                            name={!sortable(item) ? "lock-closed-outline" : sortPick.has(item.id) ? "checkbox" : "square-outline"}
                            size={24}
                            color={sortable(item) ? ui.ink : ui.muted}
                          />
                        ) : (
                          <StopMarker
                            visited={done && visitEligible(item, trip)}
                            kind={kind}
                            number={stopNumber}
                          />
                        )}
                      </Pressable>
                    )}
                  </View>
                  {flight ? (
                    <View style={styles.content}>
                      <Text style={[styles.eventLabel, hide]}>
                        <Text style={[styles.eventTime, done && styles.doneText]}>{flight.time}</Text>
                        {`  ${flight.label}`}
                      </Text>
                      <Text style={[styles.title, done && styles.doneText, compact && { lineHeight: 44 }]}>{flight.airport}</Text>
                      {!!flight.hint && <Text style={[styles.eventLabel, hide]}>{flight.hint}</Text>}
                      {unfolded && <Text style={[styles.eventLabel, hide]}>{flight.sub}</Text>}
                    </View>
                  ) : (
                  <View style={[styles.content, (!unfolded || compact) && { justifyContent: "center" }]}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Pressable
                        style={{
                          flex: 1,
                          minWidth: 0,
                          minHeight: 44,
                          justifyContent: "center",
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} 장소 ${detailId ? "상세" : "지정"}`}
                        onPress={() =>
                          live.pressBlocked()
                            ? undefined
                            : detailId
                            ? router.push({
                                pathname: "/trip/[tripId]/place/[placeId]",
                                params: { tripId, placeId: detailId, date: day.date, entryId: item.id },
                              })
                            : editLocation(item)
                        }
                      >
                        <Text
                          style={[
                            styles.title,
                            done && styles.doneText,
                          ]}
                        >
                          {placeText(item.name)}
                        </Text>
                      </Pressable>
                    </View>
                    {/* Chips under the name: a clock only for bookings, the meal, the 종류. */}
                    <View style={[styles.meta, compact && styles.gone]}>
                      {exact && <Text style={styles.metaStrong}>{item.time}</Text>}
                      {booked && <Text style={styles.booked}>예약</Text>}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} 끼니 정하기${mealHere ? `, 지금 ${mealHere}` : ""}`}
                        disabled={!trip || !!sortPick}
                        onPress={() => !live.pressBlocked() && setMealFor(item)}
                        hitSlop={{ top: 6, bottom: 10, left: 6 }}
                        style={[styles.chip, !mealHere && !unfolded && styles.gone]}
                      >
                        <Text style={styles.chipText}>{mealHere || "끼니 정하기"}</Text>
                      </Pressable>
                      <ActivityButton
                        quiet
                        name={placeText(item.name)}
                        value={entryActivity(item, trip)}
                        customValue={item.customTag}
                        onChange={(tag, customTag) => {
                          const result = setTag(tripId, day.date, item.id, tag, customTag);
                          if (!result.ok) setError(result.message);
                        }}
                      />
                      {more}
                    </View>
                    {!!preview && !unfolded && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} 설명 더보기: ${preview}`}
                        onPress={() => !live.pressBlocked() && toggleStop(item.id)}
                        hitSlop={{ bottom: 8 }}
                        style={[styles.preview, hide]}
                      >
                        <Text numberOfLines={1} style={styles.previewText}>{preview}</Text>
                        <Ionicons name="chevron-down" size={16} color={ui.faint} />
                      </Pressable>
                    )}
                    {unfolded && (
                      <View style={hide}>
                        <StopShopping items={buys} name={placeText(item.name)} shop={item.name} tripId={tripId} />
                      </View>
                    )}
                    <View style={hide}>
                      <StopHours
                        target={hoursOf(item)}
                        date={day.date}
                        when={mealHere || whenLabel(trip, day.date, item)}
                        problemOnly={!unfolded}
                      />
                    </View>
                    {unfolded && (<View style={hide}>
                    {!!item.visitedOn && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} 방문 기록`}
                        onPress={() =>
                          router.navigate({
                            pathname: "/trip/[tripId]/journal",
                            params: {
                              tripId,
                              date: day.date,
                              entryId: item.id,
                              writeRecord: `${Date.now()}-${item.id}`,
                            },
                          })
                        }
                        style={{
                          minHeight: 44,
                          flexDirection: "row",
                          gap: 6,
                          alignItems: "center",
                          alignSelf: "flex-start",
                        }}
                      >
                        <Ionicons
                          name="book-outline"
                          size={16}
                          color={ui.blue}
                        />
                        <Text
                          style={{
                            fontSize: 16,
                            fontWeight: "600",
                            color: ui.blue,
                          }}
                        >
                          {trip?.journal?.some((r) => r.entryId === item.id)
                            ? "기록 보기"
                            : "기록 남기기"}
                        </Text>
                      </Pressable>
                    )}
                    {item.needsTransitCheck && (
                      <Text
                        style={{
                          fontSize: 16,
                          lineHeight: 22,
                          color: ui.blue,
                          marginBottom: 4,
                        }}
                      >
                        대중교통 시간 확인 필요 · 임시 배치
                      </Text>
                    )}
                    {!!note && (
                      <MemoLine
                        label={`${placeText(item.name)} 내 메모: ${note}. 눌러서 고치기`}
                        text={note}
                        onPress={() => !live.pressBlocked() && openMemo(item)}
                      />
                    )}
                    {typed ? (
                      <MemoLine
                        label={`${placeText(item.name)} 이 일정 메모: ${typed}. 눌러서 고치기`}
                        text={typed}
                        onPress={() => !live.pressBlocked() && openMemo(item, true)}
                      />
                    ) : (
                      !!shownAbout && (
                        <Text style={styles.description} numberOfLines={item.origin === "ai" ? 2 : 5}>
                          {shownAbout}
                        </Text>
                      )
                    )}
                    {!note && !typed && (
                      <MemoLine label={`${placeText(item.name)} 메모 쓰기`} onPress={() => !live.pressBlocked() && openMemo(item)} />
                    )}
                    {location &&
                      (stop.suggestion ||
                        placeText(location.label) !== placeText(item.name)) && (
                        <Text style={styles.location} numberOfLines={1}>
                          {stop.suggestion ? "추천 시작점 · " : ""}
                          {location.label}
                        </Text>
                      )}
                    {stop.suggestion && (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${placeText(item.name)} 시작점 추천 이유`}
                          accessibilityState={{
                            expanded: expandedReasons.has(item.id),
                          }}
                          onPress={() =>
                            setExpandedReasons((old) => {
                              const next = new Set(old);
                              next.has(item.id)
                                ? next.delete(item.id)
                                : next.add(item.id);
                              return next;
                            })
                          }
                          style={{ minHeight: 44, justifyContent: "center" }}
                        >
                          <Text style={{ fontSize: 16, color: ui.blue }}>
                            시작점 추천 이유{" "}
                            {expandedReasons.has(item.id) ? "−" : "＋"}
                          </Text>
                        </Pressable>
                        {expandedReasons.has(item.id) && (
                          <Text
                            style={{
                              fontSize: 16,
                              lineHeight: 22,
                              color: ui.muted,
                              marginBottom: 8,
                            }}
                          >
                            {stop.suggestion.reason}
                          </Text>
                        )}
                      </>
                    )}
                    {!location && !item.note && (
                      <Text style={styles.description}>
                        {item.origin === "ai"
                          ? "식사·휴식 시간을 비워 둔 자리예요. 원하면 장소를 연결할 수 있어요."
                          : "방문할 곳 미정 · 활동 이름만 정해 둔 상태예요. 실제 장소를 고르면 길을 찾을 수 있어요."}
                      </Text>
                    )}
                    <View style={styles.actions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} ${location ? "현재 위치에서 경로 찾기" : "방문할 곳 선택"}`}
                        onPress={() =>
                          location
                            ? open(
                                navigationUrl(
                                  location,
                                  routeMode(trip?.planning),
                                  here,
                                ),
                              )
                            : editLocation(item)
                        }
                        hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                        style={styles.smallButton}
                      >
                        <Text style={styles.link}>
                          {location
                            ? "경로 찾기 ↗"
                            : /서점/.test(item.name)
                              ? "서점 고르기 ＋"
                              : "방문할 곳 고르기 ＋"}
                        </Text>
                      </Pressable>
                      {location && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${placeText(item.name)} 연결 장소 변경`}
                          onPress={() => editLocation(item)}
                          hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                          style={styles.textButton}
                        >
                          <Text style={styles.mutedLink}>
                            {isMaraisWalk(item, trip!)
                              ? "시작점 바꾸기"
                              : "장소 변경"}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                    </View>)}
                  </View>
                  )}
                  {!flight && !!trip && !sortPick && (
                    <View style={[styles.rowActions, unfolded && { alignSelf: "flex-start" }, hide]}>
                      {myPhoto ? (
                        <JournalPhoto uri={myPhoto} label={`${placeText(item.name)} 내 사진`} style={styles.rowPhoto} />
                      ) : detailId && visitEligible(item, trip) ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${placeText(item.name)} ${item.must ? "꼭 갈 곳 해제" : "꼭 갈 곳으로 표시"}`}
                          accessibilityState={{ selected: !!item.must }}
                          onPress={() => !live.pressBlocked() && toggleMust(item)}
                          style={styles.rowAction}
                        >
                          <Ionicons name={item.must ? "bookmark" : "bookmark-outline"} size={20} color={ui.ink} />
                        </Pressable>
                      ) : (
                        // The marker on the left does the same; screen readers already have that one.
                        <Pressable
                          accessible={false}
                          onPress={() => !live.pressBlocked() && toggleVisit(item)}
                          style={styles.rowAction}
                        >
                          <Ionicons
                            name={done ? "checkmark-circle" : "checkmark-circle-outline"}
                            size={24}
                            color={done ? ui.muted : "#B5B5B5"}
                          />
                        </Pressable>
                      )}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(item.name)} 메뉴`}
                        onPress={() => {
                          if (live.pressBlocked()) return;
                          editHaptic();
                          setChangeRow(true);
                          setChangeFor(item);
                        }}
                        style={styles.rowAction}
                      >
                        <Ionicons name="ellipsis-horizontal" size={20} color={ui.ink} />
                      </Pressable>
                    </View>
                  )}
                  {!!flight && more}
                </View>
                {location && laterLocated?.location && !flyingLater && !unfolded && (
                  <MovePill
                    label={`${placeText(item.name)} 다음 이동 자세히 보기`}
                    onPress={() => !live.pressBlocked() && toggleStop(item.id)}
                    style={hide}
                  >
                    <RouteTime
                      here={here}
                      compact
                      line
                      unavailableTransit={japanTransit}
                      from={location.query}
                      to={laterLocated.location.query}
                      departAt={leaves}
                      mode={
                        day.travelModes?.[legKey(item.id, laterLocated.entry.id)] ||
                        (item.needsTransitCheck ? "transit" : planningModes(trip?.planning)[0])
                      }
                      pendingTransit={!!item.needsTransitCheck}
                    />
                  </MovePill>
                )}
                {location && laterLocated?.location && !flyingLater && unfolded && (
                  <View style={[styles.leg, hide]}>
                    <Text style={styles.legTitle}>
                      다음 주소가 정해진 장소 ·{" "}
                      {placeText(laterLocated.entry.name)}
                    </Text>
                    <RouteTime
                      here={here}
                      unavailableTransit={japanTransit}
                      key={location.query + laterLocated.location.query}
                      from={location.query}
                      to={laterLocated.location.query}
                      departAt={leaves}
                      mode={
                        day.travelModes?.[
                          legKey(item.id, laterLocated.entry.id)
                        ] ||
                        (item.needsTransitCheck
                          ? "transit"
                          : planningModes(trip?.planning)[0])
                      }
                      pendingTransit={!!item.needsTransitCheck}
                    />
                    <Text
                      style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}
                    >
                      식사·휴식 장소를 정하면 이 구간도 다시 확인해요.
                    </Text>
                  </View>
                )}
                {next && !flying && !unfolded && (sameStart || (route && !sameSpot(location!, nextStop!.location!))) && (
                  <MovePill
                    label={`${placeText(item.name)}에서 다음 장소까지 자세히 보기`}
                    onPress={() => !live.pressBlocked() && toggleStop(item.id)}
                    style={hide}
                  >
                    {sameStart ? (
                      <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>바로 이어서 산책</Text>
                    ) : (
                      <RouteTime
                        here={here}
                        compact
                        line
                        unavailableTransit={japanTransit}
                        from={location!.query}
                        to={nextStop!.location!.query}
                        departAt={leaves}
                        mode={mode}
                        pendingTransit={!!item.needsTransitCheck && mode === "transit"}
                      />
                    )}
                  </MovePill>
                )}
                {next && !flying && unfolded && (
                  <View style={[styles.leg, hide]}>
                    <Text style={styles.legTitle}>다음 장소까지</Text>
                    {sameStart ? (
                      <Text style={styles.duration}>
                        관람을 마친 곳에서 바로 산책을 이어가요. 별도 이동 없이
                        시작할 수 있어요.
                      </Text>
                    ) : (
                      <>
                        <View
                          accessibilityLabel={`${placeText(item.name)}에서 ${next.name}까지 이동수단`}
                          style={styles.modes}
                        >
                          {travelModes.map((option) => (
                            <Pressable
                              key={option}
                              accessibilityRole="button"
                              accessibilityLabel={`${placeText(item.name)}에서 ${next.name}까지 ${modeLabels[option]}`}
                              accessibilityState={{ selected: option === mode }}
                              hitSlop={{ top: 5, bottom: 5 }}
                              onPress={() => {
                                const result = setMode(
                                  tripId,
                                  day.date,
                                  item.id,
                                  next.id,
                                  option,
                                );
                                if (!result.ok) setError(result.message);
                              }}
                              style={[
                                styles.mode,
                                {
                                  backgroundColor:
                                    option === mode ? ui.surface : "transparent",
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: option === mode ? ui.ink : ui.muted,
                                  fontSize: 16,
                                  fontWeight: option === mode ? "600" : "400",
                                }}
                              >
                                {modeLabels[option]}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        {route ? (
                          <View>
                            <RouteTime
                              here={here}
                              unavailableTransit={japanTransit}
                              key={JSON.stringify([
                                location?.query,
                                nextStop?.location?.query,
                                mode,
                              ])}
                              from={location!.query}
                              to={nextStop!.location!.query}
                              departAt={leaves}
                              mode={mode}
                              pendingTransit={
                                !!item.needsTransitCheck && mode === "transit"
                              }
                            />
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`${placeText(item.name)}에서 ${next.name}까지 ${modeLabels[mode]} 경로 찾기`}
                              onPress={() => open(route)}
                              hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                              style={styles.routeButton}
                            >
                              <Text style={styles.link}>
                                이 구간 경로 찾기 ↗
                              </Text>
                            </Pressable>
                          </View>
                        ) : (
                          <View>
                            {!location && (
                              <>
                                <Text style={styles.duration}>
                                  {missingPlacePrompt(item, trip!)}
                                </Text>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`${placeText(item.name)} 방문할 곳 선택`}
                                  onPress={() => editLocation(item)}
                                  hitSlop={{
                                    top: 4,
                                    bottom: 4,
                                    left: 2,
                                    right: 2,
                                  }}
                                  style={styles.routeButton}
                                >
                                  <Text style={styles.link}>
                                    {placeText(item.name)} · 장소 선택 →
                                  </Text>
                                </Pressable>
                              </>
                            )}
                            {!nextStop?.location && (
                              <>
                                <Text style={styles.duration}>
                                  {missingPlacePrompt(next, trip!)}
                                </Text>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`${next.name} 방문할 곳 선택`}
                                  onPress={() => editLocation(next)}
                                  hitSlop={{
                                    top: 4,
                                    bottom: 4,
                                    left: 2,
                                    right: 2,
                                  }}
                                  style={styles.routeButton}
                                >
                                  <Text style={styles.link}>
                                    {next.name} · 장소 선택 →
                                  </Text>
                                </Pressable>
                              </>
                            )}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                )}
              </LiveRow>
            );
                }}
              />
              </React.Fragment>
            );
          })}
          {renderGap("")}
          {!!live.reserve && <View style={{ height: live.reserve }} />}
          <HoursSource targets={dayHours} />
          {returnRow}
          {!!visits?.done.length && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${footprintTitle} 보기, 다녀온 곳 ${visits.done.length}곳`}
              onPress={openFootprints}
              style={styles.footRow}
            >
              <View style={styles.footIcon}>
                <Ionicons name="footsteps" size={18} color={ui.blue} />
              </View>
              <Text style={styles.footText}>{footprintTitle}</Text>
              <Text style={styles.footCount}>{visits.done.length}곳</Text>
              <Ionicons name="chevron-forward" size={18} color={ui.muted} />
            </Pressable>
          )}
          {!day.items.length && !missedCount && (
            <P>
              아직 정해둔 일정이 없어요. 아래 + 로 장소를 넣거나 AI로 계획해
              보세요.
            </P>
          )}
        </>
      ) : (
        <>
          <P>여행 날짜를 정하면 하루씩 일정을 만들 수 있어요.</P>
          <Action
            title="여행 날짜 정하기"
            onPress={() =>
              router.push({
                pathname: "/trip/[tripId]/edit",
                params: { tripId },
              })
            }
          />
        </>
      )}
      {!!trip && !!day && (
        <Sheet
          visible={addOpen}
          title={`장소 바로 추가 · ${dateLabel(day.date)}`}
          onClose={() => setAddOpen(false)}
        >
          <QuickAdd
            key={`${day.date}-${addOpen}`}
            trip={trip}
            day={day}
            onSave={(days, confirm) => {
              const r = applyChatDays(trip.id, days, editSnapshot(trip));
              if (!r.ok) return r.message;
              // After the stop is in: if this turns out to be a place already saved, the stop follows the merge.
              if (confirm) confirmPlace(trip.id, confirm.placeId, confirm.match);
              setAddOpen(false);
              setError("");
              setEditNotice("일정에 바로 추가했어요.");
              router.setParams({ manualEdited: "1" });
              return "";
            }}
            onMissed={
              day.date <= localToday()
                ? (placed, id) => {
                    const entry = placed.items.find((e) => e.id === id);
                    const r = changeSkipped(trip.id, (t) => addMissed(t, day.date, placed, id));
                    if (!r.ok) return r.message;
                    setAddOpen(false);
                    setError("");
                    editHaptic();
                    showToast(`${placeText(entry?.name || "")}, 못 간 곳으로 남겼어요.`, () => changeSkipped(trip.id, (t) => undoAddMissed(t, day.date, id)));
                    return "";
                  }
                : undefined
            }
          />
        </Sheet>
      )}
      {!!trip && (
        <Sheet visible={pasteOpen} title="복사한 일정 붙여넣기" onClose={() => setPasteOpen(false)}>
          <PlanPaste
            key={String(pasteOpen)}
            trip={trip}
            shopping={shoppingList(inbox.state)}
            onApply={(days, removed, message, firstDate, buy) => {
              // Shopping only: the days are not touched at all.
              const problem = days ? saveDays(days, message, removed) : "";
              if (problem) return problem;
              if (buy.length) {
                const r = inbox.addPlaceShopping(buy, tripId);
                if (!r.ok) return r.message;
                if (!days) showToast(r.message);
              }
              setPasteOpen(false);
              if (firstDate) setSelection(firstDate);
              return "";
            }}
          />
        </Sheet>
      )}
      {!!trip && (
        <Sheet
          visible={chatOpen}
          title="대화로 일정 고치기"
          onClose={() => setChatOpen(false)}
          fill
        >
          <ChatBox
            title=""
            framed={false}
            pinned
            storageKey={`itinerary:${trip.id}`}
            hint="어떤 부분을 바꿔 볼까요? 바꾸고 싶은 부분만 편하게 말해 주세요. 날짜를 안 말하면 지금 보고 있는 날로 알아들어요. 다녀온 곳·꼭 갈 곳·항공·숙소·예약은 그대로 지켜요."
            examples={[
              "오늘 점심은 근처 브런치 맛집으로 바꿔줘",
              "오후 일정 하나 빼고 좀 쉬고 싶어",
              "내일 저녁에 재즈바 하나 넣어줘",
            ]}
            ask={async (message, history, signal, files) => {
              const latest = trip;
              const snapshot = editSnapshot(latest);
              // Opening hours of the saved places ahead, so "a coffee place" is one that is open that day.
              const withOpen = await withChatHours(latest, day?.date, signal, message);
              const r = await askItineraryChat(withOpen, message, history, day?.date, signal, fetch, files);
              const saved = r.changes.length
                ? applyChatDays(trip.id, r.days, snapshot, removedStops(latest.days, r.days)).ok
                : true;
              return { reply: r.reply, changes: r.changes, saved, offer: r.offer };
            }}
            onUndo={() => undoManualEdit(trip.id).ok}
          />
        </Sheet>
      )}
      {!!trip && !!day && (
        <Sheet visible={cantGoFor !== null} title="다른 곳으로 바꾸기" onClose={() => setCantGoFor(null)} fill>
          {cantGoFor !== null && (
            <CantGo
              key={cantGoFor}
              trip={trip}
              date={day.date}
              entryId={cantGoFor}
              onApply={(option, message) => {
                const problem = saveDays(option.days, message, option.returned, option.moved);
                if (!problem) setCantGoFor(null);
                return problem;
              }}
              onChat={() => {
                setCantGoFor(null);
                // iOS shows one sheet at a time: let this one finish closing first.
                setTimeout(() => setChatOpen(true), 400);
              }}
              onSpread={(id) => {
                setCantGoFor(null);
                router.push({ pathname: "/trip/[tripId]/replan", params: { tripId, date: day.date, entryId: id } });
              }}
            />
          )}
        </Sheet>
      )}
      <Sheet visible={!!memoFor} title={memoFor ? `${placeText(memoFor.entry.name)} · 메모` : ""} onClose={() => setMemoFor(null)}>
        {!!memoFor && (
          <MemoEditor
            key={memoFor.entry.id}
            memo={memoFor.memo}
            draft={memoDrafts.current.get(memoKey(memoFor))}
            onDraft={(v) => memoDrafts.current.set(memoKey(memoFor), v)}
            onSave={saveMemo}
          />
        )}
      </Sheet>
      {!!trip && !!day && (
        <Sheet visible={!!mealFor} title={mealFor ? `${placeText(mealFor.name)} · 끼니` : ""} onClose={() => setMealFor(null)}>
          {[...MEALS, null].map((m) => {
            const on = (mealFor ? meals[mealFor.id] || null : null) === m;
            return (
              <Pressable
                key={m || "none"}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => {
                  const it = mealFor;
                  setMealFor(null);
                  if (it && !on) setMeal(it, m);
                }}
                style={[styles.menuRow, on && { backgroundColor: ui.lemon }]}
              >
                <Text style={[styles.menuText, on && { fontWeight: "600" }]}>{m || "끼니 아님"}</Text>
                {on && <Ionicons name="checkmark" size={20} color={ui.ink} />}
              </Pressable>
            );
          })}
        </Sheet>
      )}
      {!!trip && !!day && (
        <Sheet visible={!!slotFor} title={slotFor ? `${slotFor}에 넣을 장소` : ""} onClose={() => setSlotFor(null)}>
          {visibleItems
            .filter((e) => {
              const k = mealKind(e);
              return k !== "flight" && k !== "stay" && k !== "transport";
            })
            .map((e) => (
              <Pressable
                key={e.id}
                accessibilityRole="button"
                onPress={() => {
                  const m = slotFor;
                  setSlotFor(null);
                  if (m) fillSlot(m, e.id);
                }}
                style={styles.menuRow}
              >
                <Text style={styles.menuText} numberOfLines={1}>{placeText(e.name)}</Text>
                {!!meals[e.id] && <Text style={styles.slotHint}>지금 {meals[e.id]}</Text>}
              </Pressable>
            ))}
        </Sheet>
      )}
      {!!trip && !!day && (
        <Sheet
          visible={moveFor !== null}
          title={moveFor ? "날짜 변경" : "어떤 곳의 날짜를 바꿀까요?"}
          onClose={() => setMoveFor(null)}
        >
          {moveFor === "" && (
            <>
              {day.items.filter((e) => !e.visitedOn).map((e) => (
                <Pressable key={e.id} accessibilityRole="button" onPress={() => setMoveFor(e.id)} style={styles.menuRow}>
                  <Text style={styles.menuText} numberOfLines={1}>{placeText(e.name)}</Text>
                  <Text style={styles.slotHint}>{shownWhen(trip, day.date, e)}</Text>
                </Pressable>
              ))}
              <Action
                title="여러 곳 한꺼번에 고치기"
                tone="link"
                onPress={() => {
                  setMoveFor(null);
                  manualEdit();
                }}
              />
            </>
          )}
          {!!moveFor && (
            <MoveDay
              key={moveFor}
              trip={trip}
              date={day.date}
              entryId={moveFor}
              target={hoursOf(day.items.find((e) => e.id === moveFor))}
              onMove={(days, message, to) => {
                const problem = saveDays(days, message, false);
                if (problem) return problem;
                setMoveFor(null);
                setSelection(to);
                return "";
              }}
            />
          )}
        </Sheet>
      )}
      {!!trip && (
        <Sheet visible={!!changeFor} title="이 장소의 일정 관리" onClose={() => setChangeFor(null)}>
          {(
            [
              // This menu has to be gone before the next sheet can open (iOS shows one at a time).
              ...(changeRow && changeFor && day && canSkip(trip, day.date, changeFor)
                ? [["close-circle-outline", "못 간 곳으로 남기기", (e: Entry) => setTimeout(() => skip(e), 400)]]
                : []),
              ...(changeRow && changeFor
                ? [
                    [openStops.has(changeFor.id) ? "chevron-up" : "chevron-down", openStops.has(changeFor.id) ? "접기" : "자세히 펼치기", (e: Entry) => toggleStop(e.id)],
                    ["create-outline", stopMemo(trip, changeFor).text ? "메모 고치기" : "메모 쓰기", (e: Entry) => setTimeout(() => openMemo(e), 400)],
                    ["restaurant-outline", "아침·점심·저녁 정하기", (e: Entry) => setTimeout(() => setMealFor(e), 400)],
                    ["location-outline", entryLocation(changeFor) ? "연결된 장소 바꾸기" : "장소 정하기", (e: Entry) => editLocation(e)],
                  ]
                : []),
              ...(changeRow && changeFor && day && !canFallThrough(trip, day.date, changeFor)
                ? []
                : [
              ["swap-horizontal-outline", "근처 다른 곳으로 바꾸기", (e: Entry) => setTimeout(() => setCantGoFor(e.id), 400)],
              ["calendar-outline", "다른 날짜로 옮기기", (e: Entry) => setTimeout(() => setMoveFor(e.id), 400)],
              ...(day && trip.days.some((d) => d.date > day.date)
                ? [["sparkles-outline", "AI로 일정 다시 짜기", (e: Entry) =>
                    router.push({ pathname: "/trip/[tripId]/replan", params: { tripId, date: day.date, entryId: e.id } })]]
                : []),
              ["bookmark-outline", "일정에서 빼고 가고 싶은 곳에 남기기", (e: Entry) => setTimeout(() => deleteEntry(e), 400)],
              ["remove-circle-outline", "이번 여행에서 제외", (e: Entry) => setTimeout(() => exclude(e), 400)],
                  ]),
            ] as [React.ComponentProps<typeof Ionicons>["name"], string, (e: Entry) => void][]
          ).map(([icon, label, go]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              onPress={() => {
                const entry = changeFor;
                setChangeFor(null);
                if (entry) go(entry);
              }}
              style={styles.menuRow}
            >
              <Ionicons name={icon} size={20} color={ui.ink} />
              <Text style={styles.menuText}>{label}</Text>
            </Pressable>
          ))}
        </Sheet>
      )}
      {!!trip && (
        <MissedMenu
          stop={missedFor}
          onClose={() => setMissedFor(null)}
          onBack={(x) => changeMissed((t) => unskipStop(t, x.date, x.entry.id), `${placeText(x.entry.name)}, 일정에 다시 넣었어요.`)}
          onVisited={(x) => {
            if (changeMissed((t) => unskipStop(t, x.date, x.entry.id, true), `${placeText(x.entry.name)}, 다녀온 곳으로 바꿨어요.`))
              void rememberVisit(tripId, x.date, x.entry.id, true);
          }}
          onWish={missedToWish}
          onRemove={eraseMissed}
        />
      )}
      {!!trip && (
        <Sheet visible={menuOpen} title={day ? dateLabel(day.date) : "일정"} onClose={() => setMenuOpen(false)}>
          {(
            [
              [
                "이 날",
                [
                  (day?.items.filter(sortable).length || 0) >= 2 && ["git-commit-outline", "장소를 골라 가까운 순으로 정렬", startSort],
                  !!day?.items.length && ["calendar-outline", "장소 날짜 변경", () => setTimeout(() => setMoveFor(""), 400)],
                  !!trip && day?.items.some((e) => canFallThrough(trip, day.date, e)) && ["swap-horizontal-outline", "근처 다른 곳으로 바꾸기", () => setTimeout(() => setCantGoFor(""), 400)],
                  day && !!visits?.remaining.length && ["git-branch-outline", "못 간 곳, 남은 날짜에 나눠 넣기", () =>
                    router.push({ pathname: "/trip/[tripId]/replan", params: { tripId, date: day.date } })],
                  ["search-outline", day ? "이 날짜에 갈 장소 찾기" : "예시 장소 둘러보기", () =>
                    router.push({ pathname: "/trip/[tripId]/recommend", params: { tripId, ...(day ? { date: day.date } : {}) } })],
                ],
              ],
              [
                "여행 전체",
                [
                  // The menu has to be gone before the next sheet can open (iOS shows one at a time).
                  ["share-outline", "동행자에게 링크로 보내기", () => setTimeout(() => setShareOpen(true), 400)],
                  ["sparkles-outline", "AI로 일정 짜기 · 여행 조건", () => router.push({ pathname: "/trip/[tripId]/plan", params: { tripId } })],
                  !!trip.days.length && ["clipboard-outline", "복사한 일정 붙여넣기", () => setPasteOpen(true)],
                  !!pendingPosts.length && ["images-outline", `안 본 게시물 ${pendingPosts.length}개 보기`, () =>
                    router.navigate({
                      pathname: "/trip/[tripId]/candidates",
                      params: { tripId, section: "inspiration", postFilter: "pending", returnTo: "itinerary", date: day?.date },
                    })],
                ],
              ],
            ] as [string, unknown[]][]
          ).map(([group, items]) => {
            const rows = items.filter(Boolean) as [React.ComponentProps<typeof Ionicons>["name"], string, () => void][];
            if (!rows.length) return null;
            return (
              <View key={group} style={{ marginBottom: 8 }}>
                <Text style={styles.menuGroup}>{group}</Text>
                {rows.map(([icon, label, go]) => (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    onPress={() => {
                      setMenuOpen(false);
                      go();
                    }}
                    style={styles.menuRow}
                  >
                    <Ionicons name={icon} size={20} color={ui.ink} />
                    <Text style={styles.menuText}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            );
          })}
        </Sheet>
      )}
      {!!trip && jumpCities && (
        <Sheet visible={cityOpen} title="어느 도시 일정을 볼까요?" onClose={() => setCityOpen(false)}>
          {trip.segments!.map((seg, i) => {
            const on = !!day && seg.start <= day.date && day.date <= seg.end;
            return (
              <Pressable
                key={`${seg.city}-${i}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setCityOpen(false);
                  const first = trip.days.find((d) => d.date >= seg.start && d.date <= seg.end);
                  if (first && !on) setSelection(first.date);
                }}
                style={[styles.menuRow, on && { backgroundColor: ui.lemon }]}
              >
                <Text style={[styles.menuText, on && { fontWeight: "600" }]}>{cityName(seg.city)}</Text>
                <Text style={styles.slotHint}>{dateLabel(seg.start)} ~ {dateLabel(seg.end)}</Text>
              </Pressable>
            );
          })}
        </Sheet>
      )}
      {!!trip && <TripShareSheet trip={trip} visible={shareOpen} onClose={() => setShareOpen(false)} />}
      <View style={{ height: sortPick ? 128 : 84 }} />
    </Page>
    {!!trip?.days.length && !!sortPick && (
      <View style={[styles.bottomBar, { flexDirection: "column", alignItems: "stretch", gap: 0, paddingTop: 0 }]}>
        <View style={styles.sortHead}>
          <Text style={{ fontSize: 16, color: ui.muted }}>{sortPick.size}곳 선택</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: sortBusy }}
            disabled={sortBusy}
            onPress={() => setSortPick(sortPick.size ? new Set() : allToSort())}
            hitSlop={{ left: 16, right: 16 }}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>{sortPick.size ? "전체 해제" : "전체 선택"}</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable accessibilityRole="button" onPress={() => setSortPick(null)} style={styles.sortCancel}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>취소</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: sortPick.size < 2 || sortBusy }}
            disabled={sortPick.size < 2 || sortBusy}
            onPress={() => runSort(sortPick)}
            style={[styles.chatBar, { backgroundColor: ui.ink, borderColor: ui.ink, justifyContent: "center", opacity: sortPick.size < 2 ? 0.4 : 1 }]}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: "#fff" }}>
              {sortBusy ? "정렬하는 중…" : sortPick.size < 2 ? "2곳 이상 골라 주세요" : `고른 ${sortPick.size}곳 가까운 순으로`}
            </Text>
          </Pressable>
        </View>
      </View>
    )}
    {!!trip?.days.length && !sortPick && (
      <View style={styles.bottomBar}>
        {!!day && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="이 날 일정에 장소 바로 추가"
            onPress={() => {
              editHaptic();
              setAddOpen(true);
            }}
            style={styles.addButton}
          >
            <Ionicons name="add" size={26} color="white" />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="말로 일정 고치기"
          onPress={() => setChatOpen(true)}
          style={styles.chatBar}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={17} color={ui.faint} />
          <Text style={styles.chatBarText} numberOfLines={1}>말로 고치기</Text>
        </Pressable>
      </View>
    )}
    {!!photoAsk && !toast && (
      <View accessibilityLiveRegion="polite" style={styles.photoAsk}>
        <Ionicons name="camera-outline" size={18} color="white" />
        <Text style={{ flex: 1, color: "white", fontSize: 16 }} numberOfLines={1}>
          {photoAsk.name} 완료!
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${photoAsk.name} 사진 한 장 남기기`}
          onPress={() => {
            const ask = photoAsk;
            setPhotoAsk(null);
            router.navigate({
              pathname: "/trip/[tripId]/journal",
              params: { tripId, date: ask.date, entryId: ask.id, writeRecord: `${Date.now()}-${ask.id}` },
            });
          }}
          style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center" }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>사진 한 장 남기기</Text>
        </Pressable>
      </View>
    )}
    {!!toast && (
      <View
        accessibilityLiveRegion="polite"
        style={{
          position: "absolute",
          left: 16,
          right: 16,
          bottom: 78,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingLeft: 16,
          paddingRight: 6,
          minHeight: 52,
          borderRadius: 16,
          backgroundColor: ui.ink,
        }}
      >
        <Text style={{ flex: 1, color: "white", fontSize: 16 }} numberOfLines={2}>
          {toast}
        </Text>
        {toast !== "되돌렸어요." && toast !== "이미 가까운 순이에요." && toastUndo.current !== "none" && <Pressable
          accessibilityRole="button"
          onPress={() => {
            const r = typeof toastUndo.current === "function" ? toastUndo.current() : undoManualEdit(tripId);
            setToast(r.ok ? "되돌렸어요." : r.message);
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(() => setToast(""), r.ok ? 2000 : 5000);
          }}
          style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center" }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>되돌리기</Text>
        </Pressable>}
      </View>
    )}
    </View>
  );
}
/** Stops that were on the itinerary before and are gone after a change. */
function removedStops(before: Day[], after: Day[]): Entry[] {
  const kept = new Set(after.flatMap((d) => d.items.map((e) => e.id)));
  return before.flatMap((d) => d.items).filter((e) => !kept.has(e.id));
}
const styles = StyleSheet.create({
  nextRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  // Pulled into the corner: a 44pt touch area whose dots line up with the card's edge.
  nextMore: { width: 44, height: 44, marginTop: -8, marginRight: -10, alignItems: "center", justifyContent: "center" },
  next: {
    ...cardLayer,
    marginBottom: 16,
  },
  nextBody: { padding: 14 },
  nextLabel: { fontSize: 16, lineHeight: 22, color: ui.muted },
  nextName: { fontSize: 22, lineHeight: 29, fontWeight: "700", letterSpacing: -0.4, color: ui.ink, marginVertical: 2 },
  nextButton: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  nextButtonText: { fontSize: 16, fontWeight: "600", color: ui.blue },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 52,
    borderBottomWidth: 1,
    borderBottomColor: ui.line,
  },
  menuText: { fontSize: 16, color: ui.ink, flex: 1 },
  dayCount: { fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2, fontVariant: ["tabular-nums"] },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ui.hair,
    backgroundColor: ui.surface,
  },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, backgroundColor: ui.bg },
  headerSide: { width: 92, minHeight: 52, flexDirection: "row", alignItems: "center" },
  headerButton: { width: 46, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  headerText: { flexShrink: 1, fontSize: 19, fontWeight: "600", letterSpacing: -0.3, color: ui.ink },
  date: { width: 50, height: 62, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  dateNumber: { fontSize: 19, lineHeight: 26, color: ui.ink, fontVariant: ["tabular-nums"] },
  dateDay: { fontSize: 16, lineHeight: 21, color: ui.muted },
  rowPhoto: { width: 40, height: 40, borderRadius: radius.media, backgroundColor: ui.subtle },
  menuGroup: { fontSize: 16, fontWeight: "400", color: ui.muted, marginTop: 12, marginBottom: 2 },
  // An empty meal: a soft butter row in line with the stops, not a form field.
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 8,
    marginHorizontal: -8,
    paddingLeft: 8,
    paddingRight: 10,
    minHeight: 70,
    borderRadius: 20,
    backgroundColor: ui.lemon,
  },
  slotBody: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  slotTitle: { color: ui.ink, fontSize: 17, lineHeight: 23, fontWeight: "600" },
  slotHint: { color: ui.muted, fontSize: 16, lineHeight: 22 },
  slotSkip: { minHeight: 44, justifyContent: "center" },
  slotAdd: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: ui.hair, backgroundColor: ui.surface, alignItems: "center", justifyContent: "center" },
  slotSkipped: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingLeft: 60,
    minHeight: 48,
  },
  slotSkippedText: { color: ui.muted, fontSize: 16 },
  footRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    marginTop: 16,
    paddingHorizontal: 16,
    ...cardLayer,
  },
  footIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: ui.subtle, alignItems: "center", justifyContent: "center" },
  footText: { flex: 1, fontSize: 16, fontWeight: "600", color: ui.ink },
  footCount: { fontSize: 16, color: ui.muted },
  // Docked on the tab bar with a solid back, so rows scrolling past never show behind the buttons.
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
    backgroundColor: ui.bg,
    borderTopWidth: 1,
    borderColor: ui.hair,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  // Right above the list it changes: one tap to sort, one to reorder by hand.
  orderRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  sortHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sortCancel: { minHeight: 44, borderRadius: radius.control, paddingHorizontal: 18, justifyContent: "center", backgroundColor: ui.subtle },
  nearPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 38,
    paddingLeft: 6,
    paddingRight: 15,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  nearIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: ui.footprint, alignItems: "center", justifyContent: "center" },
  nearText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  addButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" },
  chatBar: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: ui.subtle,
  },
  chatBarText: { fontSize: 16, color: ui.muted, flex: 1 },
  photoAsk: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 78,
    minHeight: 52,
    borderRadius: radius.control,
    paddingLeft: 14,
    paddingRight: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: ui.ink,
  },
  entry: { flexDirection: "row", gap: 12, paddingVertical: 8 },
  markerCell: { width: 48, alignItems: "center" },
  // On the timeline every marker is butter yellow (12-26 mockup): the numbers are the day's thread.
  marker: { width: 34, height: 34, borderRadius: 17, backgroundColor: ui.footprint, alignItems: "center", justifyContent: "center" },
  rowActions: { flexDirection: "row", alignItems: "center", alignSelf: "center", marginRight: -8 },
  rowAction: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  // A flight is an event, not a stop: the one kind of row with its own surface.
  event: {
    marginVertical: 6,
    paddingVertical: 12,
    paddingRight: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  eventLabel: { fontSize: 16, lineHeight: 22, color: ui.muted },
  eventTime: { fontSize: 16, fontWeight: "600", color: ui.ink, fontVariant: ["tabular-nums"] },
  eventNext: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderColor: ui.hair },
  entryCompact: { paddingVertical: 4, marginVertical: 0 },
  gone: { display: "none" },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, minHeight: 28 },
  chip: { minHeight: 28, justifyContent: "center", paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: ui.line },
  chipText: { fontSize: 16, lineHeight: 22, color: ui.ink },
  metaText: { fontSize: 16, lineHeight: 22, color: ui.muted },
  metaStrong: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: ui.ink, fontVariant: ["tabular-nums"] },
  booked: {
    fontSize: 16,
    lineHeight: 22,
    color: ui.ink,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: ui.charcoal,
    overflow: "hidden",
  },
  doneText: { fontWeight: "400", color: ui.muted },
  more: { flexGrow: 1, minWidth: 24, minHeight: 28, alignItems: "flex-end", justifyContent: "center" },
  preview: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  previewText: { flexShrink: 1, fontSize: 16, lineHeight: 22, color: ui.muted },
  content: { flex: 1, minWidth: 0 },
  title: { fontSize: 18, lineHeight: 24, fontWeight: "600", letterSpacing: -0.2, color: ui.ink },
  description: { fontSize: 16, color: ui.muted, lineHeight: 22, marginTop: 3 },
  location: { fontSize: 16, lineHeight: 22, color: ui.accent, marginTop: 5 },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  smallButton: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    backgroundColor: ui.surface,
    borderWidth: 1,
    borderColor: ui.line,
    borderRadius: radius.control,
  },
  textButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  link: { fontSize: 16, fontWeight: "600", color: ui.blue },
  mutedLink: { fontSize: 16, color: ui.muted },
  // A move between two stops: a quiet grey strip, so stops (white) and moves (grey) alternate
  // and each place reads as its own block.
  legHead: { flexDirection: "row", alignItems: "center", minHeight: 32 },
  leg: {
    marginLeft: 60,
    marginBottom: 4,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: ui.subtle,
    borderRadius: radius.chip,
  },
  legTitle: {
    fontSize: 16,
    lineHeight: 22,
    color: ui.muted,
    marginBottom: 6,
  },
  modes: { flexDirection: "row", gap: 2, flexWrap: "wrap", marginBottom: 8 },
  mode: {
    minHeight: 34,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderRadius: 17,
  },
  duration: { fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 6 },
  // Buttons come in three levels: filled ink (완료), white with a thin line (길찾기), text only (장소 변경).
  routeButton: {
    minHeight: 40,
    justifyContent: "center",
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    marginTop: 10,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
    borderRadius: radius.control,
  },
});
// The day's thread: a thin line behind the markers, from the first to the last of the day.
function Rail({ top, bottom, dot = false }: { top: boolean; bottom: boolean; dot?: boolean }) {
  return (
    <View pointerEvents="none" style={rail.box}>
      <View style={[rail.line, { height: 26 }, !top && { opacity: 0 }]} />
      <View style={[rail.line, { flex: 1 }, !bottom && { opacity: 0 }]} />
      {dot && <View style={rail.dot} />}
    </View>
  );
}
// A move between two stops: a dot on the line and a short pill, not a bar across the screen.
function MovePill({ label, onPress, style, children }: { label: string; onPress: () => void; style?: object; children: React.ReactNode }) {
  return (
    <View style={[rail.move, style]}>
      <View style={rail.dot} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        hitSlop={{ top: 7, bottom: 7 }}
        style={rail.pill}
      >
        {children}
      </Pressable>
      <View style={rail.hair} />
    </View>
  );
}
const rail = StyleSheet.create({
  box: { position: "absolute", left: 0, top: 0, bottom: 0, width: 48, alignItems: "center" },
  line: { width: 2, backgroundColor: ui.line },
  dot: { position: "absolute", left: 20, top: "50%", marginTop: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: "#D2D2D2" },
  move: { flexDirection: "row", paddingLeft: 60, marginVertical: 6 },
  pill: { flexShrink: 1, minHeight: 32, justifyContent: "center", paddingHorizontal: 12, borderRadius: 16, backgroundColor: ui.subtle },
  hair: { flex: 1, height: 1, backgroundColor: ui.hair },
});
// The tappable visit mark on the line: the stop's order number in the day, or an icon for a stay,
// a move or a flight. Once visited it is a check on a paler circle.
function StopMarker({ visited, kind, number }: { visited: boolean; kind: string; number?: number }) {
  const icon =
    kind === "flight"
      ? "airplane"
      : kind === "transport"
        ? "bus"
        : kind === "stay" || number === undefined
          ? "bed"
          : undefined;
  return (
    <View style={[styles.marker, visited && { backgroundColor: ui.lemon }]}>
      {visited ? (
        <Ionicons name="checkmark" size={18} color={ui.muted} />
      ) : icon ? (
        <Ionicons name={`${icon}-outline`} size={17} color={ui.ink} />
      ) : (
        <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink, fontVariant: ["tabular-nums"] }}>{number}</Text>
      )}
    </View>
  );
}

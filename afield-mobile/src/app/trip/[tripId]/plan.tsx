import { LeftOutList } from "../../../leftOutUI";
import { hoursTarget, withPlanHours } from "../../../placeHoursStore";
import { HoursSource, StopHours } from "../../../placeHoursUI";
import { explainLeftOut, markHours, tighterOptions } from "../../../leftOut";
import type { Tighter } from "../../../leftOut";
import { recommendedTimes } from "../../../recommended";
import { Tick } from "../../../tick";
import { Ionicons } from "@expo/vector-icons";
import { rowWhen } from "../../../timeOfDay";
import { collectPendingTransfers } from "../../../routeChecks";
import { lookUpLegs, planningRoutes } from "../../../liveRoutes";
import { placeText } from "../../../placeText";
import { entryNote } from "../../../routing";
import { Sheet } from "../../../sheet";
import { AirportField } from "../../../airportField";
import { FlightImport } from "../../../flightImportUI";
import { addFlights } from "../../../flightCapture";
import { KIND_LABEL } from "../../../flightImportUI";
import { FlightTicket } from "../../../flightTicket";
import type { Flight } from "../../../planner";
import { SegmentEditor, segmentText } from "../../../segmentUI";
import { cityLabel, cityName, proposeSegments, sameSegments, searchCities, tripCities, tripSegments } from "../../../segments";
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
import type { TripSegment } from "../../../data";
import { PlaceSearch } from "../../../placeSearch";
import { toggleSkip } from "../../../overview";
import { inPlanCities, planCities, segmentRanges, segmentSelection, selectionForCities } from "../../../segmentPick";
import { multiCity, placeCity } from "../../../tripCity";
import { StaysByCity } from "../../../staysUI";
import { PlanChat } from "../../../planChatUI";
import { visibleAnchors } from "../../../planChat";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  Linking,
  ScrollView,
} from "react-native";
import { useRouter, useNavigation } from "expo-router";
import { Page, H, P, Label, Field, Action, s } from "../../../ui";
import { DateField } from "../../../tripFields";
import { MinutesField, TimeFields } from "../../../timeField";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import {
  defaultConditions,
  readyPlaces,
  planPlaces,
  upcomingRange,
  PACE_VISITS,
  localToday,
  planningSnapshot,
  planningModes,
  syncPlanningPlaces,
  CHECK_TIME,
  tidyClock,
  validateRows,
  MAX_PLAN_PLACES,
} from "../../../planner";
import type { PlanDraft, PlanRow, PlanningConditions, PlanningPart } from "../../../planner";
import { confirmLegs, generatePlan } from "../../../aiPlanner";
import { dateLabel } from "../../../data";
import { ui } from "../../../theme";
export default function Plan() {
  const { tripId, setup, focus: focusParam, date: focusDate, tighter: openTighter } = useTripParams();
  // Opened from "여행 한눈에": show only that part (stays, flights or city segments).
  const focus = ["stays", "flights", "segments", "fixed"].includes(focusParam) ? focusParam : "";
  // Decided 12-19: outside first-time setup and single-part edits, AI 계획 is one screen —
  // 장소, 속도 and each setting as a row showing its current value; tap a row to change it.
  const oneScreen = !focus && !setup;
  const [segmentProposal, setSegmentProposal] = useState<TripSegment[]>([]);
  // City segments picked on the AI plan step (several at once, e.g. both Sydney stays).
  const [segPick, setSegPick] = useState<string[]>([]);
  // The city whose places are listed; undefined = the first city of this plan.
  const [placeTab, setPlaceTab] = useState<string>();
  const [editingFlights, setEditingFlights] = useState<string[]>([]);
  const [flightNote, setFlightNote] = useState<{ id: string; text: string }>();
  const navigation = useNavigation();
  const router = useRouter();
  const store = useTrips();
  const trip = store.trips.find((t) => t.id === tripId);
  const [c, setC] = useState<PlanningConditions>(
    () =>
      (trip?.planning && upcomingRange(trip, trip.planning)) ||
      defaultConditions(
        trip || {
          id: "",
          name: "",
          city: "",
          start: "",
          end: "",
          days: [],
          candidates: [],
        },
      ),
  );
  const [section, setSection] = useState("stays");
  // The one setting row that is open (one at a time).
  const [open, setOpen] = useState("");
  // 세부 조건 (hours, meals, transport, stays …) stays folded: most plans never change it (12-22).
  const [details, setDetails] = useState(false);
  const [titleGone, setTitleGone] = useState(false);
  const row = (key: string, label: string, value: string, a11y?: string, last = false) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={a11y || `${label} ${value}, 바꾸기`}
      accessibilityState={{ expanded: open === key }}
      onPress={() => setOpen(open === key ? "" : key)}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, borderBottomWidth: last || open === key ? 0 : 1, borderColor: ui.line }}
    >
      <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>{label}</Text>
      <Text style={{ flex: 1, textAlign: "right", fontSize: 16, color: ui.muted }} numberOfLines={1}>{value}</Text>
      <Ionicons name={open === key ? "chevron-up" : "chevron-forward"} size={18} color={ui.muted} />
    </Pressable>
  );
  const [step, setStep] = useState<0 | 1 | 2>(
    focus
      ? 0
      : oneScreen
        ? 2
      : setup
        ? trip?.planning?.wizardStep || 0
        : // Stays/flights already entered (여행 준비): start at 꼭 갈 곳; 이전 단계 still reaches them.
          (Math.max(trip?.planning?.wizardStep || 0, trip?.planning?.stays?.length ? 1 : 0) as 0 | 1 | 2),
  );
  // Where this visit began: '뒤로' never walks into a step the traveler skipped past (12-19 bug:
  // back from 하루 리듬 opened an unseen '가고 싶은 곳을 모아보세요').
  const [firstStep] = useState(step);
  const [review, setReview] = useState(!focus && !!trip?.planDraft);
  const [selected, setSelected] = useState<Set<string>>(
    new Set(trip?.planDraft?.rows.map((r) => r.id) || []),
  );
  useLayoutEffect(() => {
    navigation.setOptions({
      title: !oneScreen || review ? "AI 여행 계획" : titleGone ? "AI로 일정 짜기" : "",
      headerLeft:
        step > firstStep || review
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  review ? "여행 조건으로 돌아가기" : "이전 단계로 돌아가기"
                }
                hitSlop={8}
                onPress={() => {
                  if (review) setReview(false);
                  else setStep((step - 1) as 0 | 1);
                  setError("");
                }}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{ fontSize: 18, fontWeight: "600", color: ui.ink }}
                >
                  ‹ 뒤로
                </Text>
              </Pressable>
            )
          : undefined,
    });
    return () => navigation.setOptions({ headerLeft: undefined });
  }, [step, review, navigation, oneScreen, titleGone]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [checkingLegs, setCheckingLegs] = useState(false);
  const [feedbackKey, setFeedbackKey] = useState(0);
  const [error, setError] = useState("");
  // 더 촘촘하게 다시 짜기: which loosened conditions are ticked, and the proposal it replaces.
  const [tighterOpen, setTighterOpen] = useState(openTighter === "1");
  const [tighterOff, setTighterOff] = useState<Tighter["key"][]>([]);
  const [previous, setPrevious] = useState<{ planning: PlanningConditions; draft: PlanDraft; selected: string[] }>();
  const [keptOld, setKeptOld] = useState(false);
  const restoring = useRef<string[] | undefined>(undefined);
  const [reasonRow, setReasonRow] = useState<PlanRow | null>(null);
  const [showFailureNotes, setShowFailureNotes] = useState(false);
  const [pendingConsent, setPendingConsent] = useState(false);
  useEffect(
    () => setPendingConsent(false),
    [trip?.planDraft?.id, [...selected].sort().join("|")],
  );
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualQuery, setManualQuery] = useState("");
  const [manualCategory, setManualCategory] = useState("관광");
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (store.ready && trip) {
      setC(syncPlanningPlaces(trip, trip.planning || defaultConditions(trip)));
      setStep(focus ? 0 : oneScreen ? 2 : trip.planning?.wizardStep || 0);
    }
  }, [store.ready, tripId]);
  // 숙소·항공편·예약 are edited on their own screens on top of this one. Take in what was saved
  // there; otherwise this screen shows the old count and its next save wipes the new entries.
  useEffect(() => {
    const saved = trip?.planning;
    if (!oneScreen || !store.ready || !trip || !saved) return;
    setC((previous) =>
      syncPlanningPlaces(trip, {
        ...previous,
        stays: saved.stays,
        flights: saved.flights,
        fixed: saved.fixed,
        skips: saved.skips,
      }),
    );
  }, [trip?.planning]);
  const readyKey = trip
    ? readyPlaces(trip)
        .map((p) => p.id)
        .join("|")
    : "";
  useEffect(() => {
    if (store.ready && trip)
      setC((previous) => syncPlanningPlaces(trip, previous));
  }, [readyKey]);
  useEffect(() => {
    if (trip?.planDraft) {
      setSelected(new Set(restoring.current || trip.planDraft.rows.map((r) => r.id)));
      restoring.current = undefined;
      setReview(true);
    }
  }, [trip?.planDraft?.id]);
  const ready = useMemo(() => new Map(trip ? readyPlaces(trip).map((p) => [p.id, p]) : []), [trip]);
  // Shown from what the plan just looked up; the review itself asks for nothing.
  const rowHours = (id?: string) => {
    const p = ready.get(id || "");
    return p && hoursTarget(p);
  };
  const leftOut = useMemo(
    () => (review && trip?.planDraft ? explainLeftOut(trip, trip.planDraft, [...selected]) : []),
    [review, trip, selected],
  );
  if (!trip)
    return (
      <Page>
        <H>여행을 찾을 수 없어요</H>
      </Page>
    );
  const draft = trip.planDraft;
  const used = new Set(
    trip.days.flatMap((d) =>
      d.items.map((e) => e.placeId || e.location?.placeId),
    ),
  );
  // Most recommended first: also what survives when more places are saved than one plan can take.
  const eligible = planPlaces(trip)
    .filter((p) => !used.has(p.id))
    .sort((a, b) => recommendedTimes(trip, b.id) - recommendedTimes(trip, a.id));
  // Only places in the cities of this plan's period go in (asked 12-22: a Melbourne plan shows
  // Melbourne places). Places whose city is unknown stay choosable under 도시 미정.
  const cityOf = (p: { id: string }) => placeCity(trip, p as Parameters<typeof placeCity>[1]);
  const citiesFor = (range: Pick<PlanningConditions, "rangeStart" | "rangeEnd">, segs: string[] = []) => {
    // Days already gone are never planned, so their cities are not offered either.
    const from = range.rangeStart || trip.start;
    const today = localToday();
    return planCities(trip, { ...range, rangeStart: from < today && today <= (range.rangeEnd || trip.end) ? today : from }, segs);
  };
  const cities = citiesFor(c, segPick);
  const offered = eligible.filter((p) => inPlanCities(trip, p, cities));
  const active = c.selectedIds.filter((id) =>
    offered.some((p) => p.id === id),
  );
  const cityTabs = multiCity(trip)
    ? [
        ...[...cities, ...tripCities(trip).map((x) => x.city).filter((x) => !cities.includes(x))]
          .map((city) => ({ city, inPlan: cities.includes(city), places: eligible.filter((p) => cityOf(p) === city) }))
          .filter((x) => x.inPlan || x.places.length),
        ...(eligible.some((p) => !cityOf(p)) ? [{ city: "", inPlan: true, places: eligible.filter((p) => !cityOf(p)) }] : []),
      ]
    : [];
  const tab =
    cityTabs.find((x) => x.city === placeTab) ||
    cityTabs.find((x) => x.inPlan && x.places.length) ||
    cityTabs[0];
  const listed = tab ? tab.places : eligible;
  const listedOn = listed.filter((p) => c.selectedIds.includes(p.id));
  const allOn = !!listed.length && listedOn.length === listed.length;
  function toggleListed() {
    const ids = listed.map((p) => p.id);
    setC((prev) => ({
      ...prev,
      selectedIds: allOn
        ? prev.selectedIds.filter((id) => !ids.includes(id))
        : [...new Set([...prev.selectedIds.filter((id) => !used.has(id)), ...ids])].slice(0, MAX_PLAN_PLACES),
      mustIds: prev.mustIds.filter((id) => !used.has(id) && !(allOn && ids.includes(id))),
      knownPlaceIds: eligible.map((p) => p.id),
    }));
  }
  function pickSegments(ids: string[]) {
    setSegPick(ids);
    setPlaceTab(undefined);
    setC((prev) => {
      const sel = segmentSelection(trip!, eligible, ids, prev.mustIds, MAX_PLAN_PLACES);
      if (!sel) return changeRange(prev, { rangeStart: undefined, rangeEnd: undefined });
      const { cities: _c, total: _t, ...rest } = sel;
      return { ...prev, ...rest };
    });
    setError("");
  }
  function changeRange(prev: PlanningConditions, range: Pick<PlanningConditions, "rangeStart" | "rangeEnd">) {
    const next = { ...prev, ...range };
    return {
      ...next,
      selectedIds: selectionForCities(trip!, eligible, prev.selectedIds, citiesFor(prev, segPick), citiesFor(next), MAX_PLAN_PLACES),
    };
  }
  // Dates typed by hand replace the picked city segments.
  function setRange(range: Pick<PlanningConditions, "rangeStart" | "rangeEnd">) {
    setC((prev) => changeRange(prev, range));
    setSegPick([]);
    setPlaceTab(undefined);
    setError("");
  }
  function update<K extends keyof PlanningConditions>(
    key: K,
    value: PlanningConditions[K],
  ) {
    setC((prev) => ({ ...prev, [key]: value }));
    setError("");
  }
  // A screen showing one part saves that part alone, so nothing else can block it.
  const saveEntered = (part: PlanningPart, next: PlanningConditions) =>
    focus
      ? store.savePlanningPart(tripId, part, next[part])
      : store.savePlanning(tripId, next);
  // These screens have their save button at the bottom: the reason has to show right there.
  const errorAtButton = !!focus || (!!setup && step === 0);
  const errorBox = !!error && (
    <Text
      accessibilityRole="alert"
      style={{
        fontSize: 16,
        lineHeight: 23,
        color: ui.danger,
        backgroundColor: ui.dangerSoft,
        padding: 14,
        borderRadius: 12,
        marginBottom: 16,
      }}
    >
      {error}
    </Text>
  );
  // A proposal is tightened from its own conditions; with none open, from what the form shows.
  const tighterBase: PlanningConditions =
    (draft && trip.planning) || { ...c, selectedIds: active, mustIds: c.mustIds.filter((id) => active.includes(id)) };
  // Puts back a proposal together with the conditions it was made with.
  function restore(back: NonNullable<typeof previous>) {
    restoring.current = back.selected;
    const r = store.savePlanning(tripId, back.planning);
    const saved = r.ok ? store.saveDraft(tripId, back.draft) : r;
    if (!saved.ok) {
      restoring.current = undefined;
      setError(saved.message);
      return false;
    }
    setC((prev) => ({ ...prev, ...back.planning }));
    setPrevious(undefined);
    return true;
  }
  // Same places, tighter days. The proposal on screen comes back if the new one fails or is stopped.
  function replanTighter() {
    const now = tighterBase;
    const next = tighterOptions(now)
      .filter((o) => !tighterOff.includes(o.key))
      .reduce((acc, o) => ({ ...acc, ...o.change }), now);
    setTighterOpen(false);
    setC(next);
    void generate(next, draft && { planning: now, draft, selected: [...selected] });
  }
  async function generate(as?: PlanningConditions, back?: NonNullable<typeof previous>) {
    if (running.current) return;
    setFeedbackKey((v) => v + 1);
    setShowFailureNotes(false);
    // What is planned is what the screen shows: ticks in cities outside this period stay out.
    const planning = as || { ...c, selectedIds: active, mustIds: c.mustIds.filter((id) => active.includes(id)) };
    const result = store.savePlanning(tripId, planning);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setPrevious(undefined);
    setKeptOld(false);
    running.current = true;
    setBusy(true);
    setError("");
    controller.current = new AbortController();
    try {
      const bare = { ...trip!, planning, planDraft: undefined };
      const [routes, workingTrip] = await Promise.all([
        planningRoutes(bare, controller.current.signal),
        withPlanHours(bare, controller.current.signal),
      ]);
      const made = await generatePlan(
        workingTrip,
        controller.current.signal,
        fetch,
        routes,
        setProgress,
      );
      setCheckingLegs(true);
      const proposal = markHours(
        workingTrip,
        await confirmLegs(workingTrip, made, (facts, legs) =>
          lookUpLegs(workingTrip, facts, legs, controller.current?.signal),
        ),
      );
      const saved = store.saveDraft(tripId, proposal);
      if (!saved.ok) setError(saved.message);
      else {
        setSelected(new Set(proposal.rows.map((r) => r.id)));
        setReview(true);
        setPrevious(back);
      }
    } catch (e) {
      if (back && restore(back)) setKeptOld(true);
      setError(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "제안을 만들지 못했어요. 연결을 확인해 주세요.",
      );
    } finally {
      running.current = false;
      setBusy(false);
      setProgress(null);
      setCheckingLegs(false);
      setFeedbackKey((v) => v + 1);
    }
  }
  const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const panel = (key: string, title: string, children: React.ReactNode) => {
    const required = key === "places" ? 1 : key === "rhythm" ? 2 : 0;
    if (oneScreen && key === "places") {
      if (open !== "places") return null;
    } else if (step !== required) return null;
    if (focus && key !== focus) return null;
    if (oneScreen) return <View style={{ paddingBottom: 12 }}>{children}</View>;
    return (
      <View
        style={{
          borderBottomWidth: 1,
          borderColor: ui.line,
          paddingVertical: 16,
          marginBottom: 8,
        }}
      >
        {!!title && <Text style={s.title}>{title}</Text>}
        <View style={{ paddingTop: 16 }}>{children}</View>
      </View>
    );
  };
  function openPlaces(instagram: boolean) {
    const saved = { ...c, wizardStep: 1 as const };
    const result = store.savePlanning(tripId, saved);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setC(saved);
    router.push({
      pathname: instagram
        ? "/trip/[tripId]/instagram"
        : "/trip/[tripId]/candidates",
      params: { tripId, section: "places", returnTo: "plan" },
    });
  }
  function nextStep() {
    const next = Math.min(2, step + 1) as 0 | 1 | 2;
    const updated = { ...c, wizardStep: next };
    const result = store.savePlanning(tripId, updated);
    if (!result.ok) {
      setError(result.message);
      setFeedbackKey((v) => v + 1);
      return;
    }
    setC(updated);
    setStep(next);
    setError("");
    setMessage("저장했어요.");
    setFeedbackKey((v) => v + 1);
  }
  const tighter = tighterOptions(tighterBase);
  const tighterSheet = (
    <Sheet visible={tighterOpen} title="더 촘촘하게 다시 짜기" onClose={() => setTighterOpen(false)}>
      {tighter.length ? (
        <P>같은 후보로 처음부터 다시 짜요. 예약·숙소·항공편은 그대로예요.</P>
      ) : (
        <P>이미 가장 촘촘한 조건이에요. 못 넣은 곳은 가고 싶은 곳에 그대로 있어요.</P>
      )}
      {tighter.map((o) => {
        const on = !tighterOff.includes(o.key);
        return (
          <Pressable
            key={o.key}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${o.label} ${o.from}에서 ${o.to}(으)로`}
            onPress={() => setTighterOff((l) => (on ? [...l, o.key] : l.filter((k) => k !== o.key)))}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, borderBottomWidth: 1, borderColor: ui.line }}
          >
            <Tick on={on} />
            <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: ui.ink }}>{o.label}</Text>
            <Text style={{ fontSize: 16, color: ui.muted }}>{`${o.from} → `}<Text style={{ color: ui.ink, fontWeight: "700" }}>{o.to}</Text></Text>
          </Pressable>
        );
      })}
      {!!tighterBase.notes.trim() && !!tighter.length && (
        <View style={{ marginTop: 14 }}>
          <P>추가 요청에 적은 속도나 곳 수가 있으면 그걸 먼저 따라요.</P>
        </View>
      )}
      {!!tighter.length && (
        <View style={{ marginTop: 14 }}>
          <Action title="다시 짜기" tone="primary" disabled={busy || tighterOff.length >= tighter.length} onPress={replanTighter} />
        </View>
      )}
    </Sheet>
  );
  if (review && draft) {
    const stale = planningSnapshot(trip) !== draft.baseSnapshot;
    const chosen = draft.rows.filter((r) => selected.has(r.id));
    const anchors = visibleAnchors(draft).filter(
      (a) =>
        !chosen.some(
          (r) =>
            r.date === a.date &&
            r.time === a.time &&
            ((a.kind === "meal" && r.tag === "meal") ||
              (a.kind === "rest" && r.tag === "cafe")),
        ),
    );
    const chosenPending =
      draft.routeContext && trip.planning
        ? collectPendingTransfers(
            trip,
            trip.planning,
            chosen.filter((r) => !r.edited),
            validateRows(
              trip,
              trip.planning,
              chosen.filter((r) => !r.edited),
              draft.routeContext,
            ).bases,
            draft.routeContext,
          )
        : [];
    const mustIds = trip.planning?.mustIds || [];
    const legacyRouting =
      draft.visitTiming !== "flexible" ||
      (!!draft.routeContext && draft.routeContext.policyVersion !== 3);
    const candidateCount = new Set([...draft.rows.map((r) => r.placeId).filter(Boolean), ...draft.unplaced.map((u) => u.id)]).size;
    const leftOutBox = !!leftOut.length && !legacyRouting && (
      <LeftOutList
        trip={trip}
        items={leftOut}
        title={`후보 ${candidateCount}곳 중 ${candidateCount - leftOut.length}곳을 넣었어요`}
        onTighter={() => setTighterOpen(true)}
        onMapError={() => setError("지도를 열지 못했어요.")}
      />
    );
    const comparison = (
      <>
        {keptOld && (
          <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 23, color: ui.ink, backgroundColor: ui.lemon, padding: 14, borderRadius: 12, marginBottom: 12 }}>
            새로 짜지 못해서 이전 제안을 그대로 두었어요.
          </Text>
        )}
        {previous && (
          <View style={{ backgroundColor: ui.lemon, borderRadius: 12, padding: 14, marginBottom: 12 }}>
            <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: "700", color: ui.ink }}>
              {`${previous.draft.rows.length}곳에서 ${draft.rows.length}곳으로 ${draft.rows.length > previous.draft.rows.length ? "늘었어요" : draft.rows.length < previous.draft.rows.length ? "줄었어요" : "그대로예요"}`}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => restore(previous)} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink, textDecorationLine: "underline" }}>이전 제안으로 돌아가기</Text>
            </Pressable>
          </View>
        )}
      </>
    );
    const missingMust = draft.unplaced.filter((p) => mustIds.includes(p.id)).length;
    const context = (
      <View
        style={{
          paddingVertical: 16,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: ui.line,
          marginBottom: 20,
        }}
      >
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.ink }}>
          {cityLabel(trip)} · {trip.planning?.rangeStart || trip.start} —{" "}
          {trip.planning?.rangeEnd || trip.end}
        </Text>
        <Text
          style={{
            fontSize: 16,
            lineHeight: 22,
            color: ui.muted,
            marginTop: 4,
          }}
        >
          선택 장소 {trip.planning?.selectedIds.length || 0}곳 · 숙소{" "}
          {trip.planning?.stays.length || 0} · 항공편{" "}
          {trip.planning?.flights.filter((f) => !f.pending).length || 0} · 예약{" "}
          {trip.planning?.fixed.length || 0}
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
          기존 일정 {trip.days.reduce((n, d) => n + d.items.length, 0)}개 유지 ·
          선택한 제안만 적용
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
          {draft?.routeContext
            ? "확인된 이동 시간 + 여행 조건을 참고한 초안"
            : "시간·주소를 참고한 이전 초안 · 새 제안은 Google 이동 시간을 조회해요"}
        </Text>
        {draft.routeContext?.geography && (
          <Text
            style={{
              fontSize: 16,
              lineHeight: 22,
              color: ui.ink,
              marginTop: 8,
            }}
          >
            가까운 장소를 같은 날로 묶고 방문 순서를 정했어요.
          </Text>
        )}
        {legacyRouting && (
          <Text
            style={{
              fontSize: 16,
              lineHeight: 22,
              color: ui.blue,
              marginTop: 10,
            }}
          >
            이전 기준으로 만든 결과예요. 방문 시간을 유동적으로 계획하도록
            바뀌었으니 같은 조건으로 새로 만들어 주세요.
          </Text>
        )}
        {draft?.routeContext?.warnings?.map((warning, i) => (
          <Text
            key={i}
            style={{
              fontSize: 16,
              lineHeight: 22,
              color: ui.blue,
              marginTop: 10,
            }}
          >
            {warning}
          </Text>
        ))}
      </View>
    );
    if (!draft.rows.length)
      return (
        <Page resetKey={`empty-${draft.id}`}>
          <Label>AI 일정 생성</Label>
          <H>아직 일정을 완성하지 못했어요</H>
          <P>
            최근 시도 ·{" "}
            {new Date(draft.generatedAt).toLocaleString("ko-KR", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </P>
          <P>
            선택한 {trip.planning?.selectedIds.length || 0}곳은 그대로 보관돼요.
            기존 일정도 변경하지 않았어요.
          </P>
          {context}
          {comparison}
          {leftOutBox}
          {tighterSheet}
          <Action
            title="같은 조건으로 다시 만들기"
            tone="primary"
            onPress={() => {
              setReview(false);
              setShowFailureNotes(false);
              void generate();
            }}
          />
          <Action
            title="입력한 조건 보기"
            tone="link"
            onPress={() => {
              setReview(false);
              setSection("places");
              setFeedbackKey((v) => v + 1);
            }}
          />
          <Action
            title={
              showFailureNotes ? "참고 사항 접기" : "그 밖의 참고 사항 보기"
            }
            tone="link"
            onPress={() => setShowFailureNotes(!showFailureNotes)}
          />
          {showFailureNotes &&
            draft.issues.map((issue, index) => <P key={index}>{issue}</P>)}
        </Page>
      );
    return (
      <Page resetKey={`review-${draft.id}`}>
        <Label>2 · AI 제안 검토</Label>
        <H>이렇게 여행해 볼까요?</H>
        <P>
          기존 일정과 MUST는 그대로예요. 체크한 장소와 아래 식사·휴식·고정
          일정만 추가합니다.
        </P>
        {comparison}
        {context}
        {leftOutBox}
        {tighterSheet}
        <PlanChat
          trip={trip}
          draft={draft}
          selected={[...selected]}
          onChange={(next, picked) => {
            const r = store.saveDraft(tripId, next);
            if (!r.ok) return false;
            setSelected(new Set(picked));
            return true;
          }}
        />
        {missingMust > 0 && (
          <P>
            꼭 가기 장소 중 {missingMust}곳이 빠졌어요. 이유는 위 목록에 있어요. 지금 제안은 그대로
            적용할 수 있고, 적용한 뒤 다시 제안받으면 남은 곳만 빈 시간에 넣어 볼게요.
          </P>
        )}
        {stale && (
          <P>
            기존 일정이나 조건이 바뀌었어요. 최신 조건으로 다시 제안받아 주세요.
          </P>
        )}
        {trip.days
          .filter(
            (d) =>
              draft.rows.some((r) => r.date === d.date) ||
              anchors.some((r) => r.date === d.date),
          )
          .map((day) => (
            <View key={day.date} style={{ marginBottom: 20 }}>
              <Text style={s.title}>{dateLabel(day.date)}</Text>
              <P>기존 일정 {day.items.length}개 유지</P>
              {[...draft.rows, ...anchors]
                .filter((r) => r.date === day.date)
                .sort((a, b) => a.time.localeCompare(b.time))
                .map((row) =>
                  row.kind === "place" ? (
                    <View
                      key={row.id}
                      style={{ borderBottomWidth: 1, borderColor: ui.line }}
                    >
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${placeText(row.name)} 제안 선택`}
                        accessibilityState={{
                          checked: selected.has(row.id),
                          disabled: mustIds.includes(row.placeId!),
                        }}
                        disabled={mustIds.includes(row.placeId!)}
                        key={row.id}
                        onPress={() => {
                          if (mustIds.includes(row.placeId!)) return;
                          setSelected((current) => {
                            const next = new Set(current);
                            next.has(row.id)
                              ? next.delete(row.id)
                              : next.add(row.id);
                            return next;
                          });
                        }}
                        style={{
                          paddingVertical: 14,
                          borderBottomWidth: 1,
                          borderColor: ui.line,
                        }}
                      >
                        <View style={{ flexDirection: "row", gap: 12 }}>
                          <Tick on={selected.has(row.id)} />
                          <Text
                            style={{
                              flex: 1,
                              fontSize: 18,
                              lineHeight: 26,
                              fontWeight: "600",
                              color: ui.ink,
                            }}
                          >
                            {rowWhen(row)} · {placeText(row.name)}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 16,
                            lineHeight: 23,
                            color: ui.muted,
                            marginTop: 6,
                          }}
                        >
                          {mustIds.includes(row.placeId!) ? "꼭 가기 · " : ""}
                          {recommendedTimes(trip, row.placeId) ? `추천 ${recommendedTimes(trip, row.placeId)}번 · ` : ""}
                          {row.edited ? "대화로 바꿈 · " : ""}
                          {row.reason}
                        </Text>
                        <StopHours target={rowHours(row.placeId)} date={row.date} when={rowWhen(row)} />
                        {!!entryNote(
                          { id: row.id, name: row.name, time: row.time, placeId: row.placeId },
                          trip,
                        ) && (
                          <Text
                            style={{
                              fontSize: 16,
                              lineHeight: 22,
                              color: ui.ink,
                              marginTop: 4,
                            }}
                            numberOfLines={3}
                          >
                            내 메모 ·{" "}
                            {entryNote(
                              { id: row.id, name: row.name, time: row.time, placeId: row.placeId },
                              trip,
                            )}
                          </Text>
                        )}
                      </Pressable>
                      <Pressable
                        style={{
                          minHeight: 44,
                          justifyContent: "center",
                          alignSelf: "flex-start",
                        }}
                        onPress={() => setReasonRow(row)}
                        accessibilityRole="button"
                        accessibilityLabel={`${placeText(row.name)} 제안 이유 자세히`}
                      >
                        <Text style={{ fontSize: 16, color: ui.blue }}>
                          제안 이유 자세히
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View key={row.id} style={{ paddingVertical: 10 }}>
                      <Text style={{ fontSize: 16, color: ui.accent }}>
                        {rowWhen(row)} · {placeText(row.name)}
                      </Text>
                      <Text
                        style={{
                          fontSize: 16,
                          lineHeight: 22,
                          color: ui.muted,
                        }}
                      >
                        {row.reason}
                      </Text>
                    </View>
                  ),
                )}
            </View>
          ))}
        <HoursSource targets={draft.rows.map((r) => rowHours(r.placeId)).filter((t) => !!t)} />
        {!!draft.recommendations?.length && (
          <View style={{ marginVertical: 12 }}>
            <Text style={s.title}>AI가 추천한 새 장소</Text>
            <P>
              조건에 맞는데 저장한 곳에 없어서 추천만 했어요. 일정에는 아직 안
              넣었어요. 지도에서 보고 마음에 들면 가고 싶은 곳에 저장해 주세요.
            </P>
            {draft.recommendations.map((r) => (
              <Pressable
                key={r.name}
                accessibilityRole="link"
                accessibilityLabel={`${r.name} 지도에서 보기`}
                onPress={() =>
                  Linking.openURL(
                    "https://www.google.com/maps/search/?api=1&query=" +
                      encodeURIComponent([r.name, r.area].filter(Boolean).join(", ")),
                  ).catch(() => setError("지도를 열지 못했어요."))
                }
                style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: ui.line }}
              >
                <Text style={{ fontSize: 16, lineHeight: 24, fontWeight: "600", color: ui.ink }}>
                  {r.name}
                  {r.date ? ` · ${dateLabel(r.date)}` : ""}
                </Text>
                <Text style={{ fontSize: 14, lineHeight: 22, color: ui.muted, marginTop: 4 }}>
                  {[r.area, r.reason].filter(Boolean).join(" · ")}
                </Text>
                <Text style={{ fontSize: 14, color: ui.blue, marginTop: 4 }}>지도에서 보기 ↗</Text>
              </Pressable>
            ))}
          </View>
        )}
        {[...new Set(draft.issues.filter((i) => i.endsWith(CHECK_TIME)))].map((notice) => (
          <Text key={notice} style={{ fontSize: 16, lineHeight: 23, color: ui.ink, backgroundColor: ui.lemon, padding: 14, borderRadius: 12, marginBottom: 12 }}>
            {notice}
          </Text>
        ))}
        <P>{[draft.issues.find((i) => /^(구글 영업시간에 맞춰|영업시간은 확인하지 못했)/.test(i)), "날씨와 여행 날짜의 교통 시간표는 확인이 필요해요."].filter(Boolean).join(" ")}</P>
        <Action
          title={
            showFailureNotes
              ? "적용 전 참고 사항 접기"
              : "적용 전 참고 사항 보기"
          }
          tone="link"
          onPress={() => setShowFailureNotes(!showFailureNotes)}
        />
        {showFailureNotes &&
          draft.issues.map((message, index) => <P key={index}>{message}</P>)}
        <Sheet
          visible={!!reasonRow}
          title="이 장소를 제안한 이유"
          onClose={() => setReasonRow(null)}
        >
          {reasonRow && (
            <>
              <Label>
                {dateLabel(reasonRow.date)} · {reasonRow.time}
              </Label>
              <Text style={s.title}>{reasonRow.name}</Text>
              <View style={{ marginTop: 16 }}>
                <P>{reasonRow.reason}</P>
              </View>
              <P>
                입력한 여행 조건을 참고한 제안이에요. 예약·여행 날짜의
                교통 시간표는 별도 확인이 필요해요.
              </P>
            </>
          )}
        </Sheet>
        {!!error && (
          <Text
            accessibilityRole="alert"
            style={{ color: "#A23C2B", fontSize: 16, marginVertical: 12 }}
          >
            {error}
          </Text>
        )}
        {!!chosenPending.length && (
          <View
            style={{
              paddingVertical: 16,
              borderTopWidth: 1,
              borderColor: ui.line,
              marginBottom: 12,
            }}
          >
            <Text style={s.title}>이동 시간 확인이 필요한 배치안</Text>
            <P>
              아래 구간은 위치를 기준으로 배치했어요. 이동에 비워 둔 시간은
              검토용이며 실제 소요시간이 아니에요. 경로를 확인한 뒤 임시 일정으로
              추가할 수 있어요.
            </P>
            {chosenPending.map((leg, i) => (
              <View key={i} style={{ paddingVertical: 8 }}>
                <Text style={{ fontSize: 16, lineHeight: 22, color: ui.ink }}>
                  {placeText(leg.fromName)} → {placeText(leg.toName)}
                </Text>
                <Action
                  title="지도에서 경로 확인 ↗"
                  tone="link"
                  onPress={() =>
                    Linking.openURL(
                      "https://www.google.com/maps/dir/?api=1&origin=" +
                        encodeURIComponent(leg.from) +
                        "&destination=" +
                        encodeURIComponent(leg.to) +
                        "&travelmode=transit",
                    ).catch(() => setError("지도를 열지 못했어요."))
                  }
                />
              </View>
            ))}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel="대중교통 시간 미확인 구간을 확인하고 임시 일정으로 추가"
              accessibilityState={{ checked: pendingConsent }}
              onPress={() => setPendingConsent((v) => !v)}
              style={{
                flexDirection: "row",
                gap: 10,
                minHeight: 48,
                alignItems: "center",
              }}
            >
              <Tick on={pendingConsent} />
              <Text
                style={{ flex: 1, fontSize: 16, lineHeight: 22, color: ui.ink }}
              >
                이동 시간이 미확인임을 확인했고 임시 일정으로 추가할게요.
              </Text>
            </Pressable>
          </View>
        )}
        <Action
          title={
            chosenPending.length
              ? `선택한 ${chosen.length}곳 임시 일정으로 추가`
              : `선택한 ${chosen.length}곳과 고정 일정 적용`
          }
          disabled={
            stale ||
            !chosen.length ||
            (!!chosenPending.length && !pendingConsent)
          }
          onPress={() => {
            const r = store.applyDraft(tripId, [...selected], pendingConsent);
            if (!r.ok) setError(r.message);
            else
              router.dismissTo({
                pathname: "/trip/[tripId]/itinerary",
                params: {
                  tripId,
                  date: chosen[0]?.date,
                  planApplied: String(chosen.length),
                },
              });
          }}
        />
        <Action
          title="조건 수정하고 다시 제안받기"
          secondary
          onPress={() => {
            setReview(false);
            setError("");
          }}
        />
      </Page>
    );
  }
  // The parts of the form. The one-screen plan and first-time setup lay the same parts out differently.
  const periodPart = (
    <>
            {row(
              "period",
              "기간",
              `${md(c.rangeStart || trip.start)}–${md(c.rangeEnd || trip.end)}${segPick.length ? ` · ${[...new Set(segmentRanges(trip).filter((x) => segPick.includes(x.seg.id)).map((x) => cityName(x.seg.city)))].join("·")}` : ""}`,
            )}
            {open === "period" && (<>
            {tripSegments(trip).length > 1 && (() => {
              const segs = segmentRanges(trip);
              const count = (city: string) => eligible.filter((p) => cityOf(p) === city).length;
              const picked = segs.filter((x) => segPick.includes(x.seg.id));
              const gap = picked.length > 1 && segs.some((x) => !segPick.includes(x.seg.id) && x.start > picked[0].start && x.start < picked[picked.length - 1].start);
              return (
                <>
                  <Label>구간별로 짜기 · 여러 구간을 같이 고를 수 있어요</Label>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                    {segs.map(({ seg, start, end }) => {
                      const on = segPick.includes(seg.id);
                      const n = count(seg.city);
                      return (
                        <Pressable
                          key={seg.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`${seg.city} ${start}부터 ${end}까지, ${seg.city} 장소 ${n}곳. ${on ? "선택 해제" : "선택"}`}
                          onPress={() => pickSegments(on ? segPick.filter((id) => id !== seg.id) : [...segPick, seg.id])}
                          style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? ui.blue : ui.line, backgroundColor: on ? ui.lemon : ui.surface }}
                        >
                          {on && <Text style={{ fontSize: 16, fontWeight: "700", color: ui.blue }}>✓</Text>}
                          <Text style={{ fontSize: 16, fontWeight: "600", color: on ? ui.blue : ui.ink }}>
                            {`${seg.city} ${Number(start.slice(5, 7))}/${Number(start.slice(8))}–${end.slice(5, 7) === start.slice(5, 7) ? Number(end.slice(8)) : `${Number(end.slice(5, 7))}/${Number(end.slice(8))}`}`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {!!picked.length && (
                    <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 12 }}>
                      {`${[...new Set(picked.map((x) => x.seg.city))].join("·")} 장소 ${active.length}곳으로 짜요. 고른 구간 날짜에 나눠 넣고, 하루에 넣는 수는 여행 속도를 따라요. 다 못 넣은 곳은 저장된 채로 남아요.`}
                      {gap ? " 사이의 다른 도시 날짜에는 넣지 않아요." : ""}
                    </Text>
                  )}
                </>
              );
            })()}
            <Label>이번에 제안받을 기간</Label>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <DateField
                label="제안 시작일"
                value={c.rangeStart || trip.start}
                minimum={trip.start}
                onChange={(v) => setRange({ rangeStart: v })}
              />
              <DateField
                label="제안 종료일"
                value={c.rangeEnd || trip.end}
                minimum={c.rangeStart || trip.start}
                onChange={(v) => setRange({ rangeEnd: v })}
              />
            </View>
            </>)}
    </>
  );
  const placesPart = panel(
          "places",
          `새로 넣을 장소 ${active.length}곳`,
          <>
            {cityTabs.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 16 }}>
                {cityTabs.map((x) => {
                  const on = x === tab;
                  const label = `${x.city ? cityName(x.city) : "도시 미정"} ${x.places.length}`;
                  return (
                    <Pressable
                      key={x.city || "none"}
                      accessibilityRole="tab"
                      accessibilityLabel={`${label}곳 보기${x.inPlan ? "" : ", 이번 기간에 없는 도시"}`}
                      accessibilityState={{ selected: on }}
                      onPress={() => setPlaceTab(x.city)}
                      style={{ minHeight: 44, justifyContent: "center", borderBottomWidth: 2, borderColor: on ? ui.ink : "transparent" }}
                    >
                      <Text style={{ fontSize: 16, fontWeight: "600", color: on ? ui.ink : ui.muted }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {tab && !tab.inPlan ? (
              <>
                <P>{`이번 기간(${md(c.rangeStart || trip.start)}–${md(c.rangeEnd || trip.end)})에는 ${cityName(tab.city)} 일정이 없어서 넣지 않아요.`}</P>
                {segmentRanges(trip)
                  .filter((x) => x.seg.city.toLowerCase() === tab.city.toLowerCase() && x.end >= localToday())
                  .map((x) => (
                    <Action
                      key={x.seg.id}
                      title={`${cityName(tab.city)} ${md(x.start)}–${md(x.end)} 일정 짜기`}
                      tone="secondary"
                      onPress={() => pickSegments([x.seg.id])}
                    />
                  ))}
              </>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
                <Text style={{ flex: 1, fontSize: 16, color: ui.muted }}>{`${listedOn.length}곳 선택 · ☆ 누르면 꼭 갈 곳`}</Text>
                {!!listed.length && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={toggleListed}
                    style={{ minHeight: 44, justifyContent: "center" }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "700", color: ui.blue }}>{allOn ? "모두 해제" : "모두 선택"}</Text>
                  </Pressable>
                )}
              </View>
            )}
            {tab?.city === "" && (
              <P>주소로 도시를 알 수 없는 곳이에요. 체크하면 이번 일정에 함께 넣어요.</P>
            )}
            {!!tab && !tab.inPlan && tab.places.map((place) => (
              <Pressable
                key={place.id}
                accessibilityRole="button"
                accessibilityLabel={`${place.name} 자세히`}
                onPress={() => router.push({ pathname: "/trip/[tripId]/place/[placeId]", params: { tripId, placeId: place.id } })}
                style={{ minHeight: 52, justifyContent: "center", borderBottomWidth: 1, borderColor: ui.line }}
              >
                <Text style={{ fontSize: 17, color: ui.muted }} numberOfLines={1}>{place.name}</Text>
              </Pressable>
            ))}
            {(!tab || tab.inPlan) && listed.map((place) => (
              <View
                key={place.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  borderBottomWidth: 1,
                  borderColor: ui.line,
                }}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${place.name} 계획에 선택`}
                  accessibilityState={{
                    checked: c.selectedIds.includes(place.id),
                  }}
                  onPress={() => {
                    const chosen = c.selectedIds.includes(place.id);
                    setC((prev) => ({
                      ...prev,
                      selectedIds: chosen
                        ? prev.selectedIds.filter((id) => id !== place.id)
                        : [
                            ...prev.selectedIds.filter((id) => !used.has(id)),
                            place.id,
                          ],
                      mustIds: chosen
                        ? prev.mustIds.filter((id) => id !== place.id)
                        : prev.mustIds.filter((id) => !used.has(id)),
                    }));
                  }}
                  style={{ flex: 1, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10 }}
                >
                  <Ionicons
                    name={c.selectedIds.includes(place.id) ? "checkbox" : "square-outline"}
                    size={24}
                    color={c.selectedIds.includes(place.id) ? ui.blue : ui.muted}
                  />
                  <Text style={{ flex: 1, fontSize: 17, color: ui.ink }} numberOfLines={1}>
                    {place.name}
                  </Text>
                  {!!recommendedTimes(trip, place.id) && (
                    <Text
                      accessibilityLabel={`저장한 게시물 ${recommendedTimes(trip, place.id)}개가 추천`}
                      style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}
                    >
                      {`추천 ${recommendedTimes(trip, place.id)}번`}
                    </Text>
                  )}
                </Pressable>
                {c.selectedIds.includes(place.id) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${c.mustIds.includes(place.id) ? "꼭 갈 곳 해제" : "꼭 갈 곳으로 표시"} · ${place.name}`}
                    accessibilityState={{ selected: c.mustIds.includes(place.id) }}
                    onPress={() =>
                      update(
                        "mustIds",
                        c.mustIds.includes(place.id)
                          ? c.mustIds.filter((id) => id !== place.id)
                          : [...c.mustIds, place.id],
                      )
                    }
                    hitSlop={6}
                    style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                  >
                    <Ionicons
                      name={c.mustIds.includes(place.id) ? "star" : "star-outline"}
                      size={22}
                      color={c.mustIds.includes(place.id) ? "#E8A400" : ui.muted}
                    />
                  </Pressable>
                )}
              </View>
            ))}
            {!eligible.length && (
              <P>
                먼저 가고 싶은 곳에서 위치를 확인하거나 아래에서 장소를 직접
                추가해 주세요.
              </P>
            )}
            <Action
              title="Instagram JSON에서 장소 가져오기"
              tone="link"
              onPress={() => openPlaces(true)}
            />
            <Action
              title="가고 싶은 곳에서 위치 확인"
              tone="link"
              onPress={() => openPlaces(false)}
            />
            <Action
              title="장소 직접 추가"
              tone="link"
              onPress={() => setManual(!manual)}
            />
            {manual && (
              <>
                <Field
                  accessibilityLabel="직접 추가할 장소 이름"
                  value={manualName}
                  onChangeText={setManualName}
                  placeholder="장소 이름"
                  maxLength={80}
                />
                <Field
                  accessibilityLabel="직접 추가할 장소 주소"
                  value={manualQuery}
                  onChangeText={setManualQuery}
                  placeholder="지도에서 확인한 주소 · 도시 포함"
                  maxLength={300}
                />
                <Field
                  accessibilityLabel="직접 추가할 장소 분류"
                  value={manualCategory}
                  onChangeText={setManualCategory}
                  placeholder="관광 · 식사 · 카페/디저트"
                  maxLength={40}
                />
                <Action
                  title="확인한 주소로 장소 저장"
                  onPress={() => {
                    const r = store.addManualPlace(
                      tripId,
                      manualName,
                      manualQuery,
                      manualCategory,
                    );
                    if (!r.ok) setError(r.message);
                    else {
                      setC((prev) => ({
                        ...prev,
                        selectedIds: [
                          ...prev.selectedIds.filter((id) => !used.has(id)),
                          ...(r.placeIds || []),
                        ],
                        mustIds: prev.mustIds.filter((id) => !used.has(id)),
                      }));
                      setManualName("");
                      setManualQuery("");
                      setManual(false);
                    }
                  }}
                />
              </>
            )}
          </>,
        );
  const pacePart = (
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                marginBottom: oneScreen ? 0 : 24,
              }}
            >
              {[
                { id: "relaxed" as const, name: "여유롭게" },
                { id: "balanced" as const, name: "적당히" },
                { id: "active" as const, name: "알차게" },
              ].map((p) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c.pace === p.id }}
                  onPress={() => update("pace", p.id)}
                  style={{
                    flex: 1,
                    minHeight: 62,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.pace === p.id ? ui.blue : ui.line,
                    backgroundColor: c.pace === p.id ? ui.lemon : ui.surface,
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600", color: c.pace === p.id ? ui.blue : ui.ink }}>
                    {c.pace === p.id ? "✓ " : ""}
                    {placeText(p.name)}
                  </Text>
                  <Text style={{ fontSize: 16, lineHeight: 22, color: c.pace === p.id ? ui.blue : ui.muted }}>
                    하루 {PACE_VISITS[p.id]}곳+
                  </Text>
                </Pressable>
              ))}
            </View>
  );
  const detailPart = (
    <>
            {row("day", "하루 시간", `${c.start}–${c.end}`)}
            {open === "day" && (
            <TimeFields
              items={[
                { label: "하루 시작", value: c.start, onChange: (v) => update("start", v), quick: ["08:00", "09:00", "10:00", "11:00"] },
                { label: "하루 마무리", value: c.end, onChange: (v) => update("end", v), quick: ["19:00", "20:00", "21:00", "22:00"] },
              ]}
            />
            )}
            {row("meals", "식사·휴식", `점심 ${c.lunch} · 저녁 ${c.dinner}`)}
            {open === "meals" && (<>
            <TimeFields
              items={[
                { label: "점심", value: c.lunch, onChange: (v) => update("lunch", v), quick: ["11:30", "12:00", "12:30", "13:00"] },
                { label: "저녁", value: c.dinner, onChange: (v) => update("dinner", v), quick: ["17:30", "18:00", "18:30", "19:00"] },
                { label: "휴식", value: c.rest, onChange: (v) => update("rest", v), quick: ["14:30", "15:00", "15:30", "16:00"] },
              ]}
            />
            <P>대략 이 시간쯤 식사·휴식 자리를 비워 둬요.</P>
            </>)}
            {row(
              "modes",
              "이동",
              planningModes(c)
                .map((m) => ({ walking: "걷기", transit: "대중교통", driving: "차" })[m])
                .join(" · "),
            )}
            {open === "modes" && (<>
            <P>고른 것 중 더 빠른 방법으로 이동해요. 여러 개 골라도 돼요.</P>
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                marginTop: 4,
                marginBottom: 24,
              }}
            >
              {(
                [
                  { id: "walking", name: "도보" },
                  { id: "transit", name: "대중교통" },
                  { id: "driving", name: "차" },
                ] as const
              ).map((m) => {
                const checked = planningModes(c).includes(m.id);
                return (
                  <Pressable
                    key={m.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`${m.name} 이용`}
                    accessibilityState={{ checked }}
                    onPress={() => {
                      const previous = planningModes(c);
                      if (checked && previous.length === 1) {
                        setError("이동 방식은 하나 이상 선택해 주세요.");
                        setFeedbackKey((v) => v + 1);
                        return;
                      }
                      const modes = checked
                        ? previous.filter((id) => id !== m.id)
                        : [...previous, m.id];
                      setC((p) => ({
                        ...p,
                        modes,
                        mode: modes.length === 1 ? modes[0] : "mixed",
                      }));
                      setError("");
                    }}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: checked ? ui.blue : ui.line,
                      backgroundColor: checked ? ui.lemon : ui.surface,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: checked ? ui.blue : ui.ink,
                        fontSize: 16,
                        fontWeight: "600",
                      }}
                    >
                      {checked ? "✓ " : ""}
                      {m.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            </>)}
            {row("buffer", "장소 사이 여유", `${c.buffer}분`)}
            {open === "buffer" && (<>
            <MinutesField
              label="비워 둘 시간"
              value={c.buffer}
              onChange={(v) => update("buffer", v)}
              quick={[0, 15, 30, 60]}
              min={0}
              max={180}
            />
            <P>장소와 장소 사이에 이동 외로 더 비워 둘 시간이에요.</P>
            </>)}
    </>
  );
  const notesField = (
              <Field
                accessibilityLabel="AI에게 전할 여행 요청"
                value={c.notes}
                onChangeText={(v) => update("notes", v)}
                multiline
                style={{ minHeight: 100 }}
                maxLength={1000}
                placeholder="예: 많이 걷지 않기, 마지막 날 짐 보관, 브런치 꼭 넣기"
              />
  );
  const fixedPart = (
                  [
                    ["stays", "숙소", `${c.stays.length}곳`],
                    ["flights", "항공편", `${c.flights.length}개`],
                    ["fixed", "예약", `${c.fixed.length}개`],
                  ] as const
                ).map(([key, label, value], i, all) => (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={`${label} ${value} 고치기`}
                    onPress={() => {
                      store.savePlanning(tripId, c);
                      router.push({ pathname: "/trip/[tripId]/plan", params: { tripId, focus: key } });
                    }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, borderBottomWidth: i === all.length - 1 ? 0 : 1, borderColor: ui.line }}
                  >
                    <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>{label}</Text>
                    <Text style={{ flex: 1, textAlign: "right", fontSize: 16, color: ui.muted }}>{value}</Text>
                    <Ionicons name="chevron-forward" size={18} color={ui.muted} />
                  </Pressable>
                ));
  const detailSummary = [
    `${c.start}–${c.end}`,
    c.stays.length && `숙소 ${c.stays.length}`,
    c.flights.length && `항공 ${c.flights.length}`,
    c.fixed.length && `예약 ${c.fixed.length}`,
  ].filter(Boolean).join(" · ");
  const box = { backgroundColor: ui.surface, borderWidth: 1, borderColor: ui.line, borderRadius: 14, paddingHorizontal: 16 };
  const sectionTitle = { fontSize: 18, fontWeight: "700" as const, color: ui.ink, marginTop: 24, marginBottom: 10 };
  // Always in reach at the bottom of the screen.
  const makeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || !trip.days.length || !active.length, busy }}
      disabled={busy || !trip.days.length || !active.length}
      onPress={() => void generate()}
      style={({ pressed }) => ({
        minHeight: 54,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        borderRadius: 14,
        backgroundColor: ui.ink,
        opacity: busy || !trip.days.length || !active.length ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name="sparkles-outline" size={20} color={ui.lemon} />
      <Text style={{ fontSize: 18, fontWeight: "700", color: ui.lemon }}>{busy ? "일정을 만들고 있어요" : "AI로 일정 만들기"}</Text>
    </Pressable>
  );
  return (
    <Page resetKey={`form-${step}-${feedbackKey}`} footer={oneScreen ? makeButton : undefined} onTitleGone={oneScreen ? setTitleGone : undefined}>
      {tighterSheet}
      {focus ? (
        <>
          <Label>{cityLabel(trip)}</Label>
          <H>{{ stays: "숙소", flights: "항공편", segments: "도시 구간", fixed: "예약" }[focus]}</H>
        </>
      ) : oneScreen ? (
        <H>AI로 일정 짜기</H>
      ) : (<>
      <Label>
        {step + 1} / 3 ·{" "}
        {["숙소·항공편·예약", "장소 모으기", "하루 리듬과 취향"][step]}
      </Label>
      <H>
        {
          [
            setup ? "항공편과 숙소를 입력할까요?" : "먼저 정해진 시간을 알려주세요",
            "가고 싶은 곳을 모아보세요",
            "어떤 하루를 보내고 싶나요?",
          ][step]
        }
      </H>
      <P>
        {
          [
            setup
              ? "도시를 옮기는 여행이면 도시 구간도 나눠 주세요. 지금 입력하지 않아도 돼요. 나중에 ‘여행 계획’에서 언제든 입력할 수 있어요."
              : "숙소·항공편·예약을 먼저 저장해요. 아직 미정인 항목은 건너뛸 수 있어요.",
            "Instagram에서 가져오거나 직접 저장한 장소 중 이번에 계획할 곳을 골라요.",
            "하루의 속도와 식사, 이동수단과 추가 요청을 간단히 알려주세요.",
          ][step]
        }
      </P>
      </>)}
      {step === 1 && (
        <>
          <View
            style={{
              borderLeftWidth: 2,
              borderColor: ui.ink,
              paddingLeft: 14,
              paddingVertical: 8,
              marginBottom: 20,
            }}
          >
            <Text style={s.title}>
              주소 확인 {offered.length}곳 · 이번 계획에 {active.length}곳
            </Text>
            <P>
              {offered.length - active.length > 0
                ? `저장한 곳 중 ${offered.length - active.length}곳은 아직 선택되지 않았어요.`
                : "선택한 장소를 바탕으로 날짜와 시간을 제안해요. Google에서 실제 거리와 이동 시간을 조회해 반영해요."}
            </P>
            {!!eligible.length && (
              <Action
                title="미배치 장소 모두 선택"
                tone="secondary"
                onPress={() => {
                  setC((prev) => ({
                    ...prev,
                    selectedIds: offered.slice(0, MAX_PLAN_PLACES).map((p) => p.id),
                    knownPlaceIds: eligible.map((p) => p.id),
                  }));
                  setSection("places");
                }}
              />
            )}
          </View>
        </>
      )}
      {!errorAtButton && errorBox}
      {step === 2 && !oneScreen && (
        <P>
          일반 장소는 방문 순서와 도착 시각만 제안해요. 머무는 시간은 자유롭게
          조절하고, 예약·항공편처럼 시간이 정해진 일정만 보호해요.
        </P>
      )}
      {busy && (
        <View
          style={{
            padding: 16,
            backgroundColor: ui.lemon,
            borderRadius: 12,
            marginBottom: 16,
          }}
        >
          <ActivityIndicator />
          <P>
            Google에서 이동 시간을 조회하고 {active.length}곳의 방문 날짜와
            시간을 정하고 있어요. 기존 일정은 그대로 유지해요.
          </P>
          {checkingLegs ? (
            <P>일정을 다 짰어요. 이어지는 장소 사이의 실제 이동 시간을 확인하고 있어요.</P>
          ) : progress && progress.total > 1 && (
            <P>
              장소가 많아 며칠씩 나눠 짜고 있어요 ({Math.min(progress.done + 1, progress.total)}/{progress.total} 구간). 구간마다 30초 정도 걸릴 수 있어요.
            </P>
          )}
          <Action
            title="제안 생성 취소"
            tone="link"
            onPress={() => controller.current?.abort()}
          />
        </View>
      )}
      {!trip.days.length && (
        <Action
          title="먼저 여행 날짜 정하기"
          onPress={() =>
            router.push({
              pathname: "/trip/[tripId]/edit",
              params: { tripId },
            })
          }
        />
      )}
      <View
        pointerEvents={busy ? "none" : "auto"}
        style={{ opacity: busy ? 0.6 : 1 }}
      >
        {oneScreen ? (
          <>
            <View style={box}>
              {periodPart}
              {row(
                "places",
                "장소",
                `${cityTabs.length && cities.length === 1 ? `${cityName(cities[0])} ` : ""}${active.length}곳${c.mustIds.length ? ` · 꼭 갈 곳 ${c.mustIds.filter((id) => active.includes(id)).length}` : ""}`,
                `장소 ${active.length}곳 고르기`,
                true,
              )}
              {placesPart}
            </View>
            <Text style={sectionTitle}>여행 속도</Text>
            {pacePart}
            <Text style={sectionTitle}>추가 요청</Text>
            {notesField}
            <View style={[box, { marginTop: 24 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`세부 조건 ${detailSummary}, ${details ? "접기" : "펼치기"}`}
                accessibilityState={{ expanded: details }}
                onPress={() => setDetails(!details)}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: details ? 56 : 76 }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>세부 조건</Text>
                  {!details && (
                    <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 }}>
                      {detailSummary}
                    </Text>
                  )}
                </View>
                <Ionicons name={details ? "chevron-up" : "chevron-down"} size={20} color={ui.muted} />
              </Pressable>
              {details && (
                <View style={{ borderTopWidth: 1, borderColor: ui.line }}>
                  {detailPart}
                  {fixedPart}
                </View>
              )}
            </View>
          </>
        ) : (
          placesPart
        )}
        {!oneScreen && panel(
          "rhythm",
          "하루의 속도와 식사",
          <>
            {periodPart}
            <Label>여행 속도</Label>
            {pacePart}
            {detailPart}
            {row("notes", "추가 요청", c.notes.trim() ? c.notes.trim() : "없음")}
            {open === "notes" && notesField}
          </>,
        )}
        {panel(
          "segments",
          `도시 구간 ${trip.segments?.length || 1}개`,
          <SegmentEditor trip={trip} />,
        )}
        {panel(
          "stays",
          focus === "stays" ? "" : `숙소 ${c.stays.length}곳`,
          <StaysByCity
            trip={trip}
            conditions={c}
            openFor={focus === "stays" ? focusDate : undefined}
            onSave={(stays) => {
              const next = { ...c, stays };
              const r = saveEntered("stays", next);
              if (!r.ok) return r.message;
              setC(next);
              return "";
            }}
            onToggleNight={(key) => {
              const r = store.toggleSkip(tripId, key);
              if (!r.ok) return setError(r.message);
              setC((p) => ({ ...p, skips: toggleSkip(p.skips, key) }));
            }}
          />,
        )}
        {panel(
          "flights",
          `항공편 ${c.flights.length}개`,
          <>
            <P>
              예약 캡처나 예약 글을 넣으면 항공권으로 저장돼요. 직접 입력할 때는
              ‘이 항공편 저장’을 눌러야 일정 계획에 반영돼요. 아직 예약 전이면
              건너뛰어도 돼요.
            </P>
            <FlightImport
              trip={trip}
              onAdd={(picked) => {
                const result = addFlights(
                  c.flights,
                  picked,
                  new Set(trip.days.map((d) => d.date)),
                  uid,
                );
                const next = { ...c, flights: result.flights };
                const saved = saveEntered("flights", next);
                if (!saved.ok) {
                  setError(saved.message);
                  return;
                }
                setC(next);
                setError("");
                const proposal = proposeSegments(trip, result.flights, () =>
                  `seg-${uid()}`,
                );
                setSegmentProposal(
                  proposal.length &&
                    !sameSegments(proposal, tripSegments(trip)) &&
                    (proposal.length > 1 || !!trip.segments?.length ||
                      proposal[0].city.toLowerCase() !== trip.city.toLowerCase())
                    ? proposal
                    : [],
                );
                setMessage(
                  [
                    `항공편 ${result.added}개를 추가하고 저장했어요.`,
                    result.pending
                      ? `${result.pending}개는 여행 날짜 밖이라 ‘입력 중’으로 두었어요.`
                      : "",
                    result.skipped
                      ? `이미 있는 ${result.skipped}개는 건너뛰었어요.`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" "),
                );
              }}
            />
            {segmentProposal.length > 0 && (
              <View
                style={{
                  borderLeftWidth: 2,
                  borderColor: ui.ink,
                  paddingLeft: 14,
                  paddingVertical: 8,
                  marginBottom: 16,
                }}
              >
                <Text style={s.title}>항공편대로 도시 구간을 나눌까요?</Text>
                <P>{segmentText(segmentProposal)}</P>
                <Action
                  title="이대로 구간 저장"
                  onPress={() => {
                    const r = store.setSegments(tripId, segmentProposal);
                    if (!r.ok) setError(r.message);
                    else {
                      setSegmentProposal([]);
                      setMessage(r.message + " 위 ‘도시 구간’에서 고칠 수 있어요.");
                    }
                  }}
                />
                <Action
                  title="나누지 않기"
                  tone="link"
                  onPress={() => setSegmentProposal([])}
                />
              </View>
            )}
            {c.flights.map((flight, index) => {
              const change = (field: string, value: string) =>
                update(
                  "flights",
                  c.flights.map((f) =>
                    f.id === flight.id
                      ? { ...f, [field]: value, pending: true }
                      : f,
                  ),
                );
              // Puts a flight into the plan: picks the side the planner needs and saves right away.
              const activate = (f: Flight): Flight => ({
                ...f,
                pending: false,
                query: f.kind === "arrival" ? f.toAirport! : f.fromAirport!,
                date: (f.kind === "arrival" ? f.arriveDate : f.departDate) || f.date,
                time: (f.kind === "arrival" ? f.arriveTime : f.departTime) || f.time,
                ...(f.kind === "transfer"
                  ? {
                      arriveDate: f.arriveDate || f.departDate || f.date,
                      arriveTime: f.arriveTime || f.departTime || f.time,
                    }
                  : {}),
              });
              const saveFlights = (flights: Flight[], text: string) => {
                const next = { ...c, flights };
                setC(next);
                setError("");
                const r = saveEntered("flights", next);
                setFlightNote({
                  id: flight.id,
                  text: r.ok ? text : `${r.message} 화면 아래 저장 버튼으로 다시 저장해 주세요.`,
                });
              };
              const outsideTrip = (f: Flight) =>
                !!trip.days.length && !trip.days.some((d) => d.date === f.date);
              if (!flight.pending && !editingFlights.includes(flight.id))
                return (
                  <FlightTicket
                    key={flight.id}
                    flight={flight}
                    note={flightNote?.id === flight.id ? flightNote.text : undefined}
                    onEdit={() => setEditingFlights((l) => [...l, flight.id])}
                    onDelete={() =>
                      saveFlights(
                        c.flights.filter((f) => f.id !== flight.id),
                        "항공편을 삭제했어요.",
                      )
                    }
                    onKind={(kind) => {
                      const changed = activate({ ...flight, kind });
                      saveFlights(
                        c.flights.map((f) => (f.id === flight.id ? changed : f)),
                        `${KIND_LABEL[kind]}(으)로 바꿔 저장했어요.`,
                      );
                    }}
                  />
                );
              return (
                <View key={flight.id} style={{ paddingVertical: 14 }}>
                  <Label>
                    {KIND_LABEL[flight.kind]}{" "}
                    {flight.pending ? "· 입력 중" : "· 계획에 사용"}
                  </Label>
                  <AirportField
                    label={`항공편 ${index + 1} 출발 공항`}
                    value={flight.fromAirport || ""}
                    onChange={(v) => change("fromAirport", v)}
                  />
                  <AirportField
                    label={`항공편 ${index + 1} 도착 공항`}
                    value={flight.toAirport || ""}
                    onChange={(v) => change("toAirport", v)}
                  />
                  <Field
                    accessibilityLabel={`항공편 ${index + 1} 항공사`}
                    placeholder="항공사 (선택)"
                    value={flight.airline || ""}
                    onChangeText={(v) => change("airline", v)}
                    maxLength={80}
                  />
                  <Field
                    accessibilityLabel={`항공편 ${index + 1} 편명`}
                    placeholder="항공편 번호 (선택 · KE2101)"
                    value={flight.number || ""}
                    onChangeText={(v) => change("number", v)}
                    maxLength={20}
                  />
                  <DateField
                    label={`항공편 ${index + 1} 출발 날짜 · 출발지 현지 기준`}
                    value={flight.departDate || flight.date}
                    onChange={(v) => change("departDate", v)}
                  />
                  <TimeFields step={1}
                    items={[{ label: `항공편 ${index + 1} 출발 시각`, value: flight.departTime || flight.time, onChange: (v) => change("departTime", v) }]}
                  />
                  <DateField
                    label={`항공편 ${index + 1} 도착 날짜 · 도착지 현지 기준`}
                    value={flight.arriveDate || flight.date}
                    onChange={(v) => change("arriveDate", v)}
                  />
                  <TimeFields step={1}
                    items={[{ label: `항공편 ${index + 1} 도착 시각`, value: flight.arriveTime || flight.time, onChange: (v) => change("arriveTime", v) }]}
                  />
                  {!flight.fromAirport &&
                    !flight.toAirport &&
                    !!flight.query && (
                      <P>
                        기존 공항: {flight.query}. 수정하려면 출발·도착 공항을
                        입력하세요.
                      </P>
                    )}
                  <Action
                    title="항공편 웹에서 확인 ↗"
                    secondary
                    onPress={() =>
                      Linking.openURL(
                        "https://www.google.com/search?q=" +
                          encodeURIComponent(
                            [
                              flight.airline,
                              flight.number,
                              flight.fromAirport,
                              flight.toAirport,
                              flight.departDate || flight.date,
                              "flight",
                            ]
                              .filter(Boolean)
                              .join(" "),
                          ),
                      ).catch(() => setError("항공편 검색을 열지 못했어요."))
                    }
                  />
                  <P>
                    공항은 앱 안에서 검색해요. 실제 운항편 자동 조회는 아직
                    연결되지 않았어요. 예약 내역을 보고 현지 날짜와 시각을
                    입력해 주세요.
                  </P>
                  <Action
                    title="이 항공편 저장"
                    onPress={() => {
                      if (
                        !flight.fromAirport?.trim() ||
                        !flight.toAirport?.trim()
                      ) {
                        setFlightNote({
                          id: flight.id,
                          text: "출발 공항과 도착 공항을 입력해 주세요. 미정이면 입력 중 상태로 두고 다음으로 넘어갈 수 있어요.",
                        });
                        return;
                      }
                      const used = activate(flight);
                      if (outsideTrip(used)) {
                        setFlightNote({
                          id: flight.id,
                          text: "여행 날짜 밖의 항공편이에요. 날짜를 확인하거나 종류(여행 시작·도시 이동·여행 끝)를 바꿔 주세요.",
                        });
                        return;
                      }
                      setEditingFlights((l) => l.filter((x) => x !== flight.id));
                      saveFlights(
                        c.flights.map((f) => (f.id === flight.id ? used : f)),
                        "계획에 저장했어요. 이제 일정을 짤 때 이 시간은 비워 둬요.",
                      );
                    }}
                  />
                  {flightNote?.id === flight.id && (
                    <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.ink, marginBottom: 8 }}>
                      {flightNote.text}
                    </Text>
                  )}
                  <P>
                    입국·수하물 수령 또는 탑승 준비 시간은 관광 일정과 겹치지
                    않도록 확보해요. 실제 공항 이동 시간은 별도로 고려해요.
                  </P>
                  <Action
                    title={`항공편 ${index + 1} 입력 삭제`}
                    secondary
                    onPress={() =>
                      update(
                        "flights",
                        c.flights.filter((f) => f.id !== flight.id),
                      )
                    }
                  />
                </View>
              );
            })}
            {(["arrival", "transfer", "departure"] as const).map((kind) => (
              <Action
                key={kind}
                title={
                  kind === "arrival"
                    ? "＋ 가는 항공편 추가"
                    : kind === "transfer"
                      ? "＋ 도시 이동 항공편 추가"
                      : "＋ 돌아오는 항공편 추가"
                }
                secondary
                onPress={() =>
                  update("flights", [
                    ...c.flights,
                    {
                      id: uid(),
                      kind,
                      date: kind === "departure" ? trip.end : trip.start,
                      time: "10:00",
                      query: "",
                      buffer: 120,
                      pending: true,
                    },
                  ])
                }
              />
            ))}
          </>,
        )}
        {panel(
          "fixed",
          `예약·고정 일정 ${c.fixed.length}개`,
          <>
            {c.fixed.map((event, index) => {
              const change = (field: string, value: string | number) =>
                update(
                  "fixed",
                  c.fixed.map((f, i) =>
                    i === index ? { ...f, [field]: value } : f,
                  ),
                );
              return (
                <View key={event.id} style={{ paddingVertical: 14 }}>
                  <Field
                    accessibilityLabel={`고정 일정 ${index + 1} 이름`}
                    value={event.name}
                    onChangeText={(v) => change("name", v)}
                    placeholder="예약한 전시 · 식사 · 투어"
                    maxLength={80}
                  />
                  <DateField
                    label={`고정 일정 ${index + 1} 날짜`}
                    value={event.date}
                    onChange={(v) => change("date", v)}
                  />
                  <TimeFields
                    items={[{ label: `고정 일정 ${index + 1} 시각`, value: event.time, onChange: (v) => change("time", v), quick: ["10:00", "12:00", "14:00", "19:00"] }]}
                  />
                  <MinutesField
                    label="걸리는 시간"
                    value={event.duration}
                    onChange={(v) => change("duration", v)}
                    quick={[30, 60, 90, 120]}
                    min={15}
                    max={1080}
                  />
                  <Field
                    accessibilityLabel={`고정 일정 ${index + 1} 주소`}
                    value={event.query}
                    onChangeText={(v) => change("query", v)}
                    placeholder="장소 주소 · 선택"
                    maxLength={300}
                  />
                  <Action
                    title={`고정 일정 ${index + 1} 입력 삭제`}
                    secondary
                    onPress={() =>
                      update(
                        "fixed",
                        c.fixed.filter((_, i) => i !== index),
                      )
                    }
                  />
                </View>
              );
            })}
            <Action
              title="＋ 예약·고정 일정 추가"
              secondary
              onPress={() =>
                update("fixed", [
                  ...c.fixed,
                  {
                    id: uid(),
                    name: "",
                    date: trip.start,
                    time: "14:00",
                    duration: 60,
                    query: "",
                  },
                ])
              }
            />
          </>,
        )}
      </View>
      {step === 2 && !oneScreen && (
        <P>
          선택한 장소·주소·영업시간·여행 조건·기존 일정만 AI에 보내요. 날씨·실제
          이동은 별도 확인이 필요해요. 제안을 검토한 뒤 적용합니다.
        </P>
      )}
      {step === 1 && !active.length && (
        <P>
          제안할 장소가 없어요. ‘새로 넣을 장소’에서 위치가 확인된 곳을
          선택하거나 직접 추가해 주세요.
        </P>
      )}
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={{ fontSize: 16, color: ui.accent, marginVertical: 12 }}
        >
          {message}
        </Text>
      )}
      {errorAtButton && errorBox}
      {focus === "stays" ? (
        <Action title="완료" tone="primary" onPress={() => router.back()} />
      ) : focus ? (
        <Action
          title="저장"
          tone="primary"
          onPress={() => {
            const r =
              focus === "fixed"
                ? store.savePlanningPart(tripId, "fixed", c.fixed.map((f) => ({ ...f, time: tidyClock(f.time) })))
                : focus === "flights"
                  ? store.savePlanningPart(tripId, "flights", c.flights)
                  : store.savePlanning(tripId, c);
            if (!r.ok) return setError(r.message);
            router.back();
          }}
        />
      ) : oneScreen ? null : busy ? (
        <P>제안을 생성하고 있어요. 위에서 취소할 수 있어요.</P>
      ) : (
        <>
          {setup && step === 0 && (
            <>
              <Action
                title="저장하고 여행 시작하기"
                tone="primary"
                onPress={() => {
                  const r = store.savePlanning(tripId, { ...c, wizardStep: 0 });
                  if (!r.ok) return setError(r.message);
                  router.replace({ pathname: "/trip/[tripId]", params: { tripId } });
                }}
              />
              <Action
                title="나중에 입력하기"
                tone="link"
                onPress={() =>
                  router.replace({ pathname: "/trip/[tripId]", params: { tripId } })
                }
              />
            </>
          )}
          {setup && step === 0 ? null : step < 2 ? (
            <Action
              title={
                step === 0
                  ? "저장하고 장소 모으기"
                  : "저장하고 여행 리듬 정하기"
              }
              onPress={nextStep}
            />
          ) : (
            <Action
              title="조건 저장하고 AI 제안받기"
              tone="primary"
              disabled={!trip.days.length || !active.length}
              onPress={() => void generate()}
            />
          )}
          {step > 0 && (
            <Action
              title="이전 단계"
              secondary
              onPress={() => {
                setStep((step - 1) as 0 | 1);
                setError("");
                setMessage("");
              }}
            />
          )}
          {!(setup && step === 0) && <Action
            title="조건만 저장"
            secondary
            onPress={() => {
              setFeedbackKey((v) => v + 1);
              const r = store.savePlanning(tripId, { ...c, wizardStep: step });
              if (r.ok) {
                setError("");
                setMessage(r.message);
              } else setError(r.message);
            }}
          />}
        </>
      )}
      {draft && (
        <Action
          title="저장한 제안 검토"
          secondary
          onPress={() => setReview(true)}
        />
      )}
    </Page>
  );
}

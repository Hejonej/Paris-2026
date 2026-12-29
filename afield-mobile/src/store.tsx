import { recordLeftOut, validLeftOut } from "./leftOut";
import {
  applyReplan,
  validMoveHistory,
  type ReplanProposal,
} from "./replanning";
import { repairTripList } from "./tripRepair";
import { withoutDoubleFlights } from "./flightStep";
import { withoutPlaceholders } from "./mealSlots";
import { placeCity } from "./tripCity";
import { setVisit } from "./visits";
import { applyManualEdit, applyChatDays, editSnapshot } from "./manualEditing";
import type { EditOptions } from "./manualEditing";
import type { Day, Entry, MoveHistory } from "./data";
import { saveJournal, deleteJournal, validJournalEntry } from "./journal";
import { clock,
  savePlanning,
  savePlanningPart,
  defaultConditions,
  applyDraft,
  validConditions,
  validDraft,
  planningSnapshot,
} from "./planner";
import type { PlanningConditions, PlanDraft, PlanningPart } from "./planner";
import { setEntryTag } from "./activities";
import type { ActivityTag } from "./data";
import {
  importPosts,
  confirmCandidates,
  updateImportedPlace,
  addManualCandidate,
  setPlaceNote,
} from "./instagram";
import type { CaptureMedia, InspirationPost } from "./data";
import {
  addCapturePost,
  attachPostCapture,
  applyExtraction,
  validCandidate,
  validSourceFields,
} from "./capture";
import { addPostToTrip } from "./inbox";
import { mergeTrips } from "./backup";
import { connectSaved, type SavedPick } from "./connect";
import type { Flight } from "./planner";
import { setSegments, validSegmentList } from "./segments";
import { setMoveMode, setSkip, type GroundMode } from "./overview";
import { markNotDuplicate, markRevisit, mergePlaces, samePlace } from "./duplicates";
import { mergePostCandidates, undoPostMerge, excludeStop, removeCandidate, restoreCandidate, type RemovedCandidate } from "./candidateEditing";
import { markPostReviewed } from "./inspirationProgress";
import type { TripSegment } from "./data";
import { setEntryLine, bindEntryLocation, setLegMode } from "./routing";
import type { EntryLocation, TravelMode } from "./data";
import { editTrip, validateTripDetails, TripDetails } from "./tripEditing";
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { addCandidate, addToPlan } from "./planning";
import { type WhenPick, insertStop } from "./moveDay";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ExtractedCandidate, Trip, trips, makeDays, places, tripPlaces } from "./data";
type Result = {
  ok: boolean;
  message: string;
  placeIds?: string[];
  candidateId?: string;
};
type Store = {
  applyManualEdit: (
    tripId: string,
    days: Day[],
    snapshot: string,
    options?: EditOptions,
  ) => Result;
  undoManualEdit: (tripId: string) => Result;
  /** Saves a change to the trip's 못 간 곳 (skipped.ts); undefined from `change` means it no longer applies. */
  changeSkipped: (tripId: string, change: (trip: Trip) => Trip | undefined) => Result;
  applyChatDays: (tripId: string, days: Day[], snapshot: string, returned?: Entry[], moved?: MoveHistory) => Result;
  canUndoManualEdit: (tripId: string) => boolean;
  saveJournal: (
    tripId: string,
    input: {
      id?: string;
      date: string;
      entryId: string;
      note: string;
      photoUri?: string;
    },
  ) => Result;
  applyReplan: (
    tripId: string,
    proposal: ReplanProposal,
    selected: string[],
    acceptPending?: boolean,
  ) => Result;
  setVisit: (
    tripId: string,
    date: string,
    entryId: string,
    visited: boolean,
  ) => Result;
  deleteJournal: (tripId: string, recordId: string) => Result;
  trips: Trip[];
  deletedTrips: Trip[];
  deleteTrip: (id: string) => Result;
  deleteTrips: (ids: string[]) => Result;
  restoreTrip: (id: string) => Result;
  savePlanning: (id: string, conditions: PlanningConditions) => Result;
  savePlanningPart: <K extends PlanningPart>(id: string, part: K, value: PlanningConditions[K]) => Result;
  saveDraft: (id: string, draft: PlanDraft) => Result;
  applyDraft: (
    id: string,
    selected: string[],
    acceptUnverifiedTransit?: boolean,
  ) => Result;
  addManualPlace: (
    id: string,
    name: string,
    query: string,
    category: string,
    note?: string,
  ) => Result;
  ready: boolean;
  loadFailed: boolean;
  error: string;
  create: (
    name: string,
    city: string,
    start: string,
    end: string,
    country?: string,
  ) => string;
  /** A trip from a draft (city, dates, stays, flights) in one step: all of it or nothing. */
  startTrip: (draft: TripDetails & { segments?: TripSegment[]; flights?: Flight[] }) => Result & { id?: string };
  /** Takes back a trip just made, only while nothing has been saved in it. */
  discardTrip: (tripId: string) => boolean;
  /** Places saved elsewhere join this trip; undoConnect takes the last connection back. */
  connectSaved: (tripId: string, picks: SavedPick[]) => Result;
  undoConnect: (tripId: string) => Result;
  importInstagram: (tripId: string, posts: InspirationPost[]) => Result;
  addInspirationCandidate: (
    tripId: string,
    postId: string,
    name: string,
  ) => Result;
  confirmInstagram: (
    tripId: string,
    selections: { postId: string; candidateId: string }[],
  ) => Result;
  addCapture: (tripId: string, post: InspirationPost) => Result;
  // Backup: every saved trip (including deleted ones) and an add-only restore.
  exportTrips: () => Trip[];
  restoreTrips: (incoming: Trip[]) => Result & { added?: number; copies?: number };
  // Share inbox / 내 보관함 → trip's 가고 싶은 곳 (needs_confirmation, same as Instagram import).
  importShared: (
    tripId: string,
    post: InspirationPost,
    candidateIds: string[],
  ) => Result;
  applyCaptureExtraction: (
    tripId: string,
    postId: string,
    outcome: Parameters<typeof applyExtraction>[3],
  ) => Result & { added?: number };
  setPlaceNote: (tripId: string, placeId: string, note: string) => Result;
  confirmPlace: (
    tripId: string,
    placeId: string,
    update: {
      name: string;
      query: string;
      address: string;
      googlePlaceId?: string;
      city?: string;
    },
  ) => Result & { mergedInto?: string };
  edit: (tripId: string, details: TripDetails) => Result;
  setSegments: (tripId: string, segments: TripSegment[]) => Result;
  toggleSkip: (tripId: string, key: string) => Result;
  setMoveMode: (tripId: string, key: string, mode: GroundMode | undefined) => Result;
  removeCandidate: (tripId: string, placeId: string) => Result & { removed?: RemovedCandidate };
  restoreCandidate: (removed: RemovedCandidate) => Result;
  /** 이번 여행에서 제외; undoManualEdit puts the stop and its place back. */
  excludeStop: (tripId: string, date: string, entryId: string) => Result;
  mergePostCandidates: (tripId: string, postId: string, keepId: string, ids: string[]) => Result;
  undoPostMerge: (tripId: string, postId: string, before: ExtractedCandidate[]) => Result;
  mergePlaces: (tripId: string, keepId: string, dropId: string) => Result;
  markNotDuplicate: (tripId: string, a: string, b: string) => Result;
  markRevisit: (tripId: string, placeId: string, when?: string) => Result & { id?: string };
  markPostReviewed: (tripId: string, postId: string, how: "skipped" | "saved" | undefined) => Result;
  attachPostCapture: (
    tripId: string,
    postId: string,
    picked: { kind: "screenshots" | "screen_recording"; media: CaptureMedia[]; videoDurationMs?: number },
  ) => Result & { post?: InspirationPost };
  setTag: (
    tripId: string,
    date: string,
    entryId: string,
    tag: ActivityTag,
    customTag?: string,
  ) => Result;
  setEntryLine: (tripId: string, date: string, entryId: string, line: string) => Result;
  bindLocation: (
    tripId: string,
    date: string,
    entryId: string,
    location: EntryLocation,
  ) => Result;
  setMode: (
    tripId: string,
    date: string,
    fromId: string,
    toId: string,
    mode: TravelMode,
  ) => Result;
  saveCandidate: (tripId: string, placeId: string) => Result;
  place: (
    tripId: string,
    placeId: string,
    name: string,
    date: string,
    /** HH:MM, or a part of the day and the stop it follows. */
    when: string | WhenPick,
  ) => Result;
};

// Shape check for the saved trips list. Also used to validate a backup before restoring it.
export function validTripList(parsed: any): parsed is Trip[] {
  return !(
            !Array.isArray(parsed) ||
            !parsed.every(
              (t) =>
                typeof t.id === "string" &&
                typeof t.name === "string" &&
                typeof t.city === "string" &&
                (t.replanHistory === undefined ||
                  (Array.isArray(t.replanHistory) &&
                    t.replanHistory.length <= 100 &&
                    t.replanHistory.every(validMoveHistory))) &&
                (t.journal === undefined ||
                  (Array.isArray(t.journal) &&
                    t.journal.every(validJournalEntry))) &&
                (t.notDuplicates === undefined ||
                  (Array.isArray(t.notDuplicates) &&
                    t.notDuplicates.every((k: unknown) => typeof k === "string" && k.length <= 400))) &&
                (t.coverUri === undefined ||
                  (typeof t.coverUri === "string" &&
                    (t.coverUri === "" || /^file:\/\//.test(t.coverUri)))) &&
                (t.planning === undefined || validConditions(t.planning)) &&
                (t.planDraft === undefined || validDraft(t.planDraft)) &&
                (t.leftOut === undefined || validLeftOut(t.leftOut)) &&
                (t.deletedAt === undefined ||
                  typeof t.deletedAt === "string") &&
                typeof t.start === "string" &&
                typeof t.end === "string" &&
                (t.country === undefined || typeof t.country === "string") &&
                (t.segments === undefined || validSegmentList(t.segments)) &&
                (t.inspirations === undefined ||
                  (Array.isArray(t.inspirations) &&
                    t.inspirations.every(
                      (p: any) =>
                        p &&
                        typeof p.id === "string" &&
                        typeof p.name === "string" &&
                        typeof p.url === "string" &&
                        typeof p.caption === "string" &&
                        typeof p.category === "string" &&
                        typeof p.collection === "string" &&
                        typeof p.owner === "string" &&
                        typeof p.username === "string" &&
                        validSourceFields(p) &&
                        (p.reviewed === undefined || p.reviewed === "skipped" || p.reviewed === "saved") &&
                        Array.isArray(p.candidates) &&
                        p.candidates.every(validCandidate),
                    ))) &&
                (t.importedPlaces === undefined ||
                  (Array.isArray(t.importedPlaces) &&
                    t.importedPlaces.every(
                      (p: any) =>
                        p &&
                        typeof p.id === "string" &&
                        typeof p.name === "string" &&
                        typeof p.query === "string" &&
                        typeof p.image === "string" &&
                        typeof p.area === "string" &&
                        typeof p.category === "string" &&
                        typeof p.description === "string" &&
                        ["needs_confirmation", "confirmed"].includes(
                          p.matchStatus,
                        ) &&
                        (p.city === undefined || typeof p.city === "string") &&
                        (p.note === undefined ||
                          (typeof p.note === "string" && p.note.length <= 1000)) &&
                        Array.isArray(p.sourcePostIds) &&
                        p.sourcePostIds.every(
                          (id: any) => typeof id === "string",
                        ),
                    ))) &&
                Array.isArray(t.candidates) &&
                t.candidates.every((x: unknown) => typeof x === "string") &&
                Array.isArray(t.days) &&
                t.days.every(
                  (d: any) =>
                    typeof d.date === "string" &&
                    (d.travelModes === undefined ||
                      (d.travelModes &&
                        typeof d.travelModes === "object" &&
                        !Array.isArray(d.travelModes) &&
                        Object.values(d.travelModes).every((m) =>
                          ["walking", "transit", "driving"].includes(String(m)),
                        ))) &&
                    Array.isArray(d.items) &&
                    d.items.every(
                      (x: any) =>
                        typeof x.id === "string" &&
                        typeof x.name === "string" &&
                        typeof x.time === "string" &&
                        (x.visitedOn === undefined ||
                          (typeof x.visitedOn === "string" &&
                            x.visitedOn === d.date)) &&
                        (x.origin === undefined || x.origin === "ai") &&
                        (x.anchorKey === undefined ||
                          typeof x.anchorKey === "string") &&
                        (x.durationMinutes === undefined ||
                          (Number.isInteger(x.durationMinutes) &&
                            x.durationMinutes > 0 &&
                            x.durationMinutes <= 1440)) &&
                        (x.note === undefined || typeof x.note === "string") &&
                        (x.customTag === undefined ||
                          (typeof x.customTag === "string" &&
                            x.customTag.trim().length > 0 &&
                            x.customTag.length <= 20)) &&
                        (x.tag === undefined ||
                          [
                            "shopping",
                            "sightseeing",
                            "meal",
                            "cafe",
                            "stay",
                            "transport",
                            "other",
                          ].includes(x.tag)) &&
                        (x.location === undefined ||
                          (x.location &&
                            typeof x.location.label === "string" &&
                            typeof x.location.query === "string" &&
                            typeof x.location.description === "string" &&
                            (x.location.placeId === undefined ||
                              typeof x.location.placeId === "string"))),
                    ),
                ),
            )
  );
}
const savedState = (t: Trip) => JSON.stringify([t.candidates, t.importedPlaces, t.inspirations, t.days]);
const Context = createContext<Store | null>(null);
const KEY = "afield:sprint2:trips:v1";
export function TripProvider({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<Trip[]>(trips);
  const current = useRef(list);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const editUndo = useRef<
    Record<
      string,
      {
        before: Day[];
        beforeHistory?: Trip["replanHistory"];
        beforePlanning?: Trip["planning"];
        beforeCandidates?: Pick<Trip, "candidates" | "importedPlaces"> & Partial<Pick<Trip, "inspirations">>;
        after: string;
      }
    >
  >({});
  const connectUndo = useRef<Record<string, { before: Pick<Trip, "candidates" | "importedPlaces" | "inspirations">; after: string }>>({});
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const parsed: unknown = repairTripList(JSON.parse(raw));
          if (!validTripList(parsed))
            throw Error("invalid");
          // Old empty 점심·저녁·휴식 rows (no place) are replaced by meal slots.
          const clean = parsed.map((t) => withoutDoubleFlights(withoutPlaceholders(t)));
          current.current = clean;
          setList(clean);
        }
      })
      .catch(() => {
        setLoadFailed(true);
        setError(
          "저장된 여행을 불러오지 못했어요. 기존 데이터를 보호하기 위해 변경을 멈췄어요. 앱을 완전히 닫았다가 다시 열어 주세요.",
        );
      })
      .finally(() => setReady(true));
  }, []);
  function update(next: Trip[]) {
    next = repairTripList(next);
    current.current = next;
    setList(next);
    queue.current = queue.current
      .then(() => AsyncStorage.setItem(KEY, JSON.stringify(next)))
      .then(() => setError(""))
      .catch(() =>
        setError(
          "기기에 저장하지 못했어요. 현재 화면의 변경은 앱을 닫으면 사라질 수 있어요.",
        ),
      );
  }
  function trash(ids: string[]): Result {
    const selected = new Set(ids);
    if (
      !selected.size ||
      [...selected].some(
        (id) => !current.current.some((t) => t.id === id && !t.deletedAt),
      )
    )
      return { ok: false, message: "삭제할 여행을 다시 선택해 주세요." };
    const deletedAt = new Date().toISOString();
    update(
      current.current.map((t) =>
        selected.has(t.id) ? { ...t, deletedAt } : t,
      ),
    );
    return {
      ok: true,
      message: `${selected.size}개 여행을 삭제했어요. ‘삭제한 여행’에서 복원할 수 있어요.`,
    };
  }
  const value: Store = {
    applyReplan: (id, proposal, selected, acceptPending) => {
      const before = current.current.find((t) => t.id === id);
      const r = applyReplan(
        current.current,
        id,
        proposal,
        selected,
        acceptPending,
      );
      if (r.ok && before) {
        editUndo.current[id] = {
          before: before.days,
          beforeHistory: before.replanHistory,
          after: editSnapshot(r.trips.find((t) => t.id === id)!),
        };
        update(r.trips);
      }
      return { ok: r.ok, message: r.message };
    },
    canUndoManualEdit: (id) => !!editUndo.current[id],
    applyManualEdit: (id, days, snapshot, options) => {
      const before = current.current.find((t) => t.id === id);
      const result = applyManualEdit(current.current, id, days, snapshot, options);
      if (result.ok && before) {
        editUndo.current[id] = {
          before: before.days,
          beforeHistory: before.replanHistory,
          beforePlanning: before.planning,
          after: editSnapshot(result.trips.find((t) => t.id === id)!),
        };
        update(result.trips);
      }
      return { ok: result.ok, message: result.message };
    },
    applyChatDays: (id, days, snapshot, returned, moved) => {
      const before = current.current.find((t) => t.id === id);
      const result = applyChatDays(current.current, id, days, snapshot, returned, moved);
      if (result.ok && before) {
        editUndo.current[id] = {
          before: before.days,
          beforeHistory: before.replanHistory,
          ...(returned?.length
            ? { beforeCandidates: { candidates: before.candidates, importedPlaces: before.importedPlaces } }
            : {}),
          after: editSnapshot(result.trips.find((t) => t.id === id)!),
        };
        update(result.trips);
      }
      return { ok: result.ok, message: result.message };
    },
    changeSkipped: (id, change) => {
      const trip = current.current.find((t) => t.id === id && !t.deletedAt);
      const next = trip && change(trip);
      if (!next) return { ok: false, message: "그사이 일정이 바뀌었어요. 다시 눌러 주세요." };
      update(current.current.map((t) => (t.id === id ? next : t)));
      return { ok: true, message: "" };
    },
    undoManualEdit: (id) => {
      const undo = editUndo.current[id],
        trip = current.current.find((t) => t.id === id);
      if (!undo || !trip || editSnapshot(trip) !== undo.after)
        return {
          ok: false,
          message: "그 뒤에 일정이 변경돼 이전 편집을 덮어쓸 수 없어요.",
        };
      update(
        current.current.map((t) =>
          t.id === id
            ? {
                ...t,
                days: undo.before,
                replanHistory: undo.beforeHistory,
                ...(undo.beforePlanning ? { planning: undo.beforePlanning } : {}),
                ...(undo.beforeCandidates || {}),
                planDraft: undefined,
              }
            : t,
        ),
      );
      delete editUndo.current[id];
      return { ok: true, message: "수동 편집을 되돌렸어요." };
    },
    setVisit: (tripId, date, entryId, visited) => {
      const r = setVisit(current.current, tripId, date, entryId, visited);
      if (r.ok) update(r.trips);
      return { ok: r.ok, message: r.message };
    },
    saveJournal: (tripId, input) => {
      const r = saveJournal(current.current, tripId, input);
      if (r.ok) update(r.trips);
      return { ok: r.ok, message: r.message };
    },
    deleteJournal: (tripId, recordId) => {
      const r = deleteJournal(current.current, tripId, recordId);
      if (r.ok) update(r.trips);
      return { ok: r.ok, message: r.message };
    },
    trips: list.filter((t) => !t.deletedAt),
    deletedTrips: list.filter((t) => !!t.deletedAt),
    deleteTrip: (id) => trash([id]),
    deleteTrips: trash,
    restoreTrip: (id) => {
      if (!current.current.some((t) => t.id === id && t.deletedAt))
        return { ok: false, message: "복원할 여행을 찾을 수 없어요." };
      update(
        current.current.map((t) =>
          t.id === id ? { ...t, deletedAt: undefined } : t,
        ),
      );
      return { ok: true, message: "여행을 복원했어요." };
    },
    savePlanning: (id, c) => {
      const r = savePlanning(current.current, id, c);
      if (r.ok) update(r.trips);
      return { ok: r.ok, message: r.message };
    },
    savePlanningPart: (id, part, value) => {
      const r = savePlanningPart(current.current, id, part, value);
      if (r.ok) update(r.trips);
      return { ok: r.ok, message: r.message };
    },
    saveDraft: (id, draft) => {
      const t = current.current.find((t) => t.id === id && !t.deletedAt);
      if (
        !t ||
        !validDraft(draft) ||
        planningSnapshot(t) !== draft.baseSnapshot
      )
        return {
          ok: false,
          message:
            "일정이나 조건이 바뀌었어요. 최신 조건으로 다시 제안받아 주세요.",
        };
      update(
        current.current.map((t) =>
          t.id === id ? { ...t, planDraft: draft } : t,
        ),
      );
      return { ok: true, message: "검토할 제안을 저장했어요." };
    },
    applyDraft: (id, selected, acceptUnverifiedTransit = false) => {
      const r = applyDraft(
        current.current,
        id,
        selected,
        acceptUnverifiedTransit,
      );
      const before = current.current.find((t) => t.id === id);
      if (r.ok) update(r.trips.map((t) => (t.id === id && before ? recordLeftOut(before, t, selected) : t)));
      return { ok: r.ok, message: r.message };
    },
    addManualPlace: (id, name, query, category, note) => {
      const t = current.current.find((t) => t.id === id && !t.deletedAt);
      if (
        !t ||
        name.trim().length < 2 ||
        name.trim().length > 80 ||
        !query.trim() ||
        query.length > 300 ||
        category.length > 40
      )
        return {
          ok: false,
          message: "장소 이름과 확인한 주소를 입력해 주세요.",
        };
      if (
        tripPlaces(t).some(
          (p) =>
            t.candidates.includes(p.id) &&
            p.name.trim().toLowerCase() === name.trim().toLowerCase(),
        )
      )
        return {
          ok: false,
          message: "이미 저장한 이름이에요. 저장한 장소에서 확인해 주세요.",
        };
      const placeId = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      update(
        current.current.map((t) =>
          t.id === id
            ? {
                ...t,
                candidates: [...t.candidates, placeId],
                importedPlaces: [
                  ...(t.importedPlaces || []),
                  {
                    id: placeId,
                    name: name.trim(),
                    query: query.trim(),
                    address: query.trim(),
                    category,
                    // The city its address names (Fitzroy VIC → Melbourne), not always the first one.
                    area: placeCity(t, { address: query }) || t.city,
                    description: "직접 입력하고 위치를 확인한 장소",
                    ...(note?.trim() ? { note: note.trim().slice(0, 500) } : {}),
                    image: "",
                    sourcePostIds: [],
                    matchStatus: "confirmed",
                  },
                ],
              }
            : t,
        ),
      );
      return { ok: true, message: "장소를 저장했어요.", placeIds: [placeId] };
    },
    ready,
    loadFailed,
    error,
    create: (name, city, start, end, country) => {
      const id =
        "trip-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      update([
        ...current.current,
        {
          id,
          name,
          city,
          country,
          start,
          end,
          days: makeDays(start, end),
          candidates: [],
        },
      ]);
      return id;
    },
    startTrip: ({ segments, flights, ...details }) => {
      const error = validateTripDetails(details);
      if (error) return { ok: false, message: error };
      const id = "trip-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      let next: Trip[] = [
        ...current.current,
        {
          ...details,
          id,
          name: details.name.trim(),
          city: details.city.trim(),
          days: makeDays(details.start, details.end),
          candidates: [],
        },
      ];
      if (segments && segments.length > 1) {
        const r = setSegments(next, id, segments);
        if (!r.ok) return { ok: false, message: r.message };
        next = r.trips;
      }
      if (flights?.length) {
        const r = savePlanningPart(next, id, "flights", flights);
        if (!r.ok) return { ok: false, message: r.message };
        next = r.trips;
      }
      update(next);
      return { ok: true, id, message: "여행을 만들었어요." };
    },
    discardTrip: (id) => {
      const trip = current.current.find((t) => t.id === id);
      const used =
        !trip ||
        trip.candidates.length ||
        trip.importedPlaces?.length ||
        trip.inspirations?.length ||
        trip.journal?.length ||
        trip.planning ||
        trip.days.some((d) => d.items.length);
      if (used) return false;
      update(current.current.filter((t) => t.id !== id));
      return true;
    },
    connectSaved: (id, picks) => {
      const before = current.current.find((t) => t.id === id);
      const r = connectSaved(current.current, id, picks);
      if (r.ok && before) {
        update(r.trips);
        connectUndo.current[id] = {
          before: { candidates: before.candidates, importedPlaces: before.importedPlaces, inspirations: before.inspirations },
          after: savedState(current.current.find((t) => t.id === id)!),
        };
      }
      return { ok: r.ok, message: r.message };
    },
    undoConnect: (id) => {
      const undo = connectUndo.current[id];
      const trip = current.current.find((t) => t.id === id);
      // Anything saved or planned since then would be lost, so the connection stays.
      if (!undo || !trip || savedState(trip) !== undo.after)
        return { ok: false, message: "그 뒤에 바뀐 내용이 있어 되돌리지 않았어요. 장소는 가고 싶은 곳에서 뺄 수 있어요." };
      delete connectUndo.current[id];
      update(current.current.map((t) => (t.id === id ? { ...t, ...undo.before } : t)));
      return { ok: true, message: "연결을 되돌렸어요." };
    },
    importInstagram: (id, posts) => {
      const result = importPosts(current.current, id, posts);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    addInspirationCandidate: (id, postId, name) => {
      const result = addManualCandidate(current.current, id, postId, name);
      if (result.ok) update(result.trips);
      return {
        ok: result.ok,
        message: result.message,
        candidateId: "candidateId" in result ? result.candidateId : undefined,
      };
    },
    confirmInstagram: (id, selections) => {
      const result = confirmCandidates(current.current, id, selections);
      if (result.ok) update(result.trips);
      return {
        ok: result.ok,
        message: result.message,
        placeIds: "placeIds" in result ? result.placeIds : undefined,
      };
    },
    addCapture: (id, post) => {
      const result = addCapturePost(current.current, id, post);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    exportTrips: () => current.current,
    restoreTrips: (incoming) => {
      if (loadFailed || !validTripList(incoming))
        return { ok: false, message: "백업을 복원할 수 없어요." };
      const r = mergeTrips(
        current.current,
        incoming,
        new Date().toISOString().slice(0, 10).replace(/-/g, ""),
      );
      if (r.added || r.copies) update(r.trips);
      return {
        ok: true,
        added: r.added,
        copies: r.copies,
        message:
          r.added || r.copies
            ? `여행 ${r.added + r.copies}개를 가져왔어요.${r.copies ? ` 이 기기에도 같은 여행이 있어 ${r.copies}개는 ‘(백업)’ 사본으로 더했어요.` : ""}`
            : "가져올 새 여행이 없어요. 이미 같은 내용이 있어요.",
      };
    },
    importShared: (id, post, candidateIds) => {
      if (loadFailed)
        return { ok: false, message: "여행 데이터를 불러오지 못해 저장을 멈췄어요." };
      const result = addPostToTrip(current.current, id, post, candidateIds);
      if (result.ok && result.trips !== current.current) update(result.trips);
      return { ok: result.ok, message: result.message, placeIds: result.placeIds };
    },
    applyCaptureExtraction: (id, postId, outcome) => {
      const result = applyExtraction(current.current, id, postId, outcome);
      if (result.trips !== current.current) update(result.trips);
      return { ok: result.ok, message: result.message, added: result.added };
    },
    setPlaceNote: (id, p, note) => {
      const result = setPlaceNote(current.current, id, p, note);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    confirmPlace: (id, p, details) => {
      const result = updateImportedPlace(current.current, id, p, details);
      if (!result.ok) return { ok: false, message: result.message };
      // Already saved under another name: keep that one and add this one's memo and sources to it.
      const trip = result.trips.find((t) => t.id === id);
      const mine = trip?.importedPlaces?.find((x) => x.id === p);
      const twin =
        mine && !mine.revisitOf
          ? trip!.importedPlaces!.find(
              (x) => x.id !== p && !x.revisitOf && trip!.candidates.includes(x.id) && samePlace(x, mine),
            )
          : undefined;
      if (twin) {
        const merged = mergePlaces(result.trips, id, twin.id, p);
        if (merged.ok) {
          update(merged.trips);
          return { ok: true, message: `이미 저장된 ‘${twin.name}’과 같은 곳이라 메모와 출처만 덧붙였어요.`, mergedInto: twin.id };
        }
      }
      update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    edit: (id, details) => {
      const result = editTrip(current.current, id, details);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    setSegments: (id, segments) => {
      const result = setSegments(current.current, id, segments);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    attachPostCapture: (id, postId, picked) => {
      const result = attachPostCapture(current.current, id, postId, picked, new Date().toISOString());
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message, post: result.post };
    },
    markPostReviewed: (id, postId, how) => {
      const result = markPostReviewed(current.current, id, postId, how);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    mergePlaces: (id, keepId, dropId) => {
      const result = mergePlaces(current.current, id, keepId, dropId);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    markNotDuplicate: (id, a, b) => {
      const result = markNotDuplicate(current.current, id, a, b);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    markRevisit: (id, placeId, when) => {
      const result = markRevisit(current.current, id, placeId, when);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message, id: result.id };
    },
    mergePostCandidates: (id, postId, keepId, ids) => {
      const result = mergePostCandidates(current.current, id, postId, keepId, ids);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    undoPostMerge: (id, postId, before) => {
      const result = undoPostMerge(current.current, id, postId, before);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    removeCandidate: (id, placeId) => {
      const result = removeCandidate(current.current, id, placeId);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message, removed: result.removed };
    },
    excludeStop: (id, date, entryId) => {
      const before = current.current.find((t) => t.id === id);
      const result = excludeStop(current.current, id, date, entryId);
      if (result.ok && before) {
        editUndo.current[id] = {
          before: before.days,
          beforeHistory: before.replanHistory,
          beforePlanning: before.planning,
          beforeCandidates: { candidates: before.candidates, importedPlaces: before.importedPlaces, inspirations: before.inspirations },
          after: editSnapshot(result.trips.find((t) => t.id === id)!),
        };
        update(result.trips);
      }
      return { ok: result.ok, message: result.message };
    },
    restoreCandidate: (removed) => {
      const result = restoreCandidate(current.current, removed);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    setMoveMode: (id, key, mode) => {
      const result = setMoveMode(current.current, id, key, mode, defaultConditions);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    toggleSkip: (id, key) => {
      const result = setSkip(current.current, id, key, defaultConditions);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    setTag: (id, date, entryId, tag, customTag) => {
      const result = setEntryTag(
        current.current,
        id,
        date,
        entryId,
        tag,
        customTag,
      );
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    setEntryLine: (id, date, entryId, line) => {
      const result = setEntryLine(current.current, id, date, entryId, line);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    bindLocation: (id, date, entryId, location) => {
      const result = bindEntryLocation(
        current.current,
        id,
        date,
        entryId,
        location,
      );
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    setMode: (id, date, fromId, toId, mode) => {
      const result = setLegMode(current.current, id, date, fromId, toId, mode);
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
    saveCandidate: (id, p) => {
      if (!current.current.some((t) => t.id === id))
        return {
          ok: false,
          message:
            "여행 정보를 찾을 수 없어요. 여행 목록에서 다시 열어 주세요.",
        };
      if (
        !tripPlaces(current.current.find((t) => t.id === id)).some(
          (place) => place.id === p,
        )
      )
        return { ok: false, message: "저장할 장소 정보를 찾을 수 없어요." };
      update(addCandidate(current.current, id, p));
      return {
        ok: true,
        message:
          "가고 싶은 곳에 저장했어요. 하단 ‘가고 싶은 곳’에서 볼 수 있어요. 일정 추가는 별도로 선택해 주세요.",
      };
    },
    place: (id, p, name, date, when) => {
      const trip = current.current.find((t) => t.id === id);
      const target = tripPlaces(trip).find((place) => place.id === p);
      if (!target) return { ok: false, message: "장소를 찾을 수 없어요." };
      if ("matchStatus" in target && target.matchStatus !== "confirmed")
        return { ok: false, message: "실제 장소 위치를 먼저 확인해 주세요." };
      const old = trip?.days.find((d) => d.date === date)?.items || [];
      // With a part of the day the order decides; any free minute will do until the stop is put there.
      const free = Array.from({ length: old.length + 1 }, (_, i) => clock(12 * 60 + i)).find((t) => !old.some((e) => e.time === t))!;
      const result = addToPlan(current.current, id, p, target.name, date, typeof when === "string" ? when : free);
      if (result.ok && "matchStatus" in target) {
        result.trips = result.trips.map((t) =>
          t.id === id
            ? {
                ...t,
                days: t.days.map((d) =>
                  d.date === date
                    ? {
                        ...d,
                        items: d.items.map((e) =>
                          e.placeId === p && !old.some((x) => x.id === e.id)
                            ? {
                                ...e,
                                location: {
                                  label: target.name,
                                  query: target.query,
                                  description: target.description,
                                  placeId: p,
                                },
                              }
                            : e,
                        ),
                      }
                    : d,
                ),
              }
            : t,
        );
      }
      if (result.ok && typeof when !== "string") {
        const added = result.trips.find((t) => t.id === id)?.days.find((d) => d.date === date)?.items.find((e) => !old.some((x) => x.id === e.id));
        const days = trip && added && insertStop(trip, date, added, when);
        if (!days) return { ok: false, message: "이 자리에는 넣지 못했어요. 다른 때를 골라 주세요." };
        result.trips = result.trips.map((t) => (t.id === id ? { ...t, days } : t));
      }
      if (result.ok) update(result.trips);
      return { ok: result.ok, message: result.message };
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useTrips() {
  const value = useContext(Context);
  if (!value) throw Error("Missing TripProvider");
  return value;
}

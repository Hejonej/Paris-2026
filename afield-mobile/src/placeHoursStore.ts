import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Trip } from "./data";
import { withHours, type HoursById } from "./openHours";
import { cityOfPlace, datesMatchCity } from "./planBatches";
import { localToday, planPlaces } from "./planner";
import { PLACE_HOURS_KEY, createPlaceHours } from "./placeHours";
import { photoTarget } from "./placePhotos";
import { byPriority } from "./recommended";
import { chatHoursPlaces } from "./chatHours";

const HOURS_URL = "https://afield-claude-ai.luckyjungheywon.workers.dev/hours";
const PLAN_WAIT_MS = 25000;
export const hours = createPlaceHours({
  ask: async (body, signal) => {
    const r = await fetch(HOURS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!r.ok) throw Error("hours " + r.status);
    return r.json();
  },
  read: () => AsyncStorage.getItem(PLACE_HOURS_KEY),
  write: (raw) => AsyncStorage.setItem(PLACE_HOURS_KEY, raw),
});

/** For a place whose address is confirmed. */
export const hoursTarget = (p: { name: string; query: string; address?: string; googlePlaceId?: string }) =>
  photoTarget({ ...p, address: p.address || p.query }, true);

/**
 * The trip with the hours of the places about to be planned. Never fails and never waits long:
 * a place whose hours do not arrive is planned as before, and the plan says so.
 */
export async function withPlanHours(trip: Trip, signal?: AbortSignal): Promise<Trip> {
  const c = trip.planning;
  if (!c) return trip;
  const used = new Set(trip.days.flatMap((d) => d.items.map((e) => e.placeId || e.location?.placeId)));
  const dates = trip.days
    .map((d) => d.date)
    .filter((d) => d >= localToday() && d >= (c.rangeStart || trip.start) && d <= (c.rangeEnd || trip.end));
  const priority = byPriority(trip);
  const targets = planPlaces(trip)
    .filter((p) => c.selectedIds.includes(p.id) && !used.has(p.id) && datesMatchCity(trip, dates, cityOfPlace(trip, p.id)))
    .sort((a, b) => priority(a.id, b.id))
    .flatMap((p) => {
      const t = hoursTarget(p);
      return t ? [{ id: p.id, t }] : [];
    });
  if (!targets.length) return trip;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    hours.plan(targets.map((x) => x.t)),
    new Promise<void>((done) => {
      timer = setTimeout(done, PLAN_WAIT_MS);
      signal?.addEventListener("abort", () => done());
    }),
  ]).catch(() => undefined);
  clearTimeout(timer);
  const found: HoursById = {};
  for (const { id, t } of targets) {
    const h = hours.get(t);
    if (h && typeof h === "object") found[id] = h;
  }
  return withHours(trip, found);
}

/**
 * The trip with the hours the itinerary chat needs: the stops already planned on the days ahead and,
 * only when the message is about putting a place in (chatHoursPlaces), the saved places it could be.
 * Waits at most a few seconds; what does not arrive is left out.
 */
export async function withChatHours(trip: Trip, focusDate?: string, signal?: AbortSignal, message = ""): Promise<Trip> {
  const today = localToday();
  const dates = trip.days.map((d) => d.date).filter((d) => d >= today).slice(0, 7);
  if (focusDate && !dates.includes(focusDate)) dates.unshift(focusDate);
  if (!dates.length) return trip;
  const priority = byPriority(trip);
  const saved = planPlaces(trip)
    .filter((p) => trip.candidates.includes(p.id) && datesMatchCity(trip, dates, cityOfPlace(trip, p.id)))
    .sort((a, b) => priority(a.id, b.id));
  const asked = chatHoursPlaces(message, saved);
  // The stops already on those days too, so a move to another day can be checked against that day's hours.
  const known = new Map(planPlaces(trip).map((p) => [p.id, p]));
  const onDays = trip.days
    .filter((d) => dates.includes(d.date))
    // The day being looked at first, in case there are more stops than the limit below.
    .sort((a, b) => Number(b.date === focusDate) - Number(a.date === focusDate))
    .flatMap((d) => d.items)
    .flatMap((e) => {
      const id = e.placeId || e.location?.placeId;
      if (!id || asked.some((p) => p.id === id)) return [];
      const p = known.get(id);
      const t = p ? hoursTarget(p) : e.location?.query ? hoursTarget({ name: e.name, query: e.location.query }) : undefined;
      return t ? [{ id, t }] : [];
    })
    .slice(0, 30);
  const targets = [
    ...onDays,
    ...asked.flatMap((p) => {
      const t = hoursTarget(p);
      return t ? [{ id: p.id, t }] : [];
    }),
  ].filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (targets.length) await Promise.race([
    hours.plan(targets.map((x) => x.t)),
    new Promise<void>((done) => {
      timer = setTimeout(done, 8000);
      signal?.addEventListener("abort", () => done());
    }),
  ]).catch(() => undefined);
  clearTimeout(timer);
  const found: HoursById = {};
  // Hours that are already here cost nothing, so the other saved places get theirs too.
  const here = saved.flatMap((p) => {
    const t = hoursTarget(p);
    return t ? [{ id: p.id, t }] : [];
  });
  for (const { id, t } of [...targets, ...here]) {
    const h = hours.get(t);
    if (h && typeof h === "object") found[id] = h;
  }
  return withHours(trip, found);
}

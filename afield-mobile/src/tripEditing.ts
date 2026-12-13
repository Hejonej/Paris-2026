import { makeDays } from "./data";
import type { Trip } from "./data";
export type TripDetails = Pick<
  Trip,
  "name" | "city" | "start" | "end" | "country" | "coverUri"
>;
export const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
export function validateTripDetails(details: TripDetails): string {
  if (details.coverUri !== undefined && (typeof details.coverUri !== "string" || details.coverUri.length > 2000 || (details.coverUri !== "" && !/^file:\/\//.test(details.coverUri))))
    return "대표 사진을 다시 선택해 주세요.";
  if (!details.name.trim() || !details.city.trim())
    return "여행 이름과 도시를 입력해 주세요.";
  if (details.name.trim().length > 60 || details.city.trim().length > 60)
    return "이름과 도시는 60자 이내로 입력해 주세요.";
  if (
    (details.start || details.end) &&
    (!validDate(details.start) ||
      !validDate(details.end) ||
      !makeDays(details.start, details.end).length)
  )
    return "시작일과 종료일을 올바르게 선택해 주세요. 종료일은 시작일보다 빠를 수 없어요.";
  return "";
}
export function editTrip(
  trips: Trip[],
  id: string,
  details: TripDetails,
): { trips: Trip[]; ok: boolean; message: string } {
  const fail = (message: string) => ({ trips, ok: false, message });
  const trip = trips.find((t) => t.id === id);
  if (!trip) return fail("여행 정보를 찾을 수 없어요.");
  const error = validateTripDetails(details);
  if (error) return fail(error);
  const days = makeDays(details.start, details.end);
  const dates = new Set(days.map((d) => d.date));
  const excluded = trip.days.filter(
    (d) => d.items.length && !dates.has(d.date),
  );
  if (excluded.length)
    return fail(
      `${excluded.map((d) => d.date.replaceAll("-", ".")).join(", ")}에 기존 일정이 있어요. 이 날짜를 포함하도록 여행 기간을 정해 주세요.`,
    );
  // City segments follow the new dates: clipped to the range, dropped when outside it.
  const segments = trip.segments
    ?.map((s) => ({
      ...s,
      start: s.start < details.start ? details.start : s.start,
      end: s.end > details.end ? details.end : s.end,
    }))
    .filter((s) => details.start && s.start <= s.end);
  const next = {
    ...trip,
    ...details,
    name: details.name.trim(),
    city: segments?.length ? segments[0].city : details.city.trim(),
    segments: segments?.length ? segments : undefined,
    days: days.map((day) => trip.days.find((d) => d.date === day.date) || day),
  };
  return {
    ok: true,
    message: "여행 정보를 저장했어요.",
    trips: trips.map((t) => (t.id === id ? next : t)),
  };
}

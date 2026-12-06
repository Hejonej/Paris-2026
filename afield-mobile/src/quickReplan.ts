import type { Trip, Day } from "./data";
import { moveToDate, validateEdit, lockReason, editSnapshot } from "./manualEditing";
import { localToday } from "./planner";
import { visitEligible } from "./visits";

export type QuickMove = {
  entryId: string;
  name: string;
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  days: Day[];
  base: string;
  notes: string[];
};
/**
 * Offline, deterministic fallback for one unvisited, movable place.
 * This is a TIME SLOT SUGGESTION only, not a verified optimal route.
 * Never changes the input trip, never deletes an item, and never rewrites history.
 */
export function suggestQuickMove(
  trip: Trip,
  sourceDate: string,
  entryId: string,
  today = localToday(),
): QuickMove {
  const source = trip.days.find(d => d.date === sourceDate);
  const entry = source?.items.find(e => e.id === entryId);
  if (!source || !entry || !visitEligible(entry, trip)) throw Error("일정의 방문 장소를 선택해 주세요.");
  const locked = lockReason(trip, sourceDate, entry);
  if (locked) throw Error(locked + " · 이 장소는 자동으로 옮기지 않아요.");
  if (sourceDate < today) throw Error("이미 지난 날짜의 일정은 자동으로 변경하지 않아요.");
  const candidates = trip.days.filter(d => d.date > sourceDate && d.date >= today);
  if (!candidates.length) throw Error("남은 여행 날짜가 없어 기존 일정 그대로 유지해요.");

  const options = candidates.flatMap(day => {
    // Try to keep a similar time first. If not possible, find a free time.
    const tries = [entry.time, undefined];
    for (const preference of tries) {
      const candidate = moveToDate(trip, trip.days, entryId, day.date, preference);
      if (!candidate.ok) continue;
      const problem = validateEdit(trip, candidate.days);
      if (problem) continue;
      const after = candidate.days.find(d => d.date === day.date)!.items.find(e => e.id === entryId)!;
      const t = Number(after.time.slice(0,2))*60 + Number(after.time.slice(3,5));
      const orig = Number(entry.time.slice(0,2))*60+Number(entry.time.slice(3,5));
      const fullness = day.items.length;
      const dayDelta = Math.round((Date.parse(day.date+"T00:00:00Z")-Date.parse(sourceDate+"T00:00:00Z"))/86400000);
      const score = fullness*4 + dayDelta*3 + Math.abs(t-orig)/30;
      return [{days:candidate.days,date:day.date,time:after.time,score}];
    }
    return [];
  }).sort((a,b)=>a.score-b.score || a.date.localeCompare(b.date));
  if (!options.length) throw Error("남은 일정에서 충돌 없는 시간대를 찾지 못했어요. 원래 일정은 그대로예요.");
  const best=options[0];
  return {
    entryId, name:entry.name, fromDate:sourceDate, fromTime:entry.time,
    toDate:best.date, toTime:best.time,
    days:best.days, base:editSnapshot(trip),
    notes:[
      "기존 일정과 시간이 겹치지 않는 후보를 찾았어요.",
      "실제 이동 시간, 운영시간, 예약 가능 여부는 아직 확인되지 않았어요.",
      "적용하기 전에 지도와 장소 정보를 확인해 주세요.",
    ],
  };
}

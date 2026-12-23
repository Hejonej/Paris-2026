import type { Trip } from "./data";
import type { PlanRow, PlanDraft } from "./planner";
import {
  dayBase,
  validateRows,
  planPlaces,
  planningModes,
  minutes,
  clock,
  localToday,
  PACE_VISITS,
} from "./planner";
import { entryLocation } from "./routing";
import { hoursOf, shutAt } from "./openHours";
import { byPriority } from "./recommended";
import { inferActivity } from "./activities";
import { bestRoute, assessRoute } from "./routeFacts";
import type { RouteContext } from "./routeFacts";
// A constraint-based scheduling pass, not another AI response. It never moves an existing stop.
export function fillRouteSlots(
  trip: Trip,
  draft: PlanDraft,
  facts: RouteContext,
  report?: Map<string, string>,
): PlanRow[] {
  const c = trip.planning!;
  const rows = [...draft.rows];
  const modes = planningModes(c);
  const assigned = new Set([
    ...rows.map((r) => r.placeId),
    ...trip.days.flatMap((d) =>
      d.items.map((e) => e.placeId || e.location?.placeId),
    ),
  ]);
  const bases = trip.days
    .filter(
      (d) =>
        d.date >= localToday() &&
        d.date >= (c.rangeStart || trip.start) &&
        d.date <= (c.rangeEnd || trip.end),
    )
    .map((d) => dayBase(trip, c, d.date, facts))
    .filter((b) => !b.hardIssues.length);
  const routeCost = (base: (typeof bases)[number], visits: PlanRow[]) => {
    const physical = [
      ...(trip.days.find((d) => d.date === base.date)?.items || []).map(
        (e) => ({ time: e.time, query: entryLocation(e)?.query }),
      ),
      ...base.anchors.map((a) => ({ time: a.time, query: a.query })),
      ...visits
        .filter((r) => r.date === base.date)
        .map((r) => ({ time: r.time, query: r.query })),
    ]
      .filter((s) => !!s.query)
      .sort((a, b) => a.time.localeCompare(b.time));
    const addresses = [
      ...(base.origin ? [base.origin.query] : []),
      ...physical.map((s) => s.query!),
      ...(base.destination ? [base.destination.query] : []),
    ];
    let cost = 0;
    for (let i = 1; i < addresses.length; i++) {
      if (addresses[i] === addresses[i - 1]) continue;
      const r = bestRoute(facts, addresses[i - 1], addresses[i], modes);
      // Geography remains useful even when transit time is not supplied. Distance is a ranking cost, never a transit-duration estimate.
      const geographic =
        r ||
        facts.routes.find(
          (r) =>
            r.from === addresses[i - 1] &&
            r.to === addresses[i] &&
            r.mode === "walking",
        );
      if (!geographic) continue;
      const assessment = assessRoute(
        facts,
        addresses[i - 1],
        addresses[i],
        modes,
      );
      cost +=
        assessment.kind === "known"
          ? assessment.minutes * 60
          : geographic.distanceMeters;
    }
    return cost;
  };
  const pool = planPlaces(trip).filter(
    (p) => c.selectedIds.includes(p.id) && !assigned.has(p.id),
  );
  const orderedIds = facts.geography?.groups.flatMap((g) => g.placeIds) || [];
  const priority = byPriority(trip);
  pool.sort(
    (a, b) =>
      priority(a.id, b.id) ||
      (orderedIds.indexOf(a.id) < 0 ? 999 : orderedIds.indexOf(a.id)) -
        (orderedIds.indexOf(b.id) < 0 ? 999 : orderedIds.indexOf(b.id)),
  );
  // Bound work independently of the trip length. All accepted times still pass the same strict validator.
  let attempts = 0;
  for (const p of pool) {
    let best: { row: PlanRow; score: number } | undefined;
    const tag = inferActivity(p.name, p.category);
    const reasons = new Set<string>();
    let searched = 0;
    for (const base of bases) {
      // The day already has the visits the chosen pace asks for: the rest stays the traveler's call.
      const visits =
        rows.filter((r) => r.date === base.date).length +
        (trip.days.find((d) => d.date === base.date)?.items || []).filter(
          (e) => !e.anchorKey && !["stay", "transport"].includes(e.tag || inferActivity(e.name)),
        ).length;
      if (visits >= PACE_VISITS[c.pace]) continue;
      const before = routeCost(base, rows);
      const count = rows.filter((r) => r.date === base.date).length;
      const times =
        tag === "meal"
          ? base.anchors
              .filter((a) => a.kind === "meal")
              .map((a) => minutes(a.time))
          : Array.from(
              {
                length: Math.max(
                  0,
                  Math.floor((base.end - base.start) / 5) + 1,
                ),
              },
              (_, i) => Math.ceil(base.start / 5) * 5 + i * 5,
            );
      for (const t of times) {
        if (shutAt(trip, p.id, base.date, t)) continue;
        if (++attempts > 120000) return rows;
        const row: PlanRow = {
          id: `route-slot-${p.id}`,
          date: base.date,
          time: clock(t),
          duration: 0,
          kind: "place",
          name: p.name,
          query: p.query,
          placeId: p.id,
          tag,
          reason:
            "Google 이동 시간과 숙소·고정 일정·식사 사이의 빈 시간을 계산해 방문 시각을 정했어요." +
            (hoursOf(trip, p.id) ? "" : " 영업시간은 확인해 주세요."),
        };
        const trial = [...rows, row];
        const checked = validateRows(trip, c, trial, facts);
        searched++;
        if (checked.accepted.length !== trial.length) {
          for (const issue of checked.issues)
            if (issue.startsWith(p.name + ":"))
              reasons.add(issue.slice(p.name.length + 1).trim());
          continue;
        }
        const after = routeCost(base, trial);
        const score =
          (Number.isFinite(before) ? after - before : after) +
          count * 300 +
          (facts.geography?.groups.find((g) => g.placeIds.includes(p.id))
            ?.date &&
          facts.geography.groups.find((g) => g.placeIds.includes(p.id))!
            .date !== base.date
            ? 5000
            : 0) +
          t * 0.001;
        if (Number.isFinite(score) && (!best || score < best.score))
          best = { row, score };
      }
    }
    if (best) {
      rows.push(best.row);
      assigned.add(p.id);
    } else if (report) {
      const routeIssue = [...reasons].find((r) =>
        r.includes("대중교통 시간을 조회하지"),
      );
      const summary = routeIssue
        ? "대중교통 시간이 확인되지 않는 구간이 있어요. 긴 도보로 대체하지 않고 이동 확인을 기다려요."
        : [...reasons].some((r) => r.includes("하루 방문 수"))
          ? "선택한 여행 속도의 방문 수 제한과 기존 일정·고정 시간을 함께 지키는 자리를 찾지 못했어요."
          : "기존 일정·예약 시간과 이동 간격을 지키는 빈자리를 찾지 못했어요.";
      report.set(
        p.id,
        `${c.rangeStart || trip.start} ~ ${c.rangeEnd || trip.end}의 ${bases.length}일, 후보 시간 ${searched}개를 검토했어요. ${summary}`,
      );
    }
  }
  return rows;
}

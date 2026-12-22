// Pure: group many places into days by straight-line distance (port of scripts/large-plan.cjs groupDays).
// Must-go places seed days first; each day grows from its seed (or its lodging) by nearest neighbour,
// only within that day's city, up to `perDay`. The rest stay as options.
export type LatLng = { lat: number; lng: number };
export type GroupPlace = { id: string; query: string; must?: boolean; recommended?: number; city?: string };
// Each extra post that recommends a place makes it count as this much nearer (up to 3 extra posts).
const KM_PER_POST = 3;
const pull = (p: GroupPlace) => Math.min(3, Math.max(0, (p.recommended || 0) - 1)) * KM_PER_POST;
export type GroupDay = { date: string; city?: string; base?: string };

export function km(x?: LatLng, y?: LatLng) {
  if (!x || !y) return Infinity;
  const rad = (n: number) => (n * Math.PI) / 180;
  const q =
    Math.sin(rad(y.lat - x.lat) / 2) ** 2 +
    Math.cos(rad(x.lat)) * Math.cos(rad(y.lat)) * Math.sin(rad(y.lng - x.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(q));
}

export function groupDays(
  days: GroupDay[],
  places: GroupPlace[],
  perDay: number,
  where: (query: string) => LatLng | undefined,
) {
  const groups: { date: string; placeIds: string[]; queries: string[] }[] = [];
  const left = new Map<string, GroupPlace[]>();
  for (const p of places) {
    const k = p.city || "";
    if (!left.has(k)) left.set(k, []);
    left.get(k)!.push(p);
  }
  for (const day of days) {
    const own = left.get(day.city || "");
    const src = own && own.length ? own : left.get("");
    const group: GroupPlace[] = [];
    if (src && src.length) {
      let seedAt = src.findIndex((p) => p.must);
      // Build the day around the place most posts recommend; its neighbours fill the rest.
      if (seedAt < 0) {
        const top = Math.max(...src.map((p) => p.recommended || 0));
        if (top >= 2) seedAt = src.findIndex((p) => p.recommended === top);
      }
      if (seedAt < 0 && day.base && where(day.base)) {
        let best = Infinity;
        src.forEach((p, i) => {
          const d = km(where(day.base!), where(p.query));
          if (d < best) (best = d), (seedAt = i);
        });
      }
      group.push(src.splice(Math.max(0, seedAt), 1)[0]);
      while (group.length < perDay && src.length) {
        let best = Infinity,
          at = 0;
        src.forEach((p, i) => {
          const d = Math.min(...group.map((g) => km(where(g.query), where(p.query)))) - (p.must ? 1000 : pull(p));
          if (d < best) (best = d), (at = i);
        });
        group.push(src.splice(at, 1)[0]);
      }
    }
    groups.push({ date: day.date, placeIds: group.map((p) => p.id), queries: group.map((p) => p.query) });
  }
  return groups;
}

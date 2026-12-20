// Repairs for saved trips, run on load and on every save (pure, no React).
/**
 * Mend what an edit can leave inconsistent before checking the list, so one bad row never locks the
 * whole app. A stop marked visited on a day it is no longer on (a chat edit moved it) goes back to the
 * day it was visited; if that day is gone, it keeps its place and loses the visited mark.
 */
export function repairTripList(parsed: any): any {
  if (!Array.isArray(parsed)) return parsed;
  return parsed.map((t: any) => {
    if (!t || !Array.isArray(t.days) || !t.days.every((d: any) => d && Array.isArray(d.items))) return t;
    const stray = t.days.flatMap((d: any) =>
      d.items.filter((x: any) => x && typeof x.visitedOn === "string" && x.visitedOn !== d.date).map((x: any) => x.id),
    );
    if (!stray.length) return t;
    const moved: any[] = [];
    let days = t.days.map((d: any) => ({
      ...d,
      items: d.items.filter((x: any) => {
        if (!x || !stray.includes(x.id) || x.visitedOn === d.date) return true;
        moved.push({ x, from: d.date });
        return false;
      }),
    }));
    for (const { x, from } of moved) {
      const home = days.find((d: any) => d.date === x.visitedOn);
      days = days.map((d: any) => {
        if (home ? d.date !== home.date : d.date !== from) return d;
        const entry = home ? x : (({ visitedOn: _v, ...rest }) => rest)(x);
        return { ...d, items: [...d.items, entry].sort((a: any, b: any) => String(a.time).localeCompare(String(b.time))) };
      });
    }
    return { ...t, days };
  });
}

import { useEffect, useMemo, useState } from "react";
import type { Entry, Trip } from "./data";
import type { LatLng } from "./dayGroups";
import { loadMemory, rememberGeo } from "./footprints";
import { type GoodSpot, goodSpots, openDates, spotQueries } from "./goodSpot";
import { locatePlaces } from "./liveRoutes";
import type { HoursTarget } from "./placeHours";
import { hours } from "./placeHoursStore";
import { useHours } from "./placeHoursUI";
import { entryLocation } from "./routing";

/** On a slow connection the suggestion comes without distances instead of late. */
const LOOKUP_MS = 5000;

/**
 * The best places in the schedule for this stop. Positions already on the phone are used first, and
 * new addresses are looked up once. `looking` while distances may still change the answer.
 */
export function useGoodSpots(
  trip: Trip,
  entry: Entry | undefined,
  { city, category, target, date }: { city?: string; category?: string; target?: HoursTarget; /** Only this day. */ date?: string },
): { spots: GoodSpot[]; looking: boolean } {
  const [geo, setGeo] = useState<Record<string, LatLng>>();
  const [done, setDone] = useState("");
  const known = useHours(target);
  const query = (entry && entryLocation(entry)?.query.trim()) || "";
  const dates = useMemo(() => (date ? [date] : openDates(trip, entry?.placeId, city)), [trip, entry?.placeId, city, date]);
  const queries = useMemo(() => (query ? spotQueries(trip, query, dates) : []), [trip, query, dates]);
  const key = queries.join("|");
  useEffect(() => {
    let open = true;
    void loadMemory().then((m) => open && setGeo((g) => ({ ...m.geo, ...g })));
    return () => void (open = false);
  }, []);
  useEffect(() => {
    if (target) void hours.open(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.query]);
  const ready = !!geo;
  useEffect(() => {
    if (!geo || !key) return;
    const missing = queries.filter((q) => !geo[q]);
    if (!missing.length) return setDone(key);
    let open = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      if (open) setDone(key);
    }, LOOKUP_MS);
    locatePlaces(missing, controller.signal)
      .then(async (found) => {
        await rememberGeo(found);
        if (open) setGeo((g) => ({ ...g, ...Object.fromEntries(found) }));
      })
      .catch(() => {}) // No connection: suggested by time of day and hours only.
      .finally(() => {
        clearTimeout(timer);
        if (open) setDone(key);
      });
    return () => {
      open = false;
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);
  const looking = !!key && done !== key;
  const spots = useMemo(
    () =>
      !entry || looking
        ? []
        : goodSpots(trip, { entry, city, category, dates, where: (q) => geo?.[q], hours: known && typeof known === "object" ? known : undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trip, entry?.placeId, entry?.name, query, city, category, dates, geo, known, looking],
  );
  return { spots, looking };
}

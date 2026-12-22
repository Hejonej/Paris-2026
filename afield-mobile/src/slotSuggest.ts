import { dayMeals } from "./mealSlots";
import type { Meal } from "./mealSlots";
import { entryActivity, inferActivity } from "./activities";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";
import { sameCity } from "./tips";
import type { Trip } from "./data";

// After saving a post to a trip that already has a plan (decided 12-21: always, before the trip
// too): offer one empty spot for each new place — a free meal slot for food, else the lightest day.
export type SlotOffer = { date: string; time: string; label: string };

const MEAL_TIME: Record<Meal, string> = { 아침: "09:00", 점심: "12:30", 저녁: "19:00" };
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export function suggestSlot(
  trip: Trip,
  place: { name: string; category?: string; area?: string; address?: string; note?: string; description?: string },
  today: string,
): SlotOffer | null {
  if (!trip.days.some((d) => d.items.length)) return null;
  const city = placeCity(trip, place);
  const days = trip.days.filter(
    (d) => d.date >= today && (!city || citiesOn(trip, d.date).some((c) => sameCity(c.city, city))),
  );
  if (!days.length) return null;
  if (days.some((d) => d.items.some((e) => e.name.trim().toLowerCase() === place.name.trim().toLowerCase()))) return null;
  const kind = inferActivity(place.name, place.category || "");
  const wanted: Meal[] =
    kind === "cafe" ? ["아침", "점심"] : kind === "meal" ? ["점심", "저녁", "아침"] : /bar|pub|wine|칵테일|바$|펍|이자카야|酒吧/i.test(place.name) ? ["저녁"] : [];
  for (const meal of wanted)
    for (const d of days) {
      const filled = new Set(Object.values(dayMeals(d, d.items, (e) => entryActivity(e, trip))));
      if (filled.has(meal) || (d.skipMeals || []).includes(meal)) continue;
      return { date: d.date, time: MEAL_TIME[meal], label: `${md(d.date)} ${meal} 빈 칸` };
    }
  if (wanted.length) return null;
  const lightest = [...days].sort((a, b) => a.items.length - b.items.length || a.date.localeCompare(b.date))[0];
  return { date: lightest.date, time: "15:00", label: `${md(lightest.date)} 오후 (일정이 가장 여유로운 날)` };
}

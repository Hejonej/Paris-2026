// The day's forecast for the 일정 screen. Open-Meteo: free without a key for non-commercial apps,
// data CC BY 4.0 (the source is named in the weather sheet). Only the city's name leaves the phone.
// No forecast (too far ahead, offline, unknown city) means nothing is shown, never a made-up number.
import { findCity } from "./cities";

export type DayWeather = { max: number; min: number; code: number; rain?: number };
export type WeatherKind = "sunny" | "partly-sunny" | "cloudy" | "rainy" | "snow" | "thunderstorm";
type Forecast = Record<string, DayWeather>;

/** WMO weather codes, as Open-Meteo returns them. */
export function weatherKind(code: number): [WeatherKind, string] {
  if (code >= 95) return ["thunderstorm", "천둥번개"];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ["snow", "눈"];
  if (code >= 80) return ["rainy", "소나기"];
  if (code >= 61) return ["rainy", "비"];
  if (code >= 51) return ["rainy", "이슬비"];
  if (code >= 45) return ["cloudy", "안개"];
  if (code === 3) return ["cloudy", "흐림"];
  if (code === 2) return ["partly-sunny", "구름 조금"];
  return ["sunny", "맑음"];
}

const FRESH_MS = 3 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; days: Promise<Forecast> }>();

async function json(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw Error("weather " + r.status);
  return r.json();
}
async function load(city: string, country: string): Promise<Forecast> {
  const known = findCity(city);
  const name = known?.name || city;
  const land = (known?.country || country).toLowerCase();
  const found = await json(
    `https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=${encodeURIComponent(name)}`,
  );
  const spots: { latitude: number; longitude: number; country?: string }[] = found.results || [];
  // The same name exists in several countries (Melbourne, Florida): the trip's country decides.
  const spot = land ? spots.find((s) => s.country?.toLowerCase() === land) : spots[0];
  if (!spot) return {};
  const { daily } = await json(
    `https://api.open-meteo.com/v1/forecast?latitude=${spot.latitude}&longitude=${spot.longitude}` +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
      "&timezone=auto&past_days=7&forecast_days=16",
  );
  const days: Forecast = {};
  (daily?.time || []).forEach((date: string, i: number) => {
    const max = daily.temperature_2m_max?.[i];
    const min = daily.temperature_2m_min?.[i];
    const code = daily.weather_code?.[i];
    if (![max, min, code].every(Number.isFinite)) return;
    const rain = daily.precipitation_probability_max?.[i];
    days[date] = { max: Math.round(max), min: Math.round(min), code, ...(Number.isFinite(rain) ? { rain } : {}) };
  });
  return days;
}
/** One request per city, shared by all its days and kept for three hours. */
export function dayWeather(city: string, country: string, date: string, now = Date.now()): Promise<DayWeather | undefined> {
  // Outside the forecast's reach (a week back, 16 days ahead): nothing to ask for.
  const ahead = (Date.parse(date) - now) / 86400000;
  if (!city || !(ahead > -8 && ahead < 16)) return Promise.resolve(undefined);
  const key = `${city}|${country}`;
  let hit = cache.get(key);
  if (!hit || now - hit.at > FRESH_MS) {
    const days = load(city, country);
    hit = { at: now, days };
    cache.set(key, hit);
    days.catch(() => cache.delete(key));
  }
  return hit.days.then((d) => d[date]);
}

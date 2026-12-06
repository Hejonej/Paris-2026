import type { Trip } from "./data";

/**
 * Destination-local clock for Live Replanning.
 * "Now" is always resolved in the trip's time zone (e.g. Australia/Melbourne),
 * never from the phone's own clock zone, so a phone still on Seoul time cannot
 * make an already-passed Melbourne slot look editable.
 */
export type LocalNow = {
  date: string; // YYYY-MM-DD in the trip time zone
  time: string; // HH:mm (24h) in the trip time zone
  minutes: number;
  weekday: number; // 0 = Sunday
  timeZone: string;
  source: "trip" | "inferred" | "device";
  deviceDiffers: boolean;
};

const zoneRules: [RegExp, string][] = [
  [/melbourne|멜버른|victoria|빅토리아/i, "Australia/Melbourne"],
  [/sydney|시드니|canberra|캔버라|new south wales/i, "Australia/Sydney"],
  [/brisbane|브리즈번|gold coast|골드코스트|cairns|케언즈/i, "Australia/Brisbane"],
  [/perth|퍼스/i, "Australia/Perth"],
  [/adelaide|애들레이드/i, "Australia/Adelaide"],
  [/hobart|호바트|tasmania|태즈메이니아/i, "Australia/Hobart"],
  [/darwin|다윈/i, "Australia/Darwin"],
  [/shanghai|상하이|上海|beijing|베이징|北京|china|중국/i, "Asia/Shanghai"],
  [/seoul|서울|busan|부산|jeju|제주|korea|한국|대한민국/i, "Asia/Seoul"],
  [/tokyo|도쿄|osaka|오사카|kyoto|교토|fukuoka|후쿠오카|sapporo|삿포로|japan|일본/i, "Asia/Tokyo"],
  [/hong kong|홍콩/i, "Asia/Hong_Kong"],
  [/taipei|타이베이|taiwan|대만/i, "Asia/Taipei"],
  [/singapore|싱가포르/i, "Asia/Singapore"],
  [/bangkok|방콕|thailand|태국/i, "Asia/Bangkok"],
  [/auckland|오클랜드|new zealand|뉴질랜드/i, "Pacific/Auckland"],
  [/london|런던|united kingdom|영국/i, "Europe/London"],
  [/paris|파리|marseille|aix|france|프랑스/i, "Europe/Paris"],
  [/berlin|베를린|frankfurt|munich|뮌헨|germany|독일/i, "Europe/Berlin"],
  [/rome|로마|milan|밀라노|florence|피렌체|venice|italy|이탈리아/i, "Europe/Rome"],
  [/madrid|barcelona|바르셀로나|spain|스페인/i, "Europe/Madrid"],
  [/lisbon|리스본|portugal|포르투갈/i, "Europe/Lisbon"],
  [/amsterdam|암스테르담|netherlands/i, "Europe/Amsterdam"],
  [/vienna|비엔나|austria/i, "Europe/Vienna"],
  [/prague|프라하|czech/i, "Europe/Prague"],
  [/zurich|취리히|switzerland|스위스/i, "Europe/Zurich"],
  [/copenhagen|코펜하겐|denmark/i, "Europe/Copenhagen"],
  [/new york|뉴욕/i, "America/New_York"],
  [/los angeles|로스앤젤레스|san francisco|샌프란시스코/i, "America/Los_Angeles"],
];

export const commonZones = [
  "Australia/Melbourne",
  "Australia/Sydney",
  "Asia/Shanghai",
  "Asia/Seoul",
  "Asia/Tokyo",
  "Europe/Paris",
];

export function validTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function inferTimeZone(trip: Pick<Trip, "city" | "country">) {
  const city = trip.city || "";
  for (const [rule, zone] of zoneRules) if (rule.test(city)) return zone;
  const country = trip.country || "";
  if (/australia|호주/i.test(country)) return "Australia/Sydney";
  for (const [rule, zone] of zoneRules) if (rule.test(country)) return zone;
  return "";
}

export function tripTimeZone(trip: Trip): {
  timeZone: string;
  source: LocalNow["source"];
} {
  if (validTimeZone(trip.timeZone))
    return { timeZone: trip.timeZone, source: "trip" };
  const inferred = inferTimeZone(trip);
  if (validTimeZone(inferred)) return { timeZone: inferred, source: "inferred" };
  return { timeZone: deviceZone(), source: "device" };
}

export function deviceZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Wall clock of `ms` in `timeZone`. Falls back to device clock only if Intl is unusable. */
export function wallClock(ms: number, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    const hour = Number(get("hour")) % 24,
      minute = Number(get("minute"));
    const date = `${get("year")}-${get("month")}-${get("day")}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(hour + minute))
      throw Error("format");
    return {
      ok: true,
      date,
      time: `${pad(hour)}:${pad(minute)}`,
      minutes: hour * 60 + minute,
      weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
        get("weekday"),
      ),
    };
  } catch {
    const d = new Date(ms);
    return {
      ok: false,
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      minutes: d.getHours() * 60 + d.getMinutes(),
      weekday: d.getDay(),
    };
  }
}

export function tripNow(trip: Trip, ms = Date.now()): LocalNow {
  const zone = tripTimeZone(trip);
  const clock = wallClock(ms, zone.timeZone);
  const device = new Date(ms);
  const deviceMinutes = device.getHours() * 60 + device.getMinutes();
  const deviceDate = `${device.getFullYear()}-${pad(device.getMonth() + 1)}-${pad(device.getDate())}`;
  return {
    date: clock.date,
    time: clock.time,
    minutes: clock.minutes,
    weekday: clock.weekday,
    timeZone: zone.timeZone,
    source: clock.ok ? zone.source : "device",
    deviceDiffers: deviceDate !== clock.date || deviceMinutes !== clock.minutes,
  };
}

export const weekdayKo = (date: string) =>
  ["일", "월", "화", "수", "목", "금", "토"][
    new Date(date + "T12:00:00Z").getUTCDay()
  ];

/**
 * Public holidays near the Dec 2026 – Jan 2027 trip window, keyed by zone prefix.
 * Used only as a *warning* (many shops close); never as a verified closure.
 */
const holidays: Record<string, Record<string, string>> = {
  "Australia/Melbourne": {
    "2026-12-25": "크리스마스",
    "2026-12-26": "박싱데이",
    "2026-12-28": "박싱데이 대체공휴일",
    "2027-01-01": "새해 첫날",
    "2027-01-26": "오스트레일리아 데이",
  },
  "Australia/Sydney": {
    "2026-12-25": "크리스마스",
    "2026-12-26": "박싱데이",
    "2026-12-28": "박싱데이 대체공휴일",
    "2027-01-01": "새해 첫날",
    "2027-01-26": "오스트레일리아 데이",
  },
  "Asia/Shanghai": { "2027-01-01": "새해 첫날" },
  "Asia/Seoul": { "2027-01-01": "신정" },
};
export function holidayName(timeZone: string, date: string) {
  return holidays[timeZone]?.[date] || "";
}

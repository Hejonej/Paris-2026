// Finding a saved place whichever language it was saved in: "royal" finds 로열 보태닉 가든스,
// "보타닉" finds Royal Botanic Gardens, "시장" finds Queen Victoria Market. Runs on the phone only.
import type { ImportedPlace, Place, Trip } from "./data";
import { tripPlaces } from "./data";
import { findCity } from "./cities";
import { placeText } from "./placeText";
import { placeCity } from "./tripCity";

const HANGUL = /[가-힣]/;
const STOP = new Set(["the", "of", "at", "and", "in", "a", "an", "더"]);
// Words that are translated rather than spelled by sound.
const SAME_WORDS = [
  ["시장", "마켓", "market"],
  ["미술관", "갤러리", "gallery", "museum"],
  ["박물관", "뮤지엄", "museum"],
  ["식물원", "보태닉", "보타닉", "botanic", "botanical"],
  ["정원", "가든", "가든스", "garden", "gardens"],
  ["공원", "파크", "park", "reserve"],
  ["도서관", "라이브러리", "library"],
  ["해변", "해수욕장", "비치", "beach"],
  ["동물원", "zoo"],
  ["수족관", "아쿠아리움", "aquarium"],
  ["성당", "대성당", "cathedral"],
  ["교회", "church"],
  ["역", "station"],
  ["다리", "브리지", "bridge"],
  ["섬", "아일랜드", "island"],
  ["전망대", "스카이덱", "lookout", "skydeck", "observatory"],
  ["빵집", "베이커리", "bakery", "bakehouse"],
  ["서점", "책방", "bookstore", "bookshop", "books"],
  ["백화점", "department"],
  ["오페라", "opera"],
  ["극장", "시어터", "theatre", "theater"],
  ["국립", "national"],
  ["주립", "state"],
  ["왕립", "로열", "로얄", "royal"],
];

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/['’]/g, "");
const compact = (s: string) => plain(s).replace(/[^\p{L}\p{N}]+/gu, "");
const words = (s: string) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A word as it sounds: its consonants, and the kind of its first vowel. */
type Sound = { key: string; vowel: string };
const LEAD = ["K", "K", "N", "T", "T", "R", "M", "P", "P", "S", "S", "", "J", "J", "J", "K", "T", "P", "H"];
const TAIL = ["", "K", "K", "K", "N", "N", "N", "T", "R", "K", "M", "R", "R", "R", "P", "R", "M", "P", "P", "T", "T", "N", "J", "J", "K", "T", "P", "H"];
const VOWEL = "AAAAOAOAOAAAOOOOIOOII"; // ㅏ … ㅣ in Unicode order
function hangulSound(word: string): Sound {
  let key = "", vowel = "", tail = "";
  for (const ch of word) {
    const n = ch.charCodeAt(0) - 0xac00;
    if (n < 0 || n > 11171) continue;
    const lead = LEAD[Math.floor(n / 588)];
    vowel ||= VOWEL[Math.floor((n % 588) / 28)];
    // 갤러리: the ㄹ is written twice but said once, like the ll in gallery.
    if (!(lead === "R" && tail === "R")) key += lead;
    tail = TAIL[n % 28];
    key += tail;
  }
  return { key, vowel };
}
function latinSound(word: string): Sound {
  const w = word
    .replace(/tion/g, "sn")
    .replace(/ck/g, "k")
    .replace(/ph/g, "p")
    .replace(/sh|th/g, "s")
    .replace(/ch/g, "j")
    .replace(/gh/g, "")
    .replace(/^kn/, "n")
    .replace(/qu/g, "k")
    .replace(/x/g, "ks")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/ee|ea/g, "i")
    .replace(/(.)\1/g, "$1")
    // Korean drops an r that is not followed by a vowel: gardens → 가든스.
    .replace(/r(?![aeiouy])/g, "");
  const v = w.match(/[aeiouy]/)?.[0] || "";
  const map: Record<string, string> = {
    b: "P", p: "P", f: "P", v: "P", c: "K", k: "K", g: "K", q: "K", d: "T", t: "T", l: "R", r: "R",
    m: "M", n: "N", s: "S", z: "J", j: "J",
  };
  return {
    key: [...w].map((ch, i) => (ch === "h" ? (i ? "" : "H") : map[ch] || "")).join(""),
    vowel: v === "a" || v === "e" ? "A" : v === "o" || v === "u" ? "O" : v ? "I" : "",
  };
}
const sound = (word: string): Sound => (HANGUL.test(word) ? hangulSound(word) : /^[a-z]+$/.test(word) ? latinSound(word) : { key: "", vowel: "" });

function nearlySame(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let x = a.length, y = b.length;
  while (x > i && y > i && a[x - 1] === b[y - 1]) x--, y--;
  return x - i <= 1 && y - i <= 1;
}

type Indexed = { words: string[]; compact: string; sounds: Sound[]; joined: string; starts: Set<number> };
const seen = new Map<string, Indexed>();
function index(name: string): Indexed {
  let r = seen.get(name);
  if (!r) {
    const list = words(name);
    const sounds = list.map(sound);
    const starts = new Set<number>();
    let joined = "";
    for (const s of sounds) {
      starts.add(joined.length);
      joined += s.key;
    }
    r = { words: list, compact: compact(name), sounds, joined, starts };
    if (seen.size > 5000) seen.clear();
    seen.set(name, r);
  }
  return r;
}

function soundsLike(word: string, name: Indexed) {
  const q = sound(word);
  if (q.key.length < 2) return false;
  // Two consonants say little: the whole word has to match, vowel included (royal ↔ 로열).
  if (q.key.length === 2) return name.sounds.some((s) => s.key === q.key && s.vowel === q.vowel);
  for (let at = name.joined.indexOf(q.key); at >= 0; at = name.joined.indexOf(q.key, at + 1))
    if (name.starts.has(at)) return true;
  return q.key.length >= 5 && name.sounds.some((s) => s.key.length >= 5 && nearlySame(s.key, q.key));
}
const meansSame = (word: string, name: Indexed) =>
  SAME_WORDS.some(
    (group) =>
      group.includes(word) &&
      group.some((g) => (HANGUL.test(g) && g.length > 1 ? name.compact.includes(g) : name.words.includes(g))),
  );

/** 0 = not a match; higher = closer. `extra` is memo, address and city: matched as written only. */
export function searchScore(query: string, name: string, extra = ""): number {
  const whole = compact(query);
  if (!whole) return 1;
  const n = index(placeText(name));
  if (n.compact.startsWith(whole)) return 6;
  if (n.compact.includes(whole)) return 5;
  const other = plain(extra);
  if (other.includes(plain(query).trim())) return 2;
  const all = words(query);
  const asked = all.filter((w) => !STOP.has(w));
  // The whole phrase by sound, for words too short to compare alone (higher ground ↔ 하이어 그라운드).
  const phrase = asked.map((w) => sound(w).key).join("");
  if (asked.length > 1 || HANGUL.test(whole)) {
    const at = phrase.length >= 4 ? n.joined.indexOf(phrase) : -1;
    if (at >= 0 && n.starts.has(at)) return 3;
  }
  let score = 4;
  for (const w of asked.length ? asked : all) {
    if (n.compact.includes(w)) continue;
    if (meansSame(w, n) || soundsLike(w, n)) score = Math.min(score, 3);
    else if (other.includes(w)) score = Math.min(score, 2);
    else return 0;
  }
  return score;
}

/** Everything about a saved place besides its name that a search may hit. */
export function placeWords(p: Place | ImportedPlace, city = "") {
  const known = city ? findCity(city) : undefined;
  return [p.query, "note" in p ? p.note : "", "address" in p ? p.address : "", city, ...(known?.aliases || [])].filter(Boolean).join(" ");
}

export type SavedHit = { place: Place | ImportedPlace; city: string; dates: string[]; confirmed: boolean };
export const placeDates = (trip: Trip, placeId: string) =>
  trip.days.filter((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === placeId)).map((d) => d.date);

/**
 * The trip's saved places matching the query, best first and `city` before the other cities.
 * `googleIds`: what Google found for the same words; a saved place among them is a match too,
 * whatever it is called here.
 */
export function searchSaved(trip: Trip, query: string, city = "", googleIds: string[] = []): SavedHit[] {
  if (!compact(query)) return [];
  const ids = new Set(trip.candidates);
  return tripPlaces(trip)
    .filter((p) => ids.has(p.id))
    .map((place) => {
      const where = placeCity(trip, place as ImportedPlace);
      const google = "googlePlaceId" in place && !!place.googlePlaceId && googleIds.includes(place.googlePlaceId);
      const score = Math.max(google ? 4 : 0, searchScore(query, place.name, placeWords(place, where)));
      return { place, where, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => Number(b.where === city) - Number(a.where === city) || b.score - a.score)
    .map(({ place, where }) => ({
      place,
      city: where,
      dates: placeDates(trip, place.id),
      confirmed: !("matchStatus" in place) || place.matchStatus === "confirmed",
    }));
}

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
/** Every scheduled day, short: "12월 25일 (금), 27일 (일), 1월 1일 (금)". */
export function datesText(dates: string[]) {
  let month = "";
  return dates
    .map((d) => {
      const [y, m, day] = d.split("-").map(Number);
      const lead = `${y}-${m}` === month ? "" : `${m}월 `;
      month = `${y}-${m}`;
      return `${lead}${day}일 (${WEEK[new Date(y, m - 1, day).getDay()]})`;
    })
    .join(", ");
}

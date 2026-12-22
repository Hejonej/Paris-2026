import type { Trip, Place, ImportedPlace } from "./data";
import { tripPlaces } from "./data";
import type { InboxState, LibraryPlace } from "./inbox";

// 저장한 곳 책: every place the traveler saved (each trip's 가고 싶은 곳 + 내 보관함), gathered
// into chapters like 식사 · 빵 · 카페 · 쇼핑 · 관광. One place may sit in several chapters
// (a bakery-café is in 빵 and 카페). Chapters are guessed from the name, the saved category and
// the traveler's memo; the traveler can pick chapters by hand, which then wins.
// Hand-picked chapters live under their own key so trip and inbox data are never rewritten.
export const PLACE_BOOK_KEY = "afield:placeBook:v1";

export type ChapterId =
  | "meal"
  | "bakery"
  | "cafe"
  | "bar"
  | "shopping"
  | "sights"
  | "culture"
  | "stay"
  | "etc";

export const CHAPTERS: { id: ChapterId; label: string; hint: string }[] = [
  { id: "meal", label: "식사", hint: "식당·브런치·맛집" },
  { id: "bakery", label: "빵·디저트", hint: "베이커리·디저트·아이스크림" },
  { id: "cafe", label: "카페", hint: "커피·티" },
  { id: "bar", label: "바·펍", hint: "펍·와인·칵테일" },
  { id: "shopping", label: "쇼핑", hint: "가게·마켓·서점" },
  { id: "sights", label: "관광", hint: "공원·해변·수영·도서관·전망" },
  { id: "culture", label: "전시·공연", hint: "미술관·박물관·공연" },
  { id: "stay", label: "숙소", hint: "호텔·숙소" },
  { id: "etc", label: "분류 전", hint: "눌러서 챕터를 골라 주세요" },
];
export const chapterLabel = (id: string) => CHAPTERS.find((c) => c.id === id)?.label || "";
const CHAPTER_IDS = new Set<string>(CHAPTERS.map((c) => c.id));

const RULES: [Exclude<ChapterId, "etc">, RegExp][] = [
  [
    "meal",
    /식당|레스토랑|맛집|밥집|국수|라멘|라면|우동|소바|스시|초밥|오마카세|피자|버거|스테이크|바베큐|비비큐|고기|삼겹|갈비|타코|쌀국수|딤섬|만두|샤오롱바오|훠궈|마라|덮밥|카레|파스타|해산물|굴요리|오이스터|치킨|샐러드|샌드위치|브런치|점심|저녁|식사|한식|일식|중식|양식|태국|베트남|인도 ?음식|비스트로|푸드코트|와규|얌차|분식|restaurant|bistro|brasserie|trattoria|osteria|eatery|diner|\bgrill\b|kitchen|\bbbq\b|barbecue|steak|burger|pizza|pizzeria|ramen|udon|sushi|omakase|izakaya|noodle|dumpling|dim ?sum|yum ?cha|xiao ?long ?bao|hot ?pot|\bpho\b|taco|curry|pasta|seafood|oyster|fish ?(and|&|n) ?chips|chicken|salad|sandwich|brunch|breakfast|lunch|dinner|wagyu|food ?court|餐厅|饭店|面馆|小笼包|火锅|烧烤|饺子|早餐|午餐|晚餐/i,
  ],
  [
    "bakery",
    /빵|베이커리|크루아상|크로와상|파티스리|디저트|케이크|도넛|도너츠|타르트|젤라또|젤라토|아이스크림|마카롱|쿠키|스콘|브라우니|베이글|빙수|와플|크레페|페이스트리|에그타르트|푸딩|bakery|boulangerie|croissant|patisserie|pâtisserie|pastry|pastries|dessert|\bcakes?\b|donut|doughnut|\btarts?\b|gelato|gelateria|ice ?cream|macaron|cookie|scone|brownie|bagel|waffle|crepe|crêpe|pudding|面包|甜品|蛋糕|蛋挞|冰淇淋/i,
  ],
  [
    "cafe",
    /카페|커피|에스프레소|라떼|로스터|로스터리|티룸|찻집|밀크티|버블티|말차|플랫 ?화이트|caf[eé]|coffee|espresso|latte|roaster|roastery|tea ?room|tea ?house|matcha|bubble ?tea|milk ?tea|flat ?white|咖啡|茶馆|奶茶/i,
  ],
  [
    "bar",
    /펍|와인|칵테일|맥주|브루어리|루프탑|이자카야|위스키|하이볼|술집|(^|[\s·/,()])바($|[\s·/,()])|\bpubs?\b|\bbars?\b|wine|cocktail|\bbeer|brewery|brewing|rooftop|izakaya|tavern|speakeasy|whisk(e)?y|taproom|酒吧|酒馆|精酿/i,
  ],
  [
    "shopping",
    /쇼핑|마켓|시장|백화점|아울렛|빈티지|편집숍|부티크|서점|책방|기념품|드럭스토어|약국|슈퍼|마트|문구|플리마켓|소품|잡화|쇼룸|\bshops?\b|shopping|\bstores?\b|market|\bmall\b|department|outlet|vintage|boutique|bookstore|bookshop|books\b|souvenir|pharmacy|chemist|supermarket|stationery|flea|arcade|showroom|concept ?store|商场|商店|市场|书店|买手店/i,
  ],
  [
    "sights",
    /관광|명소|공원|정원|가든|식물원|해변|해수욕|비치|수영|도서관|전망|타워|대교|성당|교회|사원|궁전|광장|골목|산책|트레일|등산|폭포|호수|강변|항구|부두|동물원|아쿠아리움|수족관|놀이공원|국립공원|랜드마크|크루즈|야경|일출|일몰|park|garden|botanic|beach|swim|\bpool\b|baths|library|lookout|observation|\bview(point)?\b|tower|bridge|cathedral|church|temple|palace|\bsquare\b|laneway|\bwalk\b|trail|hike|waterfall|lake|harbou?r|\bpier\b|\bbay\b|island|\bzoo\b|aquarium|sanctuary|national park|landmark|cruise|sunset|sunrise|公园|花园|海滩|图书馆|外滩|豫园|景区|寺|塔/i,
  ],
  [
    "culture",
    /박물관|미술관|갤러리|전시|공연|콘서트|극장|오페라|뮤지컬|발레|영화관|아트센터|museum|musée|gallery|galerie|exhibition|\bart\b|\barts\b|concert|theatre|theater|opera|musical|ballet|cinema|美术馆|博物馆|展览|剧院/i,
  ],
  ["stay", /숙소|호텔|호스텔|리조트|에어비앤비|hotel|hostel|resort|airbnb|\binn\b|lodge|酒店|宾馆|民宿/i],
];

// The trip import's own coarse guesses (see instagram.guessCategory), used only when nothing
// in the name or memo says more. "맛집·카페" is ambiguous on purpose, so it decides nothing.
const CATEGORY_FALLBACK: Record<string, ChapterId> = {
  숙소: "stay",
  "전시·공연": "culture",
  쇼핑: "shopping",
};
const COARSE = new Set(["숙소", "전시·공연", "맛집·카페", "쇼핑", "동네", "영감"]);
const GENERIC_DESCRIPTION = /직접 입력하고 위치를 확인한 장소|Instagram|게시물에서/;

export function guessChapters(p: { name: string; category?: string; note?: string; description?: string }): ChapterId[] {
  const description = p.description && !GENERIC_DESCRIPTION.test(p.description) ? p.description : "";
  const category = (p.category || "").trim();
  // The import's coarse guesses ("맛집·카페" for any food post) would put every place in 식사.
  const text = [p.name, COARSE.has(category) ? "" : category, p.note, description].filter(Boolean).join(" · ");
  const found = RULES.filter(([, re]) => re.test(text)).map(([id]) => id);
  // A place named like a café or bakery with "브런치" only in the memo is still that café.
  if (found.length) return found;
  const fallback = CATEGORY_FALLBACK[category];
  return [fallback || "etc"];
}

// What the place's own name says comes first: a coffee roaster whose memo mentions 브런치 is
// 카페, 식사 and not 식사, 카페. Hand-picked kinds keep the order they were picked in.
export function kindsInOrder(name: string, kinds: ChapterId[]): ChapterId[] {
  const named = new Set(guessChapters({ name }));
  return [...kinds].sort((a, b) => Number(named.has(b)) - Number(named.has(a)));
}

export const placeKey = (name: string) =>
  name
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

export type BookOverrides = { version: 1; chapters: Record<string, ChapterId[]> };
export const emptyOverrides = (): BookOverrides => ({ version: 1, chapters: {} });
export function validOverrides(raw: unknown): BookOverrides {
  const out = emptyOverrides();
  const chapters = raw && typeof raw === "object" ? (raw as { chapters?: unknown }).chapters : undefined;
  if (!chapters || typeof chapters !== "object") return out;
  for (const [k, v] of Object.entries(chapters as Record<string, unknown>)) {
    if (typeof k !== "string" || k.length > 200 || !Array.isArray(v)) continue;
    const ids = v.filter((x): x is ChapterId => typeof x === "string" && CHAPTER_IDS.has(x) && x !== "etc");
    if (ids.length) out.chapters[k] = [...new Set(ids)];
  }
  return out;
}
export function setOverride(o: BookOverrides, name: string, ids: ChapterId[]): BookOverrides {
  const k = placeKey(name);
  const chapters = { ...o.chapters };
  const clean = [...new Set(ids.filter((id) => CHAPTER_IDS.has(id) && id !== "etc"))];
  if (clean.length) chapters[k] = clean;
  else delete chapters[k];
  return { ...o, chapters };
}

export type BookEntry = {
  key: string;
  name: string;
  // Memos written for this place (in any trip), first one first.
  note: string;
  area: string;
  address?: string;
  chapters: ChapterId[];
  // True when the traveler picked the chapters by hand.
  picked: boolean;
  // Where the place is saved. A place saved in two trips appears once with both; two places of
  // the same name in one trip stay two, so the number matches that trip's 가고 싶은 곳.
  homes: { kind: "trip"; tripId: string; tripName: string; placeId: string; scheduled: string[] }[];
  library?: LibraryPlace;
  city?: string; // picked by the traveler
  sourceUrl?: string;
  image?: string;
  // False while the address still has to be checked.
  confirmed: boolean;
};

export type BookScope = "all" | "library" | string; // a trip id

function scheduledDates(trip: Trip, placeId: string) {
  return trip.days
    .filter((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === placeId))
    .map((d) => d.date);
}

export function buildBook(trips: Trip[], inbox: InboxState, overrides: BookOverrides, scope: BookScope = "all"): BookEntry[] {
  const byKey = new Map<string, BookEntry>();
  const order: string[] = [];
  const touch = (name: string, seed: Omit<BookEntry, "key" | "chapters" | "picked" | "homes">, home?: { tripId: string; placeId: string }) => {
    let k = placeKey(name) || name;
    let e = byKey.get(k);
    if (e && home && e.homes.some((h) => h.tripId === home.tripId)) {
      k = `${k}#${home.placeId}`;
      e = byKey.get(k);
    }
    if (!e) {
      e = { key: k, chapters: [], picked: false, homes: [], ...seed };
      byKey.set(k, e);
      order.push(k);
    } else {
      if (!e.note && seed.note) e.note = seed.note;
      if (!e.area && seed.area) e.area = seed.area;
      if (!e.city && seed.city) e.city = seed.city;
      if (!e.address && seed.address) e.address = seed.address;
      if (!e.sourceUrl && seed.sourceUrl) e.sourceUrl = seed.sourceUrl;
      if (!e.image && seed.image) e.image = seed.image;
      if (seed.confirmed) e.confirmed = true;
    }
    return e;
  };
  const categoryOf = new Map<string, { category?: string; description?: string }>();
  if (scope !== "library")
    for (const t of trips) {
      if (t.deletedAt || (scope !== "all" && t.id !== scope)) continue;
      const saved = tripPlaces(t).filter((p) => t.candidates.includes(p.id)) as (Place | ImportedPlace)[];
      for (const p of saved) {
        const ip = p as ImportedPlace;
        const e = touch(p.name, {
          name: p.name,
          note: (ip.note || "").trim(),
          area: p.area || "",
          address: ip.address,
          city: ip.city,
          image: p.image || undefined,
          confirmed: !("matchStatus" in p) || p.matchStatus === "confirmed",
        }, { tripId: t.id, placeId: p.id });
        if (!categoryOf.has(e.key)) categoryOf.set(e.key, { category: p.category, description: p.description });
        e.homes.push({ kind: "trip", tripId: t.id, tripName: t.name, placeId: p.id, scheduled: scheduledDates(t, p.id) });
      }
    }
  if (scope === "all" || scope === "library")
    for (const p of inbox.library) {
      const e = touch(p.name, { name: p.name, note: "", area: p.area || "", sourceUrl: p.sourceUrl, confirmed: true });
      e.library = p;
      if (!categoryOf.has(e.key)) categoryOf.set(e.key, { category: p.category });
    }
  return order.map((k) => {
    const e = byKey.get(k)!;
    const own = overrides.chapters[placeKey(e.name) || e.name];
    const meta = categoryOf.get(k) || {};
    return own?.length
      ? { ...e, chapters: own, picked: true }
      : { ...e, chapters: guessChapters({ name: e.name, note: e.note, ...meta }) };
  });
}

/** Every matching place once, however many 종류 it belongs to. */
export function findEntries(entries: BookEntry[], query = "") {
  const q = query.trim().toLocaleLowerCase();
  const hit = (e: BookEntry) =>
    !q || `${e.name} ${e.note} ${e.area} ${e.address || ""}`.toLocaleLowerCase().includes(q);
  // Not yet in the schedule first: those are the ones to add.
  const rank = (e: BookEntry) => (e.homes.some((h) => h.scheduled.length) ? 1 : 0);
  return entries.filter(hit).sort((a, b) => rank(a) - rank(b));
}

export function chapterSections(entries: BookEntry[], query = "") {
  const shown = findEntries(entries, query);
  return CHAPTERS.map((c) => ({
    ...c,
    entries: shown.filter((e) => e.chapters.includes(c.id)),
  })).filter((c) => c.entries.length);
}

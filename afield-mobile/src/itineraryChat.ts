// Chat-style changes to the trip's actual itinerary (after a proposal was applied, or during the
// trip): "내일 점심은 브런치 맛집으로", "오늘 남은 일정 느긋하게". Any trip day can change (past days too:
// the traveler is recording what really happened), and protected stops (visited, must, flights/stays/reservations, journal) are never removed.
import type { ActivityTag, Trip, Day, Entry } from "./data";
import { partOfDay } from "./timeOfDay";
import { minutes, localToday } from "./planner";
import { tripPlaces } from "./data";
import { activityLabels, activityTags, entryActivity, inferActivity } from "./activities";
import { dayMeals, isMeal, withMeals, type Meal } from "./mealSlots";
import { sameFlightStep } from "./flightStep";
import { lockReason } from "./manualEditing";
import { typedLine } from "./routing";
import { reservedMinutes } from "./visitTiming";
import { closedOn, hoursForAi } from "./openHours";
import { attachmentsFor, filesLabel, type ChatFile } from "./chatFiles";
import { FILES_NOTE, cut, finalReply, onlyProse, postChat, suggestionsOf, type ChatTurn } from "./planChat";

// Generic meal/rest slots the planner added ("점심", "휴식") are suggestions, not bookings.
const softAnchor = (e: Entry) =>
  !!e.anchorKey && /^(점심|저녁|휴식)-\d{4}-|^(meal|rest)[-:]/.test(e.anchorKey);
/** Why a stop may not be moved by chat. Visited stops CAN move: the traveler is fixing the record. */
// Hotel check-in / luggage drop: the traveler knows when they actually did it.
// A stop the traveler did NOT mention is never moved as a side effect of another change.
function sideEffectLock(trip: Trip, date: string, e: Entry) {
  return softAnchor(e) ? "" : lockReason(trip, date, e);
}
/** What kind of stop this is, so the AI can tell flights and hotels from visits. */
function kindOf(trip: Trip, date: string, e: Entry) {
  const k = e.anchorKey || "";
  if (softAnchor(e)) return /휴식|rest/.test(k) ? "rest slot" : "meal slot";
  if (/^flight-/.test(k)) return "flight";
  if (/^(in|drop|out)-/.test(k)) return "hotel";
  if (/^fixed-/.test(k) || lockReason(trip, date, e) === "예약 보호") return "reservation";
  return "place";
}

/** Every place the traveler saved for this trip that has an address (confirmed or not). */
function savedPlaces(trip: Trip) {
  return tripPlaces(trip).filter((p) => trip.candidates.includes(p.id) && !!p.query);
}
const sameName = (a: string, b: string) =>
  a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

export type ReflowOffer = { date: string; after: string; keep: string[] };
export type ItineraryChatResult = {
  days: Day[];
  reply: string;
  changes: string[];
  skipped: string[];
  /** After a change, the later stops that day could be re-sequenced along the route: ask first. */
  offer?: ReflowOffer;
};

/** Stops after `after` on `date` that a route re-sequence may move: not visited, not fixed, not reserved. */
export function reflowCandidates(trip: Trip, days: Day[], offer: ReflowOffer) {
  const day = days.find((d) => d.date === offer.date);
  return (day?.items || []).filter(
    (e) =>
      e.time >= offer.after &&
      !offer.keep.includes(e.id) &&
      !e.visitedOn &&
      !e.anchorKey &&
      (!lockReason(trip, offer.date, e) || lockReason(trip, offer.date, e) === "꼭 갈 곳 보호"),
  );
}
const YES = /^\s*(응|어|네|넹|넵|예|그래|좋아|ㅇㅇ|ㅇㅋ|오케이|ok|yes|해줘|부탁|당연)/i;
const NO = /^\s*(아니|아뇨|ㄴㄴ|싫|괜찮|no\b|그대로)/i;
/** The offer the app's last reply made, if the traveler is answering it. */
export function pendingOffer(history: ChatTurn[]) {
  const last = history[history.length - 1];
  return last?.role === "assistant" ? last.offer : undefined;
}

function usedIds(days: Day[]) {
  return new Set(
    days.flatMap((d) =>
      d.items.flatMap((e) => {
        const id = e.placeId || e.location?.placeId;
        return id ? [id] : [];
      }),
    ),
  );
}

export function buildItineraryChatRequest(
  trip: Trip,
  message: string,
  history: ChatTurn[] = [],
  focusDate?: string,
  today = localToday(),
) {
  const c = trip.planning;
  const used = usedIds(trip.days);
  const ahead = trip.days.map((d) => d.date).filter((d) => d >= today).slice(0, 7);
  // A stop's hours on its own day and the days ahead, so the AI never moves it to a day it is closed.
  const aheadDates = (date: string) => [...new Set([date, ...ahead])];
  const days = trip.days
    .map((d) => ({
      date: d.date,
      items: d.items.map((e) => ({
        entryId: e.id,
        time: e.time,
        minutes: reservedMinutes(e, trip, d.date),
        name: e.name,
        category: e.tag,
        placeId: e.placeId || e.location?.placeId,
        address: e.location?.query,
        memo: typedLine(e) || undefined,
        open: hoursForAi(trip, e.placeId || e.location?.placeId || "", aheadDates(d.date)),
        kind: kindOf(trip, d.date, e),
        visited: e.visitedOn ? true : undefined,
        must: e.must ? true : undefined,
        meal: undefined as string | undefined,
      })),
      skippedMeals: d.skipMeals?.length ? d.skipMeals : undefined,
    }))
    .map((d) => {
      const day = trip.days.find((x) => x.date === d.date)!;
      const meals = dayMeals(day, day.items, (e) => entryActivity(e, trip));
      return { ...d, items: d.items.map((i) => ({ ...i, meal: meals[i.entryId] })) };
    });
  const places = savedPlaces(trip)
    .filter((p) => !used.has(p.id))
    .slice(0, 260)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      address: p.query,
      memo: ("note" in p && p.note ? String(p.note) : "").slice(0, 120) || undefined,
      open: hoursForAi(trip, p.id, ahead),
    }));
  const request = [
    "CHAT MODE. These chat instructions replace your default engine rules (Suggested Changes, preserving anchors, protecting MUST places, the type field): here the traveler edits their own itinerary by talking, and whatever they explicitly ask for is done, including changing or removing flights, hotel steps, reservations, MUST or visited stops, and any past date. The app keeps an undo, so never refuse an explicit request.",
    "The `itinerary` JSON below is the complete, current data for EVERY day of the trip (past days included) and is the only source of truth. Items with kind \"flight\" are the flight steps (match them with trip.flights by date/time/airport; flight numbers are in trip.flights). If something the traveler mentions is in it, act on it. Never say an item is missing when it is in the JSON.",
    "You are Afield's travel planning chat. The traveler is on (or about to start) this trip and asks, in Korean, for small targeted changes to the CURRENT itinerary.",
    `Now is ${today} ${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")} local time. When moving or adding a stop the traveler has not visited yet, never put it at a time that has already passed (earlier today or a past date) unless they ask for that time or are recording what they did.`,
    `Today is ${today}${focusDate ? `; the traveler is looking at ${focusDate}, so a request without a date means that day` : ""}. Every trip date can change, past ones included: the traveler is also keeping a record of what really happened (e.g. a flight they took yesterday). Never refuse because a date is in the past.`,
    "Change ONLY what the message asks for; everything else stays exactly as it is. Never rebuild the whole trip.",
    "IMPORTANT: every `action` must be ONE pipe command exactly as below (e.g. \"DROP|e12\"), never a sentence; describe changes only inside REPLY. A sentence in `action` changes nothing.",
    "Return JSON {\"suggestions\":[...]} where every suggestion has a pipe-separated `action` string (one operation each) and a short Korean `reason`:",
    "REPLY|<friendly Korean answer, 1-3 sentences, say what you changed and anything you could not do; name the part of the day (아침/점심/오후/저녁/밤), not clock times, except for bookings, flights and hotel check-in/out> (exactly one, always)",
    "SET|entryId|YYYY-MM-DD|HH:MM|minutes  (move/resize a stop)",
    "SWAP|entryId|placeId  (replace a stop with a SAVED place from `places`, same time)",
    "SWAPNEW|entryId|place name|full street address  (replace with a REAL place you found with web search; only when no saved place fits)",
    "ADD|YYYY-MM-DD|HH:MM|minutes|placeId  (add a saved place)",
    "ADDNEW|YYYY-MM-DD|HH:MM|minutes|place name|full street address  (add a real place found with web search)",
    "DROP|entryId  (remove a stop)",
    "Never move a stop to a different date unless the traveler asked for that stop or that day to change. Text the traveler pasted (a tour description, a blog) is information for the day it is about, not a request to move other days.",
    "MEAL|entryId|아침/점심/저녁/없음  (each day has 아침 · 점심 · 저녁 meal slots; this puts the stop in that slot, or 없음 takes it out. Only one stop per meal; order and times stay. Stops between slots read 오전 · 오후 · 밤 by themselves. Use this whenever the traveler asks which stop is breakfast/lunch/dinner or to move a 저녁 label)",
    "TAG|entryId|shopping/sightseeing/meal/cafe/other  (what the stop is for, shown on its row as 쇼핑 · 관광 · 식사 · 카페 · 기타. Send it whenever the stop's purpose changes, e.g. a market that is no longer lunch but window shopping → shopping)",
    "DESC|entryId|<new short Korean line>  (the one-line description under the stop; rewrite it when it no longer fits, e.g. it still says 점심 after the stop left the lunch slot. Never put clock times in it)",
    "SKIP|date|아침/점심/저녁|on/off  (mark a meal as skipped that day, e.g. no breakfast; off opens it again)",
    "FLIGHT|<flight number>-dep or FLIGHT|<flight number>-arr  (put a REGISTERED flight from trip.flights on the itinerary: its departure or arrival step, at its own date and time)",
    "ORDER|YYYY-MM-DD|entryId,entryId,...|startHH:MM|endHH:MM  (put these stops of that day in exactly this order; with start and end, spread them evenly between those times; without, they reuse their current time slots in the new order)",
    "THE TRAVELER IS THE SOURCE OF TRUTH about where they already went: when they tell you the order or times they actually visited, record exactly that (ORDER for the sequence, SET for any time they state; ORDER first, then SET). Never refuse, never 'protect' a visited stop from being re-ordered, and never apply opening hours, rest slots or overlap rules to visited stops. Stops not yet visited that sit between or before visited ones today should move after the last visited stop (or later).",
    "When the traveler names a place, add or move it as asked: ADDNEW with the name and the address they gave (or that you found). When they name only a kind of food or place (e.g. 마라탕, 재즈바), FIRST look through the saved `places` (name, category, memo) and use a matching one with ADD/SWAP; only if none matches, search the web for a well reviewed one near that day's stops and use it; if you cannot find one, still ADDNEW it with that name and an empty address. To move a stop to another day use SET with the new date. Never answer that you cannot do something without saying the concrete reason in REPLY.",
    "When the traveler asks for a kind of place without naming one (커피 맛집, 카페, 디저트, 빵집…), you MUST pick it from the saved `places` (the traveler saved them because they want to go; a saved place a bit farther away beats a new one nearby): the right kind (category, name, memo), OPEN at that date and time (`open` gives Google opening hours: CLOSED means closed that day; public holidays such as 25 Dec and 26 Dec close many places), and close to the neighbouring stops. If `open` is missing for a saved place, assume it is open unless you know it is closed that day. If every saved place of that kind is closed then and the traveler asked only from their saved list, add nothing and say in REPLY which ones are closed and offer an open alternative. Otherwise, only when no saved place of that kind can be open then, search the web for a well reviewed one that is open then. Never suggest a place that is already on that day.",
    "The traveler sees: each stop's name, its 아침/점심/저녁 slot or the 오전/오후/밤 stretch it is in, its 분류 (쇼핑·관광·식사·카페·기타) and its one-line description. When a request changes what a stop is for, change ALL of these that no longer fit (MEAL + TAG + DESC), so the screen shows the change. Never say something cannot be changed in this chat when one of these commands does it.",
    "After ORDER, a move or a meal change, check the description of every stop on that day: one that now mentions a meal it no longer is, or a place before/after it that is no longer there (\"X에서 점심을 먹은 뒤\", \"Y 대신\"), gets a DESC that fits the new day (or DESC with a short neutral line).",
    "REPLY: one or two short, plain sentences saying only what the traveler will now SEE changed on the schedule (e.g. \"퀸 빅토리아 마켓을 점심 칸에서 빼고 쇼핑으로 바꿨어요. 점심은 김렛이에요.\"). No internal words (끼니 슬롯, 명령, 데이터), no clock times, and never claim a change you did not send a command for.",
    "Do EVERYTHING the message asks in one answer: one command per change (e.g. a DROP and two ADDs). To remove a stop, find it in that day's items by name (any spelling or case) and DROP its entryId.",
    "A place that is already in that day's items is moved with SET, not added. The exception is a SECOND visit on the same day (back to the hotel to rest or drop bags, the same café again, '숙소 들렀다가', '또', '다시', '한 번 더'): keep the first visit untouched and add the new one with |again at the end: ADD|date|HH:MM|minutes|<placeId or the entryId of the first visit>|again, or ADDNEW|date|HH:MM|minutes|name|address|again (e.g. for the day's hotel). An ORDER list should contain every stop the traveler named, in their order, and ONLY those: stops the traveler did not mention keep their order and time, even when they come earlier in the day (e.g. hotel check-in before the first named stop). Never re-time or re-order unmentioned stops to make room.",
    "If the earlier conversation shows the app asked when an earlier stop really happened and the traveler now answers, SET that stop to the answered time and send the traveler's previous ORDER again.",
    "Hotel check-in/luggage drop items can be moved with SET when the traveler says when they actually did it; keep them before the day's visits they came before.",
    "Rules: prefer the traveler's saved places when one fits. New places must really exist: search the web, prefer well reviewed ones near the day's hotel or neighbouring stops, give their real address. Do not touch flights, hotel steps, reservations, MUST or visited stops unless the traveler asks about them. Plan around flights, hotel check-in/out and reservations. Keep local times, avoid overlaps, leave travel time between stops. Use entryId values exactly as given.",
    "Follow the traveler's own conditions in trip.notes. Time of day matters: pubs/bars/view bars in the evening, brunch in the morning, takeaway or dessert stops short. The goal is many good places, efficiently and at the right time, not just nearby ones.",
    "'A 뒤에 B', 'A 다음에 B', 'A 앞에 B', 'A랑 C 사이에 B': A (and C) are only reference points. ADD B with a time between A and its next stop (a small overlap is fine; the app keeps the order). NEVER SET/ORDER A or any other stop to make room unless the traveler asked. A chain ('A 뒤에 B, B 뒤에 C') means A → B → C, each ADD right after the one before. Names may be Korean nicknames or shortened (듁스 = Dukes, 플린더스 = Flinders, 김렛 = Gimlet): match them by sound against the itinerary and saved places. A saved place that is already on another day can be added again: ADD with its placeId or that stop's entryId. Use ADDNEW only when it is in neither.",
    "Moving a stop to another day: check its `open` for that date first and never move it to a date shown CLOSED; pick an open day that fits the route and say why in REPLY.",
    "If the traveler says the schedule did not change, believe them: compare with the itinerary JSON (the only truth) and send the commands now. Never answer that something is already changed unless the JSON shows it.",
    "Earlier conversation (context only). reallyChanged is what was actually saved; anything an app reply claims beyond it did NOT happen. The app's earlier replies may be OUTDATED or WRONG (older app versions refused past dates and protected stops): never repeat a refusal or a claim from them; check the itinerary JSON instead. " +
      JSON.stringify(
        history.slice(-8).map((t) =>
          t.role === "user"
            ? { traveler: t.text.slice(0, 500) + (t.files?.length ? ` [첨부: ${filesLabel(t.files)}]` : "") }
            : { app: t.text.slice(0, 200), reallyChanged: t.changes?.length ? t.changes.slice(0, 8) : "nothing" },
        ),
      ),
    "Traveler message: " + message.slice(0, 1000),
    "ANSWER FORMAT (strict): `action` holds ONLY a pipe command, never a sentence. A new activity that is not a saved place (a run, a walk, a market) is ADDNEW with a short name and the address or area. A saved place that is not on that day yet is ADD with its placeId; one already on the itinerary moves with SET. Always end with one REPLY. Example: {\"suggestions\":[{\"type\":\"ADD\",\"action\":\"ADDNEW|2026-12-20|08:00|60|하이드파크 러닝|Hyde Park, Elizabeth St, Sydney NSW\",\"reason\":\"아침 러닝\"},{\"type\":\"MOVE\",\"action\":\"SET|e7|2026-12-20|09:15|60\",\"reason\":\"러닝 후 빵집\"},{\"type\":\"WARNING\",\"action\":\"REPLY|20일 8시에 하이드파크 러닝을 넣고 A.P. Bakery를 9:15로 옮겼어요.\",\"reason\":\"\"}]}",
  ].join("\n");
  return {
    trip: {
      name: trip.name,
      city: trip.city,
      country: trip.country,
      start: trip.start,
      end: trip.end,
      stays: c?.stays.map((s) => ({
        name: s.name,
        address: s.query,
        checkIn: `${s.checkIn} ${s.inTime}`,
        checkOut: `${s.checkOut} ${s.outTime}`,
      })),
      flights: c?.flights
        .filter((f) => !f.pending)
        .map((f) => ({
          kind: f.kind,
          flight: [f.airline, f.number].filter(Boolean).join(" ") || undefined,
          from: f.fromAirport,
          to: f.toAirport,
          depart: f.departDate ? `${f.departDate} ${f.departTime || ""}`.trim() : undefined,
          arrive: f.arriveDate ? `${f.arriveDate} ${f.arriveTime || ""}`.trim() : undefined,
          date: f.date,
          time: f.time,
          airport: f.query,
        })),
      notes: c?.notes,
    },
    itinerary: days,
    places,
    request,
    protectMust: true,
    verifyHours: true,
  };
}

type Leg = { date: string; time: string; name: string; query: string; key: string };
/** The departure and arrival steps of every registered flight, as the traveler would write them. */
function flightLegs(trip: Trip): Leg[] {
  return (trip.planning?.flights || [])
    .filter((f) => !f.pending)
    .flatMap((f) => {
      const code = [f.airline, f.number].filter(Boolean).join(" ") || "항공편";
      const route = [f.fromAirport, f.toAirport].filter(Boolean).join(" → ");
      const dep =
        f.departDate && f.departTime
          ? { date: f.departDate, time: f.departTime }
          : f.kind !== "arrival"
            ? { date: f.date, time: f.time }
            : undefined;
      const arr =
        f.arriveDate && f.arriveTime
          ? { date: f.arriveDate, time: f.arriveTime }
          : f.kind === "arrival"
            ? { date: f.date, time: f.time }
            : undefined;
      const legs: Leg[] = [];
      if (dep)
        legs.push({ ...dep, name: `출발 · ${code}${route ? ` ${route}` : ""}`, query: f.fromAirport || (f.kind !== "arrival" ? f.query : ""), key: `${f.number || f.id}-dep` });
      if (arr)
        legs.push({ ...arr, name: `도착 · ${code}${route ? ` ${route}` : ""}`, query: f.toAirport || (f.kind === "arrival" ? f.query : ""), key: `${f.number || f.id}-arr` });
      return legs.filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.date) && Number.isFinite(minutes(l.time)));
    });
}
/** The traveler's own words point at this stop's day (21일, 12/21, 2026-12-21) or at the stop by name. */
export function movedOnPurpose(message: string, date: string, name: string): boolean {
  const m = Number(date.slice(5, 7)),
    d = Number(date.slice(8, 10));
  const day = new RegExp(`(^|[^\\d])(0?${m}\\s*[/.월]\\s*)?0?${d}\\s*일|(^|[^\\d])0?${m}\\s*[/.]\\s*0?${d}(?!\\d)`);
  if (message.includes(date) || day.test(message)) return true;
  const bare = name.replace(/[\s·]/g, "");
  if (/^(아침|점심|저녁|휴식|브런치|식사|카페)$/.test(bare) || bare.length < 2) return false;
  const said = squash(message);
  if (said.includes(squash(name))) return true;
  // "kohi no deshi" for "Kōhī no Deshi", or one distinctive word of the name ("lune" for "Lune Croissanterie").
  const generic = /^(the|cafe|caf|coffee|bar|bakery|restaurant|kitchen|house|shop|store|market|and|melbourne|sydney|카페|커피|식당)$/;
  return name
    .split(/[\s·・,&()/-]+/)
    .map(squash)
    .some((w) => w.length >= 3 && !generic.test(w) && said.includes(w));
}
const squash = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s·・.,'"()\-]/g, "");
/** "18일", "12/18" or "2026-12-18" in a sentence, as a trip date. */
function dateIn(trip: Trip, text: string) {
  const iso = text.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (iso) return iso;
  const md = text.match(/(\d{1,2})\s*[/월]\s*(\d{1,2})/);
  const day = md ? Number(md[2]) : Number(text.match(/(\d{1,2})\s*일/)?.[1]);
  if (!day) return "";
  const hit = trip.days.find((d) => Number(d.date.slice(8, 10)) === day && (!md || Number(d.date.slice(5, 7)) === Number(md[1])));
  return hit?.date || "";
}
const timeIn = (text: string) => {
  const m = text.match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
};

/**
 * The AI service sometimes answers in its own proposal format ({type, action: Korean sentence})
 * instead of the chat commands. Turn those sentences into commands by matching the stops they name,
 * and add registered flights straight from the traveler's flight data when asked.
 */
export function rescueOps(trip: Trip, data: unknown, message = "") {
  const list = (data as { suggestions?: unknown })?.suggestions;
  const ops: { action: string; reason: string }[] = [];
  const hasCommand = /(SET|SWAPNEW|SWAP|ADDNEW|ADD|DROP|ORDER|PART|MEAL|SKIP|TAG|DESC)\s*\|/i;
  const items = trip.days.flatMap((d) => d.items.map((e) => ({ date: d.date, e })));
  const named = (text: string) => {
    const t = squash(text);
    return items
      .filter(({ e }) => squash(e.name).length >= 2 && t.includes(squash(e.name)))
      .sort((a, b) => b.e.name.length - a.e.name.length)[0];
  };
  const legs = flightLegs(trip);
  const legsIn = (text: string) => {
    const t = squash(text);
    return legs.filter((l) => {
      const num = l.key.split("-")[0];
      return num && /\d/.test(num) && t.includes(squash(num));
    });
  };
  const flightOps = new Set<string>();
  const addLeg = (l: Leg) => {
    if (flightOps.has(l.key)) return;
    flightOps.add(l.key);
    ops.push({ action: `FLIGHT|${l.key}`, reason: "" });
  };
  if (Array.isArray(list))
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      const text = typeof r.action === "string" ? r.action : "";
      const fl = text.match(/FLIGHT\s*\|\s*([^|\s]+)/i)?.[1];
      if (fl) {
        legs.filter((l) => squash(l.key) === squash(fl) || squash(l.key.split("-")[0]) === squash(fl)).forEach(addLeg);
        continue;
      }
      if (!text || hasCommand.test(text) || /^\s*REPLY\s*\|/i.test(text)) continue;
      // A sentence that says what was NOT done is not a command.
      if (/(않|말고|없[어었]|못\s?[했하]|불가|could not|cannot)/i.test(text)) continue;
      const type = String(r.type || "").toUpperCase();
      const reason = typeof r.reason === "string" ? r.reason : "";
      const drop = type === "DROP" || /(빼|삭제|제거|지워)/.test(text);
      const add = type === "ADD" || /(추가|넣)/.test(text);
      const move = type === "MOVE" || /(옮|이동|변경|바꿔|→)/.test(text);
      const flights = legsIn(text);
      if (add && flights.length) {
        const date = dateIn(trip, text);
        const pick = flights.filter((l) => !date || l.date === date);
        (pick.length ? pick : flights).forEach(addLeg);
        continue;
      }
      const hit = named(text);
      if (!hit) {
        const t = squash(text);
        const place = (add || move) && !drop
          ? savedPlaces(trip)
              .filter((p) => squash(p.name).length >= 2 && t.includes(squash(p.name)))
              .sort((a, b) => b.name.length - a.name.length)[0]
          : undefined;
        const date = dateIn(trip, text),
          time = timeIn(text);
        if (place && date && time) ops.push({ action: `ADD|${date}|${time}|60|${place.id}`, reason });
        continue;
      }
      if (drop && !add) ops.push({ action: `DROP|${hit.e.id}`, reason });
      else if (move) {
        const date = dateIn(trip, text) || hit.date,
          time = timeIn(text) || hit.e.time;
        if (date !== hit.date || time !== hit.e.time) ops.push({ action: `SET|${hit.e.id}|${date}|${time}|`, reason });
      }
    }
  // "항공편 박아줘 / 넣어줘": registered flights go in from the traveler's own flight data.
  if (legs.length && /(항공|비행|flight|탑승|[a-z]{2}\s?\d{2,4})/i.test(message) && /(박|넣|추가|등록|표시|보이|반영)/.test(message)) {
    const date = dateIn(trip, message);
    const byNumber = legsIn(message);
    const wantDep = /출발/.test(message) && !/도착/.test(message),
      wantArr = /도착/.test(message) && !/출발/.test(message);
    legs
      .filter((l) => (byNumber.length ? byNumber.includes(l) : true))
      .filter((l) => !date || l.date === date)
      .filter((l) => (!wantDep || l.key.endsWith("-dep")) && (!wantArr || l.key.endsWith("-arr")))
      .forEach(addLeg);
  }
  return { ops, legs };
}

/** The longest run of stops still in the same order: everything else is what moved. */
function keptInOrder(a: string[], b: string[]): Set<string> {
  const n = a.length,
    m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < n && j < m; )
    if (a[i] === b[j]) {
      out.add(a[i]);
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  return out;
}

/** The changes a person would notice on the schedule, in plain words. */
export function describeDiff(trip: Trip, before: Day[], after: Day[]): string[] {
  const out: string[] = [];
  const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  const where = new Map<string, { date: string; e: Entry }>();
  before.forEach((d) => d.items.forEach((e) => where.set(e.id, { date: d.date, e })));
  const now = new Map<string, { date: string; e: Entry }>();
  after.forEach((d) => d.items.forEach((e) => now.set(e.id, { date: d.date, e })));
  const partMoved: [string, string][] = [];
  const gone = [...where].filter(([id]) => !now.has(id)).map(([, b]) => b);
  const swapped = new Set<string>();
  for (const [id, a] of now) {
    const b = where.get(id);
    if (!b) {
      // Took the place of a stop that left the same slot: one line, "A → B".
      const was = gone.find((g) => g.date === a.date && g.e.time === a.e.time && !swapped.has(g.e.id));
      if (was) {
        swapped.add(was.e.id);
        out.push(`${was.e.name} → ${a.e.name} (${md(a.date)} ${partOfDay(a.e.time)})`);
      } else out.push(`${a.e.name} 넣음 (${md(a.date)} ${partOfDay(a.e.time)})`);
      continue;
    }
    if (b.date !== a.date) out.push(`${a.e.name} ${md(b.date)} → ${md(a.date)} ${partOfDay(a.e.time)}`);
    else if (partOfDay(b.e.time) !== partOfDay(a.e.time)) partMoved.push([a.e.name, `${a.e.name} ${partOfDay(b.e.time)} → ${partOfDay(a.e.time)}`]);
    const kb = entryActivity(b.e, trip),
      ka = entryActivity(a.e, trip);
    if (kb !== ka) out.push(`${a.e.name}: 분류 ${activityLabels[ka]}으로 (전: ${activityLabels[kb]})`);
    const lb = b.e.location?.description || b.e.note || "",
      la = a.e.location?.description || a.e.note || "";
    if (lb !== la) out.push(la ? `${a.e.name}: 설명 "${cut(la, 60)}"` : `${a.e.name}: 맞지 않던 설명 지움`);
  }
  for (const d of after) {
    const old = before.find((x) => x.date === d.date);
    if (!old) continue;
    const kind = (e: Entry) => entryActivity(e, trip);
    const mb = dayMeals(old, old.items, kind),
      ma = dayMeals(d, d.items, kind);
    for (const e of d.items) {
      if (mb[e.id] === ma[e.id] || !where.has(e.id)) continue;
      out.push(ma[e.id] ? `${e.name}: ${ma[e.id]} 칸으로` : `${e.name}: ${mb[e.id]} 칸에서 뺌`);
    }
    const skipB = old.skipMeals || [],
      skipA = d.skipMeals || [];
    for (const m of skipA) if (!skipB.includes(m)) out.push(`${md(d.date)} ${m} 건너뜀`);
    for (const m of skipB) if (!skipA.includes(m)) out.push(`${md(d.date)} ${m} 칸 다시 열기`);
    // A new order of the stops that were there before and are still there.
    const common = (items: Entry[]) => items.filter((e) => where.get(e.id)?.date === d.date && now.get(e.id)?.date === d.date).map((e) => e.id);
    const ob = common(old.items),
      oa = common(d.items);
    if (ob.join() !== oa.join()) {
      // A stop whose neighbours on both sides changed is the one that moved: say where it went.
      const stay = keptInOrder(ob, oa);
      const moved = oa.filter((id) => !stay.has(id));
      if (moved.length && moved.length <= 3)
        for (const id of moved) {
          const i = d.items.findIndex((e) => e.id === id);
          const name = now.get(id)!.e.name;
          out.push(i > 0 ? `${name}: ${d.items[i - 1].name} 다음으로` : `${name}: 맨 앞으로`);
        }
      else {
        const names = oa.map((id) => now.get(id)!.e.name);
        out.push(`${md(d.date)} 순서: ${names.slice(0, 8).join(" → ")}${names.length > 8 ? " …" : ""}`);
      }
    }
  }
  for (const g of gone) if (!swapped.has(g.e.id)) out.unshift(`${g.e.name} 뺌 (${md(g.date)})`);
  // "점심 → 오후" only when no line already says where the stop went.
  for (const [name, line] of partMoved) if (!out.some((o) => o.startsWith(name + ":"))) out.push(line);
  return [...new Set(out)];
}

export function applyItineraryChat(
  trip: Trip,
  data: unknown,
  today = localToday(),
  now = Date.now(),
  message = "",
  noOffer = false,
  // Days where an asked-for addition failed: moves there are left out, so a stop that was only the
  // reference point ("Gimlet 뒤에") never moves on its own.
  holdMovesOn?: Set<string>,
): ItineraryChatResult {
  const rescued = rescueOps(trip, data, message);
  // FLIGHT commands are read by rescueOps; they are not words for the traveler.
  const ops = [...suggestionsOf(data).filter((o) => !/^NOTE\|\s*FLIGHT\s*\|/i.test(o.action)), ...rescued.ops];
  let days: Day[] = trip.days.map((d) => ({ ...d, items: [...d.items] }));
  const pool = new Map(savedPlaces(trip).map((p) => [p.id, p]));
  const open = new Set(trip.days.map((d) => d.date));
  const outOfTrip = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || open.has(date)) return false;
    questions.push(
      `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}은 이 여행 날짜(${trip.start} ~ ${trip.end}) 밖이라 넣을 칸이 없어요. 여행 정보에서 시작일이나 종료일을 그날까지 늘리면 바로 넣을 수 있어요.`,
    );
    return true;
  };
  const changes: string[] = [];
  const skipped: string[] = [];
  let reply = "";
  const notes: string[] = [];
  const questions: string[] = [];
  let seq = 0;
  const touched: { date: string; time: string; id?: string }[] = [];
  // What a stop is for, as the row shows it: kept in step with meal changes (see the end of the loop).
  const mealed = new Map<string, Meal>(),
    unmealed = new Set<string>(),
    retagged = new Set<string>(),
    redescribed = new Set<string>();
  const replaceEntry = (id: string, patch: Partial<Entry>) =>
    (days = days.map((d) => ({ ...d, items: d.items.map((e) => (e.id === id ? ({ ...e, ...patch } as Entry) : e)) })));
  // Summaries say the part of the day (점심, 저녁…), not a clock time.
  const label = (date: string, time: string) =>
    `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ${partOfDay(time)}`;
  const dur = (v: string | undefined, fallback?: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 15 && n <= 600 ? n : fallback;
  };
  // A stop swapped out earlier in this answer: later commands about it mean its replacement.
  const replacedBy = new Map<string, string>();
  const locate = (raw: string) => {
    const id = replacedBy.get(raw) || raw;
    for (const d of days) {
      const entry = d.items.find((e) => e.id === id);
      if (entry && open.has(d.date)) return { date: d.date, entry };
    }
    return undefined;
  };
  // A saved place may be on the itinerary on other days too (one place, several days); an entry id
  // stands for that entry's place.
  const freePlace = (id: string) => {
    const p = pool.get(id);
    if (p) return p;
    const e = days.flatMap((d) => d.items).find((x) => x.id === id);
    if (!e) return undefined;
    const saved = pool.get(e.placeId || e.location?.placeId || "");
    if (saved) return { ...saved, name: e.name };
    return (e.location?.query ? { id: e.placeId || e.location.placeId || "", name: e.name, query: e.location.query, category: undefined } : undefined);
  };
  const failedAdd = new Set<string>();
  const nameOf = (raw: string) => pool.get(raw)?.name || days.flatMap((d) => d.items).find((e) => e.id === raw)?.name || raw;
  const without = (id: string) =>
    (days = days.map((d) => ({ ...d, items: d.items.filter((e) => e.id !== id) })));
  const insert = (date: string, entry: Entry) =>
    (days = days.map((d) =>
      d.date === date
        ? { ...d, items: [...d.items, entry].sort((a, b) => a.time.localeCompare(b.time)) }
        : d,
    ));
  const placeEntry = (
    base: { id: string; time: string; durationMinutes?: number },
    next: { name: string; query: string; placeId?: string; category?: string },
    reason: string,
  ): Entry => ({
    id: base.id,
    time: base.time,
    name: next.name,
    ...(base.durationMinutes ? { durationMinutes: base.durationMinutes } : {}),
    ...(next.placeId ? { placeId: next.placeId } : {}),
    tag: inferActivity(next.name, next.category),
    ...(next.query
      ? {
          location: {
            label: next.name,
            query: next.query,
            description: reason,
            ...(next.placeId ? { placeId: next.placeId } : {}),
          },
        }
      : {}),
  });
  const target = (op: string, f: string[]): { name: string; query: string; placeId?: string; category?: string } | undefined => {
    if (op === "SWAP") {
      const p = freePlace(f[0] || "");
      return p ? { name: p.name, query: p.query, placeId: p.id || undefined, category: p.category } : undefined;
    }
    const name = cut(f[0], 80),
      query = cut(f[1], 300);
    // A name the traveler gave is enough; an address, when known, lets the map find it.
    return name.length >= 1 ? { name, query: query.length >= 4 ? query : "" } : undefined;
  };
  for (const { action, reason } of ops) {
    const [kind, ...f] = action.split("|").map((v) => v.trim());
    if (kind === "FLIGHT") {
      const leg = rescued.legs.find((l) => l.key === f[0]);
      if (!leg || outOfTrip(leg.date)) continue;
      const day = days.find((d) => d.date === leg.date);
      const code = leg.key.split("-")[0];
      const twin = day?.items.find(
        (e) => sameFlightStep(e, { id: `chat-flight-${leg.key}-`, name: "", time: "" }, trip) || e.time === leg.time && (/항공|flight/i.test(e.name) || (code.length > 2 && squash(e.name).includes(squash(code)))),
      );
      if (!day || twin) {
        if (twin) notes.push(`${label(leg.date, leg.time)} ${twin.name}은 이미 일정에 있어요.`);
        continue;
      }
      insert(leg.date, {
        id: `chat-flight-${leg.key}-${now.toString(36)}`,
        time: leg.time,
        name: leg.name,
        tag: "transport",
        ...(leg.query ? { location: { label: leg.name, query: leg.query, description: "등록한 항공권" } } : {}),
      } as Entry);
      changes.push(`${label(leg.date, leg.time)} ${leg.name} 넣음`);
      continue;
    }
    const op = kind.toUpperCase();
    if (op === "REPLY") {
      // Web-search citations ("([site](url))") are noise in a chat bubble.
      reply =
        cut(
          f
            .join("|")
            .replace(/\|+\s*$/, "")
            .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, "")
            .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"),
          600,
        ) || reason;
      continue;
    }
    if (op === "NOTE") {
      notes.push(cut(f.join("|"), 300));
      continue;
    }
    if (op === "PART" || op === "MEAL") {
      const at = locate(f[0] || "");
      const raw = (f[1] || "").trim();
      const meal: Meal | null = isMeal(raw) ? raw : /^(없음|none|off)$/i.test(raw) && op === "MEAL" ? null : (undefined as never);
      if (!at || meal === undefined) {
        skipped.push(action);
        continue;
      }
      days = days.map((d) => {
        if (d.date !== at.date) return d;
        const meals = dayMeals(d, d.items, (e) => entryActivity(e, trip));
        const next: Record<string, Meal> = {};
        for (const [k, v] of Object.entries(meals)) if (k !== at.entry.id && v !== meal) next[k] = v;
        if (meal) next[at.entry.id] = meal;
        return withMeals(d, d.items, next, (d.skipMeals || []).filter((m) => m !== meal));
      });
      if (meal) mealed.set(at.entry.id, meal);
      else unmealed.add(at.entry.id);
      changes.push(meal ? `${at.entry.name}: ${meal} 칸으로` : `${at.entry.name}: 식사 칸에서 뺌`);
      continue;
    }
    if (op === "TAG" || op === "DESC") {
      const at = locate(f[0] || "");
      const value = cut(f.slice(1).join("|"), 160).trim();
      if (!at || !value || (op === "TAG" && !activityTags.includes(value as ActivityTag))) {
        skipped.push(action);
        continue;
      }
      if (op === "TAG") {
        if (entryActivity(at.entry, trip) === value) continue;
        retagged.add(at.entry.id);
        replaceEntry(at.entry.id, { tag: value as ActivityTag, customTag: undefined });
        changes.push(`${at.entry.name}: 분류 ${activityLabels[value as ActivityTag]}`);
      } else {
        // Only the AI-written line changes; the traveler's own memo (note, or a line typed with +) stays.
        if (typedLine(at.entry)) {
          skipped.push(action);
          continue;
        }
        redescribed.add(at.entry.id);
        replaceEntry(at.entry.id, at.entry.location ? { location: { ...at.entry.location, description: value } } : { note: value });
        changes.push(`${at.entry.name}: 설명 "${value}"`);
      }
      continue;
    }
    if (op === "SKIP") {
      const [date, raw, onOff] = f.map((v) => (v || "").trim());
      const day = days.find((d) => d.date === date);
      if (!day || !isMeal(raw)) {
        skipped.push(action);
        continue;
      }
      const off = /^(off|no|false|열기)$/i.test(onOff || "");
      const skip = (day.skipMeals || []).filter((m) => m !== raw);
      if (!off) skip.push(raw);
      days = days.map((d) =>
        d.date === date ? withMeals(d, d.items, dayMeals(d, d.items, (e) => entryActivity(e, trip)), skip) : d,
      );
      changes.push(off ? `${label(date, "")} ${raw} 칸 다시 열기`.trim() : `${raw} 건너뛰기`);
      continue;
    }
    if (op === "SET") {
      const [id, date, time, mins] = f;
      if (outOfTrip(date)) continue;
      const at = locate(id || "");
      if (!at || !open.has(date) || !Number.isFinite(minutes(time))) {
        skipped.push(action);
        continue;
      }
      if (holdMovesOn?.has(date) || holdMovesOn?.has(at.date)) continue;
      // Moving a stop to another day only when the traveler asked for it: their message names the
      // day it is on now, or the stop itself (not a bare 점심/저녁/휴식). A pasted tour text is not that.
      if (date !== at.date && message.trim() && !movedOnPurpose(message, at.date, at.entry.name)) {
        notes.push(`${at.entry.name}을 ${label(date, "").trim() || date}로 옮기자는 제안은 말씀하신 게 아니라서 반영하지 않았어요.`);
        skipped.push(action);
        continue;
      }
      const pid = at.entry.placeId || at.entry.location?.placeId;
      if (date !== at.date && pid && closedOn(trip, pid, date)) {
        notes.push(`${at.entry.name}은 ${label(date, "").trim() || date}에 문을 닫아서 옮기지 않았어요.`);
        skipped.push(action);
        continue;
      }
      const d = dur(mins);
      without(at.entry.id);
      const { visitedOn: _visited, ...entry } = at.entry;
      insert(date, { ...(date === at.date ? at.entry : entry), time, ...(d ? { durationMinutes: d } : {}) });
      touched.push({ date, time, id: at.entry.id });
      changes.push(
        label(at.date, at.entry.time) === label(date, time)
          ? `${at.entry.name}: ${label(date, time)} 안에서 순서·시간 조정`
          : `${at.entry.name} ${label(at.date, at.entry.time)} → ${label(date, time)}`,
      );
      continue;
    }
    if (op === "DROP" || op === "SWAP" || op === "SWAPNEW") {
      const at = locate(f[0] || "");
      if (!at) {
        skipped.push(action);
        continue;
      }
      if (op === "DROP") {
        without(at.entry.id);
        touched.push({ date: at.date, time: at.entry.time });
        changes.push(`${label(at.date, at.entry.time)} ${at.entry.name} 뺌`);
        continue;
      }
      const next = target(op, f.slice(1));
      if (!next) {
        failedAdd.add(at.date);
        notes.push(`${at.entry.name} 자리에 넣을 곳(${cut(nameOf(f[1] || ""), 40)})을 찾지 못해 바꾸지 못했어요.`);
        skipped.push(action);
        continue;
      }
      const entry = placeEntry(
        { id: `chat-${now.toString(36)}-${seq++}`, time: at.entry.time, durationMinutes: at.entry.durationMinutes },
        next,
        reason || "대화에서 바꾼 장소예요.",
      );
      without(at.entry.id);
      insert(at.date, entry);
      replacedBy.set(at.entry.id, entry.id);
      touched.push({ date: at.date, time: at.entry.time, id: entry.id });
      changes.push(`${label(at.date, at.entry.time)} ${at.entry.name} → ${next.name}`);
      continue;
    }
    if (op === "ORDER") {
      const [date, list, start, end] = f;
      const day = days.find((d) => d.date === date);
      const ids = [...new Set((list || "").split(/[,\s]+/).filter(Boolean))];
      const items = ids.flatMap((id) => day?.items.filter((e) => e.id === id) || []);
      if (!day || !open.has(date) || items.length < 2) {
        skipped.push(action);
        continue;
      }
      if (holdMovesOn?.has(date)) continue;
      const a = minutes(start || ""),
        b = minutes(end || "");
      let times: number[];
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) {
        const step = (b - a) / (items.length - 1);
        times = items.map((_, i) => (i === items.length - 1 ? b : Math.round((a + step * i) / 5) * 5));
      } else times = items.map((e) => minutes(e.time)).sort((x, y) => x - y);
      // Stops the traveler did not mention keep their place and time. Whatever came before the
      // named run stays before it: if a stated time would jump ahead of one, the run starts
      // right after it instead (and we say so), never the other way round.
      const sortedDay = [...day.items].sort((x, y) => x.time.localeCompare(y.time));
      const firstPos = Math.min(...items.map((e) => sortedDay.findIndex((x) => x.id === e.id)));
      const ahead = sortedDay.slice(0, firstPos).filter((e) => !ids.includes(e.id));
      const floor = ahead.length ? Math.max(...ahead.map((e) => minutes(e.time)).filter(Number.isFinite)) + 5 : -1;
      if (Number.isFinite(floor) && times[0] < floor) {
        // Don't move the earlier stop on a guess: ask when it really happened.
        const prev = ahead.reduce((m, e) => (minutes(e.time) > minutes(m.time) ? e : m));
        const first = `${String(Math.floor(times[0] / 60)).padStart(2, "0")}:${String(times[0] % 60).padStart(2, "0")}`;
        questions.push(
          `말씀한 순서의 첫 시각(${first})이 그 앞 일정 "${prev.name}"(${prev.time})보다 일러요. ${prev.name}은 실제로 몇 시였어요? 알려 주시면 그 시각으로 당기고 말한 순서를 그대로 맞출게요.`,
        );
        continue;
      }
      for (let i = 1; i < times.length; i++) if (times[i] <= times[i - 1]) times[i] = times[i - 1] + 1;
      const clockOf = (n: number) =>
        `${String(Math.floor(Math.min(n, 1439) / 60)).padStart(2, "0")}:${String(Math.min(n, 1439) % 60).padStart(2, "0")}`;
      const moved = items.map((e, i) => ({ ...e, time: clockOf(times[i]) }));
      // The named stops become one run: unvisited stops caught inside it move after it.
      const lo = times[0],
        hi = times[times.length - 1];
      let after = hi;
      const outside = (day.items || [])
        .filter(
          (e) =>
            !ids.includes(e.id) &&
            !e.anchorKey &&
            !e.visitedOn &&
            !sideEffectLock(trip, date, e) &&
            minutes(e.time) > lo &&
            minutes(e.time) <= hi,
        )
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((e) => {
          after = Math.min(23 * 60 + 55, after + 30);
          changes.push(`${e.name} ${label(date, e.time)} → ${label(date, clockOf(after))} (말한 순서 뒤로)`);
          return { ...e, time: clockOf(after) };
        });
      moved.push(...outside);
      days = days.map((d) =>
        d.date === date
          ? {
              ...d,
              items: d.items
                .map((e) => moved.find((m) => m.id === e.id) || e)
                .sort((x, y) => x.time.localeCompare(y.time)),
            }
          : d,
      );
      changes.push(`${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} 순서: ${moved.map((e) => e.name).join(" → ")}`);
      continue;
    }
    if (op === "ADD" || op === "ADDNEW") {
      const [date, time, mins, ...args] = f;
      // "again": one more visit to a place this day already has (back to the hotel, the same café twice).
      const again = args.slice(1).some((v) => /^again$/i.test(v));
      const rest = args.filter((v, i) => !i || !/^again$/i.test(v));
      if (outOfTrip(date)) continue;
      const next = open.has(date) && Number.isFinite(minutes(time)) ? target(op === "ADD" ? "SWAP" : "SWAPNEW", rest) : undefined;
      if (!next) {
        if (open.has(date)) failedAdd.add(date);
        notes.push(
          op === "ADD" && rest[0] && !freePlace(rest[0])
            ? `${nameOf(rest[0])}: 저장한 곳에서 찾지 못해 넣지 못했어요.`
            : `${cut(rest[0] || "장소", 40)}: 넣을 날짜나 시각을 읽지 못해 넣지 못했어요.`,
        );
        skipped.push(action);
        continue;
      }
      // Asked twice? The stop is already there: move it instead of adding a copy. A second visit is
      // only a copy when it is at the very same time.
      const twin = days
        .find((d) => d.date === date)
        ?.items.find(
          (e) =>
            (!again || e.time === time) &&
            ((next.placeId && (e.placeId || e.location?.placeId) === next.placeId) || sameName(e.name, next.name)),
        );
      if (twin) {
        if (twin.time !== time) {
          const before = twin.time;
          days = days.map((d) =>
            d.date === date
              ? {
                  ...d,
                  items: d.items
                    .map((e) => (e.id === twin.id ? { ...e, time } : e))
                    .sort((a, b) => a.time.localeCompare(b.time)),
                }
              : d,
          );
          touched.push({ date, time, id: twin.id });
          changes.push(`${twin.name} ${label(date, before)} → ${label(date, time)}`);
        }
        continue;
      }
      const added = placeEntry(
        { id: `chat-${now.toString(36)}-${seq++}`, time, durationMinutes: dur(mins, 60) },
        next,
        reason || "대화에서 추가한 장소예요.",
      );
      insert(date, added);
      touched.push({ date, time, id: added.id });
      changes.push(`${label(date, time)} ${next.name} 추가`);
      continue;
    }
    skipped.push(action);
  }
  // A stop that left its meal slot should not still read 식사 with a "점심 …" line, and a stop put in a
  // meal slot should read 식사 (a café stays a café): the row must show what changed.
  const MEAL_WORDS = /(아침|점심|저녁|브런치|식사|먹)/;
  for (const id of unmealed) {
    const at = locate(id);
    if (!at) continue;
    if (!retagged.has(id) && entryActivity(at.entry, trip) === "meal") {
      const guess = inferActivity(at.entry.name, "");
      const tag: ActivityTag = /쇼핑|구경|윈도/.test(message) ? "shopping" : guess !== "meal" ? guess : "sightseeing";
      replaceEntry(id, { tag, customTag: undefined });
      changes.push(`${at.entry.name}: 분류 ${activityLabels[tag]}`);
    }
    const line = at.entry.location?.description || "";
    if (!redescribed.has(id) && !typedLine(at.entry) && MEAL_WORDS.test(line))
      replaceEntry(id, { location: { ...at.entry.location!, description: "" } });
  }
  for (const [id] of mealed) {
    const at = locate(id);
    if (!at || retagged.has(id)) continue;
    const kind = entryActivity(at.entry, trip);
    if (kind !== "meal" && kind !== "cafe") {
      replaceEntry(id, { tag: "meal", customTag: undefined });
      changes.push(`${at.entry.name}: 분류 식사`);
    }
  }
  // No REPLY from the AI: its own reasons say what it did better than a stock sentence.
  if (!reply && changes.length) {
    const said = [...new Set((Array.isArray((data as { suggestions?: unknown })?.suggestions) ? ((data as { suggestions: { reason?: unknown }[] }).suggestions) : [])
      .map((x) => (x && typeof x.reason === "string" ? x.reason.trim() : ""))
      .filter(Boolean))];
    reply = cut(said.slice(0, 3).join(" "), 400);
  }
  // What the traveler will see is what was saved: the list comes from the days before and after, not
  // from what the AI said or what each command meant to do. No difference means nothing changed.
  const same = JSON.stringify(trip.days) === JSON.stringify(days);
  const seen = same ? [] : describeDiff(trip, trip.days, days);
  if (same) changes.splice(0, changes.length);
  else if (seen.length) changes.splice(0, changes.length, ...seen);
  reply = questions.length
    ? [...(changes.length ? [reply || "일부는 바꿨어요."] : []), ...questions].join(" ")
    : finalReply(reply, notes, changes, skipped);
  let offer: ReflowOffer | undefined;
  // An addition that failed: say so, and keep the moves that only made room for it out of the schedule.
  if (failedAdd.size && !holdMovesOn) {
    const again = applyItineraryChat(trip, data, today, now, message, true, failedAdd);
    if (JSON.stringify(again.days) !== JSON.stringify(days)) return again;
  }
  if (!questions.length && touched.length && !noOffer && !skipped.length) {
    const first = [...touched].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    const keep = touched.filter((t) => t.date === first.date && t.id).map((t) => t.id!);
    const candidate = { date: first.date, after: first.time, keep };
    const n = reflowCandidates(trip, days, candidate).length;
    if (n >= 2) {
      offer = candidate;
      reply += `\n\n그다음 일정 ${n}곳도 동선 순서대로 다시 배치할까요? 예약이나 고정된 약속은 그대로 둬요.`;
    }
  }
  return { days, reply, changes, skipped, ...(offer ? { offer } : {}) };
}

export async function askItineraryChat(
  trip: Trip,
  message: string,
  history: ChatTurn[],
  focusDate?: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
  files?: ChatFile[],
) {
  const offer = pendingOffer(history);
  if (offer && NO.test(message))
    return { days: trip.days, reply: "알겠어요, 나머지 일정은 그대로 둘게요.", changes: [], skipped: [] };
  if (offer && (YES.test(message) || /재배치|동선/.test(message))) return reflowDay(trip, offer, signal, fetcher);
  const plain = buildItineraryChatRequest(trip, message, history, focusDate);
  const body = files?.length
    ? { ...plain, request: plain.request + "\n" + FILES_NOTE(files), attachments: attachmentsFor(files) }
    : plain;
  let data = await postChat(body, signal, fetcher);
  let result = applyItineraryChat(trip, data, localToday(), Date.now(), message);
  // The AI sometimes writes the change as a sentence. Ask once more for exactly those changes as commands.
  // (Sentences the app could act on itself still count: a retry usually gets the rest right too.)
  const prose = onlyProse(data);
  if (prose.length) {
    const retry = await postChat(
      {
        ...body,
        request:
          body.request +
          "\nYOUR PREVIOUS ANSWER wrote these changes as sentences, so nothing happened: " +
          JSON.stringify(prose.slice(0, 6)) +
          "\nReturn exactly those changes again, each as ONE pipe command in `action` (ADD/ADDNEW/SET/DROP/SWAP/ORDER/FLIGHT), plus one REPLY. No sentences in `action`.",
      },
      signal,
      fetcher,
    ).catch(() => undefined);
    if (retry) {
      const second = applyItineraryChat(trip, retry, localToday(), Date.now(), message);
      if (second.changes.length && second.changes.length >= result.changes.length) {
        data = retry;
        result = second;
      }
    }
  }
  return result;
}

/** Re-sequence the later stops of one day along the route, keeping their time slots. */
async function reflowDay(
  trip: Trip,
  offer: ReflowOffer,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<ItineraryChatResult> {
  const stops = reflowCandidates(trip, trip.days, offer);
  if (stops.length < 2)
    return { days: trip.days, reply: "다시 배치할 일정이 없어요. 남은 곳은 예약이나 고정 일정이에요.", changes: [], skipped: [] };
  const day = trip.days.find((d) => d.date === offer.date)!;
  const before = day.items.filter((e) => e.time <= offer.after && !stops.includes(e)).pop();
  const ask =
    `Re-sequence ONLY these stops of ${offer.date} into the most efficient route (least walking/transit back and forth), ` +
    `starting from ${before ? `"${before.name}" (${before.location?.query || ""}) at ${before.time}` : "the hotel"}: ` +
    JSON.stringify(stops.map((e) => ({ entryId: e.id, name: e.name, address: e.location?.query, time: e.time }))) +
    `. Also respect time of day and opening hours (cafés/brunch earlier, bars in the evening). Every other stop stays exactly as it is. ` +
    `Answer with ONE command ORDER|${offer.date}|<all ${stops.length} entryIds in the new order> (no start/end: they reuse the same time slots) and one REPLY in Korean saying the new order briefly.`;
  const data = await postChat(buildItineraryChatRequest(trip, ask, [], offer.date), signal, fetcher);
  const r = applyItineraryChat(trip, data, localToday(), Date.now(), "", true);
  if (!r.changes.length)
    return { ...r, reply: r.reply || "동선 순서를 정하지 못했어요. 다시 말해 주시면 한 번 더 해 볼게요." };
  return r;
}

/** A place found while travelling, added straight to a day (no AI, no rules). */
export function addQuickEntry(
  trip: Trip,
  date: string,
  input: {
    name: string;
    time: string;
    address?: string;
    note?: string;
    /** The saved place this stop is, so its memo, photo and hours come along. */
    place?: { id: string; category?: string; description?: string };
  },
  now = Date.now(),
): { days: Day[]; error: string } {
  const name = input.name.trim().slice(0, 80);
  const address = (input.address || "").trim().slice(0, 300);
  if (name.length < 1) return { days: trip.days, error: "장소 이름을 적어 주세요." };
  if (!Number.isFinite(minutes(input.time)))
    return { days: trip.days, error: "시간을 09:30처럼 적어 주세요." };
  if (!trip.days.some((d) => d.date === date))
    return { days: trip.days, error: "여행 날짜를 다시 골라 주세요." };
  const placeId = input.place?.id;
  const note = (input.note || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const entry: Entry = {
    id: `quick-${now.toString(36)}`,
    time: input.time,
    name,
    tag: inferActivity(name, input.place?.category),
    ...(placeId ? { placeId } : {}),
    ...(address
      ? {
          location: {
            label: name,
            query: address,
            description: placeId ? input.place?.description || "" : note,
            ...(placeId ? { placeId } : {}),
          },
          // A saved place keeps its own description; the line typed here belongs to this stop.
          ...(placeId && note ? { note } : {}),
        }
      : note
        ? { note }
        : {}),
  };
  return {
    days: trip.days.map((d) =>
      d.date === date
        ? { ...d, items: [...d.items, entry].sort((a, b) => a.time.localeCompare(b.time)) }
        : d,
    ),
    error: "",
  };
}

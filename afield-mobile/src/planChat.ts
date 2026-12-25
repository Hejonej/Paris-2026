// Chat-style fine tuning of an AI plan proposal ("19일엔 체크인하고 맛있는 브런치 먹고 싶어").
// The AI answers with a short Korean reply plus small edit operations on the CURRENT draft only;
// everything it does not mention stays exactly as proposed. Edits are applied locally and the
// rows they touch are marked `edited` (the traveler asked for them, so the strict generator
// checks such as "meals only in the lunch slot" do not apply to them).
import type { Trip } from "./data";
import { partOfDay } from "./timeOfDay";
import type { PlanDraft, PlanRow } from "./planner";
import { readyPlaces, minutes } from "./planner";
import { inferActivity } from "./activities";
import { PLAN_ENDPOINT } from "./aiPlanner";
import { recommendedTimes } from "./recommended";
import { attachmentsFor, filesLabel, type ChatFile } from "./chatFiles";

/** Tells the AI how to use what the traveler attached. */
export const FILES_NOTE = (files: ChatFile[]) =>
  `ATTACHED: the traveler sent ${filesLabel(files)} with this message (images / PDF / text after the trip data). Read them carefully: booking confirmations, tickets, screenshots of a place, a map or a post. Use what they show (place names, addresses, dates, times, booking times) to do what the message asks. A booking with a date and time becomes a stop at exactly that time. If the message is empty or vague, add what the attachment shows where it fits best and say so in REPLY. If you cannot read it, say so in REPLY.`;

export type ChatTurn = {
  role: "user" | "assistant";
  text: string;
  changes?: string[];
  /** Photos or files sent with the message (names only; the files are not kept). */
  files?: { kind: string; name: string }[];
  /** The app offered to re-sequence the rest of that day; the next yes/no answers it. */
  offer?: { date: string; after: string; keep: string[] };
};
export type ChatResult = {
  draft: PlanDraft;
  selected: string[];
  reply: string;
  changes: string[];
  skipped: string[];
};

const EDITABLE_ANCHORS = ["meal", "rest"];
export const cut = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

/** Anchors still shown in the proposal (not hidden or replaced by a chat edit). */
export function visibleAnchors(draft: PlanDraft) {
  const hidden = new Set(draft.hiddenAnchors || []);
  return draft.anchors.filter((a) => !hidden.has(a.id));
}

function usedPlaceIds(trip: Trip) {
  return new Set(
    trip.days.flatMap((d) =>
      d.items.flatMap((e) => {
        const id = e.placeId || e.location?.placeId;
        return id ? [id] : [];
      }),
    ),
  );
}

export function buildChatRequest(
  trip: Trip,
  draft: PlanDraft,
  selected: string[],
  message: string,
  history: ChatTurn[] = [],
) {
  const c = trip.planning;
  const must = new Set(c?.mustIds || []);
  const used = usedPlaceIds(trip);
  const inDraft = new Set(draft.rows.flatMap((r) => (r.placeId ? [r.placeId] : [])));
  const places = readyPlaces(trip)
    .filter((p) => !used.has(p.id))
    .sort((a, b) => Number(inDraft.has(b.id)) - Number(inDraft.has(a.id)))
    .slice(0, 220)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      address: p.query,
      inProposal: inDraft.has(p.id),
      must: must.has(p.id),
      ...(recommendedTimes(trip, p.id) ? { recommendedByPosts: recommendedTimes(trip, p.id) } : {}),
    }));
  const dates = [...new Set([...draft.rows, ...draft.anchors].map((r) => r.date))].sort();
  const itinerary = trip.days
    .filter((d) => dates.includes(d.date))
    .map((d) => ({
      date: d.date,
      fixedExisting: d.items.map((e) => ({ time: e.time, name: e.name })),
      proposal: [
        ...draft.rows
          .filter((r) => r.date === d.date)
          .map((r) => ({
            rowId: r.id,
            time: r.time,
            minutes: r.duration || undefined,
            name: r.name,
            category: r.tag,
            placeId: r.placeId,
            must: !!r.placeId && must.has(r.placeId),
            checked: selected.includes(r.id),
          })),
        ...visibleAnchors(draft)
          .filter((a) => a.date === d.date)
          .map((a) => ({
            rowId: a.id,
            time: a.time,
            minutes: a.duration,
            name: a.name,
            kind: a.kind,
            editable: EDITABLE_ANCHORS.includes(a.kind),
          })),
      ].sort((a, b) => a.time.localeCompare(b.time)),
    }));
  const request = [
    "CHAT MODE. These chat instructions replace your default engine rules (Suggested Changes, the type field): do what the traveler explicitly asks, using the operations below. The proposal JSON is the only source of truth.",
    "You are Afield's travel planning chat. The traveler is reviewing a PROPOSED itinerary and asks, in Korean, for small targeted changes.",
    "Change ONLY what the message asks for; everything else stays exactly as proposed. Never regenerate the whole plan.",
    "Return JSON {\"suggestions\":[...]} where every suggestion has a pipe-separated `action` string (one operation each) and a short Korean `reason`:",
    "REPLY|<friendly Korean answer, 1-3 sentences, say what you changed and anything you could not do; name the part of the day (아침/점심/오후/저녁/밤), not clock times, except for bookings, flights and hotel check-in/out> (exactly one, always)",
    "SET|rowId|YYYY-MM-DD|HH:MM|minutes  (move/resize a proposal row or an editable meal/rest slot)",
    "SWAP|rowId|placeId  (replace a row or editable meal/rest slot with a SAVED place from `places`, same time)",
    "SWAPNEW|rowId|place name|full street address  (replace with a REAL place you found with web search; only when no saved place fits)",
    "ADD|YYYY-MM-DD|HH:MM|minutes|placeId  (add a saved place)",
    "ADDNEW|YYYY-MM-DD|HH:MM|minutes|place name|full street address  (add a real place found with web search)",
    "DROP|rowId  (remove a proposal row or an editable meal/rest slot)",
    "Rules: prefer the traveler's saved places when one fits. New places must really exist: search the web, prefer well reviewed ones close to the day's hotel/previous stop, and give their real address in the trip's city. Never DROP or SWAP away a must place (you may move it). Flights, hotel check-in/out, fixed reservations and fixedExisting items cannot change; plan around them (e.g. a meal after hotel check-in starts after that time). Keep times in local time, avoid overlaps, leave travel time between stops. Use rowId values exactly as given.",
    "Follow the traveler's own conditions in trip.notes. Time of day matters: pubs/bars/view bars in the evening, brunch in the morning, takeaway or dessert stops short. The goal is many good places, efficiently and at the right time, not just nearby ones.",
    "Earlier conversation (context only; the app's earlier replies may be outdated, so check the JSON instead of repeating them): " +
      JSON.stringify(history.slice(-6).map((t) => (t.role === "user" ? { traveler: t.text.slice(0, 400) + (t.files?.length ? ` [첨부: ${filesLabel(t.files)}]` : "") } : { app: t.text.slice(0, 200) }))),
    "Traveler message: " + message.slice(0, 1000),
    "ANSWER FORMAT (strict): `action` holds ONLY one pipe command from the list above, never a sentence (a sentence changes nothing). A new activity that is not a saved place (a run, a walk, a market) is ADDNEW with a short name and the address or area. Always end with one REPLY|<Korean answer>.",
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
        .map((f) => ({ kind: f.kind, date: f.date, time: f.time, airport: f.query })),
      notes: c?.notes,
    },
    itinerary,
    places,
    request,
    protectMust: true,
    verifyHours: true,
  };
}

/** Prose the AI wrote where a command belonged (nothing but REPLY/sentences): worth one retry. */
export function onlyProse(data: unknown) {
  const ops = suggestionsOf(data);
  const real = ops.filter((o) => !/^(REPLY|NOTE)\|/i.test(o.action));
  const prose = ops.filter((o) => /^NOTE\|/i.test(o.action)).map((o) => o.action.slice(5));
  return real.length ? [] : prose;
}

export function suggestionsOf(data: unknown): { action: string; reason: string }[] {
  const list = (data as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(list)) throw Error("AI 응답을 이해하지 못했어요. 다시 말해 주세요.");
  const ops = /(REPLY|SET|SWAPNEW|SWAP|ADDNEW|ADD|DROP|ORDER|PART|MEAL|SKIP|TAG|DESC)\s*\|/i;
  return list.slice(0, 40).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const s = item as Record<string, unknown>;
    const reason = cut(s.reason, 200);
    const raw = typeof s.action === "string" ? s.action : "";
    const at = raw.search(ops);
    // Some answers put prose before the command, or only prose: keep prose as a possible reply.
    if (at >= 0) return [{ action: raw.slice(at).trim(), reason }];
    return raw.trim() ? [{ action: `NOTE|${raw.trim()}`, reason }] : [];
  });
}

export function applyChatEdits(
  trip: Trip,
  draft: PlanDraft,
  selected: string[],
  data: unknown,
  now = Date.now(),
): ChatResult {
  const ops = suggestionsOf(data);
  const must = new Set(trip.planning?.mustIds || []);
  const pool = new Map(readyPlaces(trip).map((p) => [p.id, p]));
  const used = usedPlaceIds(trip);
  const dates = new Set(trip.days.map((d) => d.date));
  let rows = [...draft.rows];
  let unplaced = [...draft.unplaced];
  const hidden = new Set(draft.hiddenAnchors || []);
  const picked = new Set(selected);
  const changes: string[] = [];
  const skipped: string[] = [];
  let reply = "";
  const notes: string[] = [];
  let seq = 0;
  const newId = () => `chat-${now.toString(36)}-${seq++}`;
  const label = (r: { date: string; time: string }) =>
    `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} ${partOfDay(r.time)}`;
  const validTime = (t: string) => Number.isFinite(minutes(t));
  const dur = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 15 && n <= 600 ? n : fallback;
  };
  const freePlace = (id: string) => {
    const p = pool.get(id);
    if (!p || used.has(p.id) || rows.some((r) => r.placeId === p.id)) return undefined;
    return p;
  };
  const release = (row: PlanRow, why: string) => {
    if (row.placeId && !unplaced.some((u) => u.id === row.placeId))
      unplaced.push({ id: row.placeId, name: row.name, reason: why });
  };
  const claim = (placeId?: string) => {
    if (placeId) unplaced = unplaced.filter((u) => u.id !== placeId);
  };
  const find = (id: string) => {
    const row = rows.find((r) => r.id === id);
    if (row) return { row, anchor: undefined };
    const anchor = draft.anchors.find(
      (a) => a.id === id && !hidden.has(a.id) && EDITABLE_ANCHORS.includes(a.kind),
    );
    return { row: undefined, anchor };
  };
  const put = (row: PlanRow) => {
    rows.push(row);
    picked.add(row.id);
  };
  const replaceWith = (
    target: ReturnType<typeof find>,
    next: { name: string; query?: string; placeId?: string; category?: string },
    reason: string,
  ) => {
    const base = target.row || target.anchor!;
    const tag =
      target.anchor?.kind === "meal"
        ? "meal"
        : target.anchor?.kind === "rest"
          ? "cafe"
          : inferActivity(next.name, next.category);
    const row: PlanRow = {
      id: target.row ? target.row.id : newId(),
      date: base.date,
      time: base.time,
      duration: target.row ? target.row.duration : base.duration,
      kind: "place",
      name: next.name,
      query: next.query,
      placeId: next.placeId,
      reason: reason || "대화에서 바꾼 장소예요.",
      tag,
      edited: true,
    };
    if (target.row) {
      release(target.row, "대화에서 다른 장소로 바꿨어요.");
      rows = rows.map((r) => (r.id === row.id ? row : r));
      picked.add(row.id);
    } else {
      hidden.add(target.anchor!.id);
      put(row);
    }
    claim(next.placeId);
    changes.push(`${label(row)} ${base.name} → ${next.name}`);
  };
  for (const { action, reason } of ops) {
    const [kind, ...f] = action.split("|").map((v) => v.trim());
    const op = kind.toUpperCase();
    if (op === "REPLY") {
      reply = cut(f.join("|"), 600) || reason;
      continue;
    }
    if (op === "NOTE") {
      notes.push(cut(f.join("|"), 300));
      continue;
    }
    if (op === "SET") {
      const [id, date, time, mins] = f;
      const t = find(id || "");
      if ((!t.row && !t.anchor) || !dates.has(date) || !validTime(time)) {
        skipped.push(action);
        continue;
      }
      if (t.row) {
        const before = label(t.row);
        const row = { ...t.row, date, time, duration: dur(mins, t.row.duration), edited: true as const };
        rows = rows.map((r) => (r.id === row.id ? row : r));
        changes.push(`${t.row.name} ${before} → ${label(row)}`);
      } else {
        const a = t.anchor!;
        hidden.add(a.id);
        const row: PlanRow = {
          id: newId(),
          date,
          time,
          duration: dur(mins, a.duration),
          kind: "place",
          name: a.name,
          reason: reason || a.reason,
          tag: a.kind === "meal" ? "meal" : "cafe",
          edited: true,
        };
        put(row);
        changes.push(`${a.name} ${label(a)} → ${label(row)}`);
      }
      continue;
    }
    if (op === "DROP") {
      const t = find(f[0] || "");
      if (t.row) {
        if (t.row.placeId && must.has(t.row.placeId)) {
          skipped.push(`${t.row.name}: 꼭 가기 장소라 빼지 않았어요`);
          continue;
        }
        rows = rows.filter((r) => r.id !== t.row!.id);
        picked.delete(t.row.id);
        release(t.row, "대화에서 뺐어요.");
        changes.push(`${label(t.row)} ${t.row.name} 뺌`);
      } else if (t.anchor) {
        hidden.add(t.anchor.id);
        changes.push(`${label(t.anchor)} ${t.anchor.name} 뺌`);
      } else skipped.push(action);
      continue;
    }
    if (op === "SWAP" || op === "SWAPNEW") {
      const t = find(f[0] || "");
      if (!t.row && !t.anchor) {
        skipped.push(action);
        continue;
      }
      if (t.row?.placeId && must.has(t.row.placeId)) {
        skipped.push(`${t.row.name}: 꼭 가기 장소라 바꾸지 않았어요`);
        continue;
      }
      if (op === "SWAP") {
        const p = freePlace(f[1] || "");
        if (!p) {
          skipped.push(action);
          continue;
        }
        replaceWith(t, { name: p.name, query: p.query, placeId: p.id, category: p.category }, reason);
      } else {
        const name = cut(f[1], 80),
          address = cut(f[2], 300);
        if (name.length < 2 || address.length < 4) {
          skipped.push(action);
          continue;
        }
        replaceWith(t, { name, query: address }, reason);
      }
      continue;
    }
    if (op === "ADD" || op === "ADDNEW") {
      const [date, time, mins, ...rest] = f;
      if (!dates.has(date) || !validTime(time) || rows.length >= 100) {
        skipped.push(action);
        continue;
      }
      let next: { name: string; query?: string; placeId?: string; category?: string } | undefined;
      if (op === "ADD") {
        const p = freePlace(rest[0] || "");
        if (p) next = { name: p.name, query: p.query, placeId: p.id, category: p.category };
      } else {
        const name = cut(rest[0], 80),
          address = cut(rest[1], 300);
        if (name.length >= 2 && address.length >= 4) next = { name, query: address };
      }
      if (!next) {
        skipped.push(action);
        continue;
      }
      const row: PlanRow = {
        id: newId(),
        date,
        time,
        duration: dur(mins, 60),
        kind: "place",
        name: next.name,
        query: next.query,
        placeId: next.placeId,
        reason: reason || "대화에서 추가한 장소예요.",
        tag: inferActivity(next.name, next.category),
        edited: true,
      };
      put(row);
      claim(next.placeId);
      changes.push(`${label(row)} ${row.name} 추가`);
      continue;
    }
    skipped.push(action);
  }
  reply = finalReply(reply, notes, changes, skipped);
  const ids = new Set(rows.map((r) => r.id));
  return {
    draft: {
      ...draft,
      rows,
      unplaced,
      hiddenAnchors: [...hidden],
    },
    selected: [...picked].filter((id) => ids.has(id)),
    reply,
    changes,
    skipped,
  };
}

export function finalReply(reply: string, notes: string[], changes: string[], skipped: string[]) {
  const why = notes.slice(0, 2).join(" ");
  const explains = (t: string) => /(않았|않아|못\s?했|못\s?해|없어|없습니다|휴무|닫|그대로)/.test(t);
  const claims = (t: string) =>
    /(했어요|했습니다|바꿨|옮겼|넣었|뺐|표시했|정했|두었|뒀어요|추가했|수정했|바뀌었|반영|되어 있|돼 있)/.test(t);
  // The schedule is the truth: lead with what really happened, never with an AI sentence that claims more.
  if (!changes.length) {
    if (reply && explains(reply) && !skipped.length) return reply;
    const head = "일정은 바뀌지 않았어요.";
    const reason =
      why ||
      (skipped.length
        ? `AI가 낸 수정 ${skipped.length}개가 일정에 맞지 않아 적용하지 못했어요.`
        : "AI가 일정을 바꾸는 명령을 보내지 않았어요.");
    const tail = reply && !claims(reply) ? ` ${reply}` : "";
    return `${head} ${reason}${tail} 장소 이름과 날짜를 함께 다시 말해 주시면 바로 해 볼게요.`.replace(/\s+/g, " ").trim();
  }
  if (skipped.length) {
    const reason = why || `AI가 낸 수정 ${skipped.length}개는 일정에 맞지 않아 적용하지 못했어요.`;
    return `일부만 바꿨어요. 바뀐 것은 아래 목록이에요. ${reason}`;
  }
  return reply || why || "요청하신 대로 바꿨어요.";
}

/** Sends a chat request to the planner Worker and returns its JSON (2 min limit). */
/**
 * The chat route on the app's own AI server: its answer format only allows pipe commands, so the AI
 * cannot answer with a sentence that changes nothing. The older planning route is the fallback.
 */
export const CHAT_ENDPOINT = "https://afield-claude-ai.luckyjungheywon.workers.dev/chat";

export async function postChat(
  body: unknown,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<unknown> {
  const withFiles = !!(body as { attachments?: unknown[] })?.attachments?.length;
  const strict = await postChatTo(CHAT_ENDPOINT, body, signal, fetcher).catch((e) => {
    if (signal?.aborted) throw e;
    if (withFiles) throw Error("붙인 사진이나 파일을 AI가 읽지 못했어요. 일정은 그대로예요. 잠시 뒤 다시 보내 주세요.");
    return undefined;
  });
  if (strict && Array.isArray((strict as { suggestions?: unknown }).suggestions)) return strict;
  // The older route cannot read photos or files: say so instead of answering without them.
  if (withFiles) throw Error("붙인 사진이나 파일을 AI가 읽지 못했어요. 잠시 뒤 다시 보내 주세요.");
  return postChatTo(PLAN_ENDPOINT, body, signal, fetcher);
}

async function postChatTo(
  endpoint: string,
  body: unknown,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 120000);
  try {
    const send = () =>
      fetcher(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    // Phone networks drop now and then (cafés, moving between cells): try once more before giving up.
    const response = await send().catch(async (e) => {
      if (controller.signal.aborted) throw e;
      await new Promise((r) => setTimeout(r, 1500));
      return send().catch(() => {
        throw Error("인터넷 연결이 잠깐 끊겼어요. 연결을 확인하고 다시 보내 주세요. 일정은 그대로예요.");
      });
    });
    if (!response.ok)
      throw Error("AI가 지금 응답하지 않아요. 잠시 후 다시 말해 주세요. 일정은 그대로예요.");
    return await response.json();
  } catch (e) {
    if (controller.signal.aborted)
      throw Error("응답이 너무 오래 걸려 멈췄어요. 일정은 그대로예요.");
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export async function askPlanChat(
  trip: Trip,
  draft: PlanDraft,
  selected: string[],
  message: string,
  history: ChatTurn[],
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
  files?: ChatFile[],
): Promise<ChatResult> {
  const body = buildChatRequest(trip, draft, selected, message, history);
  const data = await postChat(
    files?.length ? { ...body, request: body.request + "\n" + FILES_NOTE(files), attachments: attachmentsFor(files) } : body,
    signal,
    fetcher,
  );
  return applyChatEdits(trip, draft, selected, data);
}

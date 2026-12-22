import type { Trip } from "./data";
import { trips as sampleTrips } from "./data";
import { emptyInbox, validInbox } from "./inbox";
import type { InboxState } from "./inbox";

// Moving data between installs: Expo Go on the dev server, Expo Go opening a published update,
// and a real build each keep AsyncStorage in a separate place. A backup file carries trips and the
// share inbox across. Restoring only ever adds: nothing already on this device is removed or
// overwritten (a trip with the same id but different contents comes in as a separate copy).
export type Backup = {
  app: "afield";
  kind: "backup";
  version: 1;
  exportedAt: string;
  trips: Trip[];
  inbox: InboxState;
};
export function buildBackup(trips: Trip[], inbox: InboxState, now: string): Backup {
  return { app: "afield", kind: "backup", version: 1, exportedAt: now, trips, inbox };
}
export function backupFileName(now: string) {
  return `afield-backup-${now.slice(0, 16).replace(/[:T]/g, "-")}.json`;
}

export function parseBackup(
  text: string,
  validTrips: (v: unknown) => boolean,
): { ok: true; backup: Backup } | { ok: false; message: string } {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: "Afield 백업 파일이 아니에요. 내보낸 .json 파일을 골라 주세요." };
  }
  if (!raw || raw.app !== "afield" || raw.kind !== "backup")
    return { ok: false, message: "Afield 백업 파일이 아니에요. 내보낸 .json 파일을 골라 주세요." };
  if (raw.version !== 1) return { ok: false, message: "이 앱보다 새 버전에서 만든 백업이에요. 앱을 업데이트한 뒤 가져와 주세요." };
  if (!validTrips(raw.trips)) return { ok: false, message: "백업 안의 여행 정보가 손상됐어요. 다시 내보내 주세요." };
  const inbox = raw.inbox === undefined ? emptyInbox() : raw.inbox;
  if (!validInbox(inbox)) return { ok: false, message: "백업 안의 보관함 정보가 손상됐어요. 다시 내보내 주세요." };
  return { ok: true, backup: { ...raw, inbox } };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isUntouchedSample = (t: Trip) => sampleTrips.some((s) => s.id === t.id && same(s, t));

export function mergeTrips(current: Trip[], incoming: Trip[], stamp: string) {
  let next = [...current];
  let added = 0;
  let copies = 0;
  for (const t of incoming) {
    const i = next.findIndex((c) => c.id === t.id);
    if (i < 0) {
      next.push(t);
      added++;
    } else if (same(next[i], t)) {
      continue;
    } else if (isUntouchedSample(next[i])) {
      // The built-in example trip was never edited on this device: the backup's version wins.
      next[i] = t;
      added++;
    } else {
      let id = `${t.id}-restored-${stamp}`;
      while (next.some((c) => c.id === id)) id += "x";
      next.push({ ...t, id, name: `${t.name} (백업)` });
      copies++;
    }
  }
  return { trips: next, added, copies };
}
export function mergeInbox(current: InboxState, incoming: InboxState) {
  const items = [...current.items];
  let added = 0;
  for (const item of incoming.items)
    if (!items.some((i) => i.id === item.id)) {
      items.push(item);
      added++;
    }
  const library = [...current.library];
  for (const p of incoming.library)
    if (!library.some((x) => x.id === p.id)) {
      library.push(p);
      added++;
    }
  const shopping = [...(current.shopping || [])];
  for (const x of incoming.shopping || [])
    if (!shopping.some((s) => s.id === x.id)) {
      shopping.push(x);
      added++;
    }
  const tips = [...(current.tips || [])];
  for (const x of incoming.tips || [])
    if (!tips.some((t) => t.id === x.id)) {
      tips.push(x);
      added++;
    }
  items.sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1));
  return {
    inbox: { ...current, items, library, ...(shopping.length ? { shopping } : {}), ...(tips.length ? { tips } : {}) },
    added,
  };
}
// Photos and screenshots are files on the old install; their paths will not open here.
export function countFileLinks(b: Backup) {
  let n = 0;
  for (const t of b.trips) {
    if (t.coverUri) n++;
    for (const j of t.journal || []) if (j.photoUri) n++;
    for (const p of t.inspirations || []) n += p.capture?.media.length || 0;
  }
  for (const i of b.inbox.items) n += i.post.capture?.media.length || 0;
  for (const s of b.inbox.shopping || []) n += s.photos?.length || 0;
  return n;
}

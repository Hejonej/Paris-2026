// Hands a removal made on the place screen back to 가고 싶은 곳, so its 되돌리기 bar can show there.
import type { RemovedCandidate } from "./candidateEditing";

export type PendingUndo = { text: string; removed?: RemovedCandidate };
let pending: PendingUndo | undefined;

export function setPendingUndo(u: PendingUndo) {
  pending = u;
}

export function takePendingUndo() {
  const u = pending;
  pending = undefined;
  return u;
}

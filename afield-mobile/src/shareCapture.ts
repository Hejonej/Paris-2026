/**
 * Source-first capture model. Shared links are never treated as verified places.
 * No content scraping or remote upload occurs here.
 */
export type SharePayload = {
  text?: string | null;
  webUrl?: string | null;
  meta?: { title?: string | null } | null;
  files?: Array<{ path?: string; mimeType?: string; fileName?: string }> | null;
};
export type InboxItem = {
  id: string;
  createdAt: string;
  title: string;
  url: string;
  text: string;
  source: string;
  tripId?: string;
  note?: string;
  attachmentCount: number;
  needsAttachmentImport: boolean;
};
export const MAX_ITEMS = 1000;
const MAX_TEXT = 12000;
export function extractSafeUrl(text: string): string {
  const hit = text.match(/https?:\/\/[^\s<>"'\u2018\u2019\u201c\u201d]+/i)?.[0] || "";
  if (!hit) return "";
  try {
    const value = new URL(hit.replace(/[),.;!?\]]+$/, ""));
    return ["http:", "https:"].includes(value.protocol) && value.hostname
      ? value.toString()
      : "";
  } catch { return ""; }
}
export function normalizeShare(payload: SharePayload, at = new Date()): InboxItem | null {
  const text = String(payload.text || "").trim().slice(0, MAX_TEXT);
  const url = extractSafeUrl(String(payload.webUrl || "")) || extractSafeUrl(text);
  const files = payload.files || [];
  if (!text && !url && !files.length) return null;
  const source = url ? new URL(url).hostname.replace(/^www\./, "") : "직접 저장";
  const proposed = String(payload.meta?.title || "").trim();
  const title = (proposed || (url ? source : text.slice(0, 70)) || "공유한 콘텐츠").slice(0, 140);
  const id = "shared-" + at.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  return {
    id, createdAt: at.toISOString(), title, url, text, source,
    attachmentCount: files.length,
    // The native plugin may provide ephemeral file paths. Do not pretend they were preserved.
    needsAttachmentImport: files.length > 0,
  };
}
export function isDuplicate(a: InboxItem, b: InboxItem): boolean {
  if (a.url && b.url) return a.url === b.url;
  return !a.url && !b.url && !!a.text && a.text === b.text;
}
export function isInboxItem(v: unknown): v is InboxItem {
  if (!v || typeof v !== "object") return false;
  const x = v as InboxItem;
  return typeof x.id === "string" && typeof x.createdAt === "string" &&
    typeof x.title === "string" && typeof x.url === "string" &&
    typeof x.text === "string" && typeof x.source === "string" &&
    Number.isInteger(x.attachmentCount) && x.attachmentCount >= 0 &&
    typeof x.needsAttachmentImport === "boolean" &&
    (x.tripId === undefined || typeof x.tripId === "string") &&
    (x.note === undefined || typeof x.note === "string");
}

/**
 * A photo or file sent with a chat message (a booking screenshot, a restaurant capture, a PDF ticket).
 * Only sent to the AI with that message; never stored with the trip. The chat history keeps the name.
 */
export type ChatFile = {
  kind: "image" | "pdf" | "text";
  name: string;
  /** data: URL for images and PDFs, plain text for text files. */
  data: string;
  /** Shown in the composer before sending. */
  preview?: string;
};

export const CHAT_FILES_MAX = 4;
export const TEXT_MAX = 40_000;

/** What the request carries: the Worker turns these into image / file inputs for the AI. */
export function attachmentsFor(files: ChatFile[] | undefined) {
  return (files || []).slice(0, CHAT_FILES_MAX).map((f) =>
    f.kind === "text" ? { type: "text", name: f.name, text: f.data.slice(0, TEXT_MAX) } : { type: f.kind, name: f.name, data: f.data },
  );
}

/** "사진 2장, 예약.pdf" for the chat bubble and the history the AI sees later. */
export function filesLabel(files: { kind: string; name: string }[] | undefined) {
  if (!files?.length) return "";
  const photos = files.filter((f) => f.kind === "image").length;
  const others = files.filter((f) => f.kind !== "image").map((f) => f.name);
  return [photos ? `사진 ${photos}장` : "", ...others].filter(Boolean).join(", ");
}

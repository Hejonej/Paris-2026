import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

import { CHAT_FILES_MAX, TEXT_MAX, type ChatFile } from "./chatFiles";

export { CHAT_FILES_MAX, filesLabel, type ChatFile } from "./chatFiles";
const PDF_MAX = 8 * 1024 * 1024;

async function shrink(uri: string, width?: number) {
  // Big enough to read small print on a booking screenshot, small enough to send quickly.
  const ctx = ImageManipulator.manipulate(uri);
  if (width && width > 1600) ctx.resize({ width: 1600 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
  return { uri: out.uri, data: `data:image/jpeg;base64,${out.base64}` };
}

export async function pickChatPhotos(room = CHAT_FILES_MAX): Promise<ChatFile[]> {
  if (room <= 0) return [];
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: room,
    quality: 1,
    exif: false,
  });
  if (result.canceled || !result.assets?.length) return [];
  const out: ChatFile[] = [];
  for (const [i, a] of result.assets.slice(0, room).entries()) {
    const s = await shrink(a.uri, a.width);
    out.push({ kind: "image", name: a.fileName || `사진 ${i + 1}`, data: s.data, preview: s.uri });
  }
  return out;
}

export async function pickChatFile(): Promise<ChatFile | undefined> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/*", "text/plain", "public.text", "*/*"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.length) return undefined;
  const a = picked.assets[0];
  const name = a.name || "파일";
  const mime = a.mimeType || "";
  if (/^image\//.test(mime) || /\.(jpe?g|png|heic|webp)$/i.test(name)) {
    const s = await shrink(a.uri);
    return { kind: "image", name, data: s.data, preview: s.uri };
  }
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) {
    if (a.size && a.size > PDF_MAX) throw Error("PDF가 너무 커요. 8MB 아래 파일이나 해당 쪽 캡처를 붙여 주세요.");
    const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    return { kind: "pdf", name, data: `data:application/pdf;base64,${b64}` };
  }
  if (/^text\//.test(mime) || /\.(txt|md|csv|ics|eml)$/i.test(name)) {
    const text = await FileSystem.readAsStringAsync(a.uri);
    return { kind: "text", name, data: text.slice(0, TEXT_MAX) };
  }
  throw Error("사진, PDF, 글자 파일만 붙일 수 있어요.");
}

import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as VideoThumbnails from "expo-video-thumbnails";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { frameTimes } from "./capture";
import type { CaptureMedia } from "./data";
import type { ExtractImage } from "./capture";

export type PickedCapture = {
  kind: "screenshots" | "screen_recording";
  media: CaptureMedia[];
  videoDurationMs?: number;
};
const rid = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

// Screenshots: keep a private copy of each original (picker URIs live in a cache that iOS clears).
// Screen recordings: sample frames on-device and keep those frames; the video itself stays in Photos.
export async function pickCapture(
  onProgress?: (label: string) => void,
): Promise<PickedCapture | undefined> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    selectionLimit: 20,
    quality: 1,
    exif: false,
  });
  if (result.canceled || !result.assets?.length) return undefined;
  return persistAssets(result.assets, onProgress);
}
type AssetLike = {
  type?: string | null;
  uri: string;
  duration?: number | null;
  fileSize?: number;
  width?: number;
  height?: number;
};
// Files handed over by the OS share sheet (expo-share-intent). They live in a shared container
// the OS may clean, so they get the same private copy as picked screenshots.
export async function persistSharedFiles(
  files: { path: string; mimeType?: string; size?: number | null; width?: number | null; height?: number | null; duration?: number | null }[],
  onProgress?: (label: string) => void,
): Promise<PickedCapture | undefined> {
  const assets: AssetLike[] = files
    .filter((f) => /^(image|video)\//.test(f.mimeType || "") || /\.(jpe?g|png|heic|webp|mov|mp4)$/i.test(f.path))
    .slice(0, 20)
    .map((f) => ({
      type: /^video\//.test(f.mimeType || "") || /\.(mov|mp4)$/i.test(f.path) ? "video" : "image",
      uri: /^file:\/\//.test(f.path) ? f.path : "file://" + f.path,
      fileSize: f.size || undefined,
      width: f.width || undefined,
      height: f.height || undefined,
      duration: f.duration || undefined,
    }));
  if (!assets.length) return undefined;
  return persistAssets(assets, onProgress);
}
async function persistAssets(
  assets: AssetLike[],
  onProgress?: (label: string) => void,
): Promise<PickedCapture | undefined> {
  if (!FileSystem.documentDirectory)
    throw Error("이 기기에서 파일을 저장할 수 없어요.");
  const folder = FileSystem.documentDirectory + "capture-sources/" + rid() + "/";
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const media: CaptureMedia[] = [];
  let videoDurationMs: number | undefined;
  let hasVideo = false;
  for (const asset of assets) {
    if (asset.type === "video") {
      hasVideo = true;
      const duration = asset.duration || 0;
      videoDurationMs = (videoDurationMs || 0) + duration;
      const times = frameTimes(duration, {
        maxFrames: Math.max(6, 24 - media.length),
      });
      for (let i = 0; i < times.length; i++) {
        onProgress?.(`영상 프레임 추출 중 ${i + 1}/${times.length}`);
        try {
          const frame = await VideoThumbnails.getThumbnailAsync(asset.uri, {
            time: times[i],
            quality: 0.8,
          });
          const to = folder + "frame-" + media.length + ".jpg";
          await FileSystem.copyAsync({ from: frame.uri, to });
          media.push({
            id: "m" + media.length,
            uri: to,
            width: frame.width,
            height: frame.height,
            frameAtMs: times[i],
          });
        } catch {
          // A frame past the real end or an undecodable keyframe is skipped; others still count.
        }
      }
      if (!media.some((m) => m.frameAtMs !== undefined))
        throw Error("영상에서 화면을 꺼내지 못했어요. 다른 영상이나 스크린샷을 선택해 주세요.");
    } else {
      if (asset.fileSize && asset.fileSize > 25 * 1024 * 1024)
        throw Error("25MB 이하 이미지를 선택해 주세요.");
      onProgress?.(`이미지 저장 중 ${media.length + 1}`);
      const ext =
        asset.uri.split(/[?#]/)[0].match(/\.(jpg|jpeg|png|heic|webp)$/i)?.[1] || "jpg";
      const to = folder + "image-" + media.length + "." + ext.toLowerCase();
      await FileSystem.copyAsync({ from: asset.uri, to });
      media.push({ id: "m" + media.length, uri: to, width: asset.width, height: asset.height });
    }
  }
  if (!media.length) return undefined;
  return { kind: hasVideo ? "screen_recording" : "screenshots", media, videoDurationMs };
}

// Downscaled JPEG copies for upload only; the stored originals are untouched.
// Phone screenshots are tall (1320×2868): at 1280px the small overlay text on a slide (a shop's
// one-line review under its name) was too blurry to read, so a few images go up at 2048px, the
// most the vision model takes at "high" detail. Long recordings (many frames) stay smaller.
export function uploadLongEdge(count: number) {
  return count <= 8 ? 2048 : count <= 16 ? 1600 : 1280;
}
export async function uploadImages(media: CaptureMedia[]): Promise<ExtractImage[]> {
  const out: ExtractImage[] = [];
  const picked = media.slice(0, 24);
  const edge = uploadLongEdge(picked.length);
  for (const m of picked) {
    const context = ImageManipulator.manipulate(m.uri);
    const long = Math.max(m.width || 0, m.height || 0);
    if (long > edge)
      context.resize(
        (m.height || 0) > (m.width || 0) ? { height: edge } : { width: edge },
      );
    const ref = await context.renderAsync();
    const saved = await ref.saveAsync({ compress: 0.75, format: SaveFormat.JPEG, base64: true });
    if (saved.base64)
      out.push({ id: m.id, mediaType: "image/jpeg", data: saved.base64, frameAtMs: m.frameAtMs });
  }
  return out;
}

// Product photos for 쇼핑템: images only, kept as private resized JPEG copies (the picker's URIs
// live in a cache iOS clears). Width/height kept so they can also be sent for product reading.
export async function pickPhotos(limit: number): Promise<CaptureMedia[] | undefined> {
  if (limit < 1) return undefined;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    quality: 1,
    exif: false,
  });
  if (result.canceled || !result.assets?.length) return undefined;
  if (!FileSystem.documentDirectory) throw Error("이 기기에서 파일을 저장할 수 없어요.");
  const folder = FileSystem.documentDirectory + "shopping-photos/" + rid() + "/";
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const out: CaptureMedia[] = [];
  for (const asset of result.assets.slice(0, limit)) {
    const context = ImageManipulator.manipulate(asset.uri);
    const long = Math.max(asset.width || 0, asset.height || 0);
    if (long > 2048) context.resize((asset.height || 0) > (asset.width || 0) ? { height: 2048 } : { width: 2048 });
    const ref = await context.renderAsync();
    const saved = await ref.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
    const to = folder + "photo-" + out.length + ".jpg";
    await FileSystem.moveAsync({ from: saved.uri, to });
    out.push({ id: "p" + out.length, uri: to, width: saved.width, height: saved.height });
  }
  return out.length ? out : undefined;
}

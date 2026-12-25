// 웹 테스트 버전의 파일 보관 (웹에서만 expo-file-system 대신 씀).
// 앱은 저장한 사진이 file:// 주소라고 확인하므로 겉으로는 file:///afield/ 주소를 쓰고,
// 실제 파일은 브라우저의 Cache Storage에 /local-files/ 주소로 둠 (public/sw.js가 돌려줌).
const CACHE = "afield-files";
export const documentDirectory = "file:///afield/";
/** 화면과 fetch가 열 수 있는 주소. */
export const webUri = (uri: string) => (uri.startsWith(documentDirectory) ? location.origin + "/local-files/" + uri.slice(documentDirectory.length) : uri);
export const cacheDirectory = documentDirectory;
export const EncodingType = { Base64: "base64", UTF8: "utf8" } as const;

async function blobOf(uri: string) {
  const r = (uri.startsWith(documentDirectory) && (await (await caches.open(CACHE)).match(webUri(uri)))) || (await fetch(webUri(uri)));
  if (!r.ok) throw Error("파일을 읽지 못했어요.");
  return r.blob();
}
export async function makeDirectoryAsync(_uri: string, _options?: object) {}
export async function copyAsync({ from, to }: { from: string; to: string }) {
  const blob = await blobOf(from);
  await (await caches.open(CACHE)).put(webUri(to), new Response(blob, { headers: { "Content-Type": blob.type || "application/octet-stream" } }));
}
export const moveAsync = copyAsync;
export async function readAsStringAsync(uri: string, options?: { encoding?: string }) {
  const blob = await blobOf(uri);
  if (options?.encoding !== "base64") return blob.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export class File {
  size = 0;
  constructor(readonly uri: string) {}
  text() { return readAsStringAsync(this.uri); }
}

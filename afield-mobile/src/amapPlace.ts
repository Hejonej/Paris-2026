// A place shared from 고덕지도 (Amap): "分享 → 复制链接" puts a short link on the clipboard, usually with the
// name and address as text. The link itself says which place it is, so no Amap key is needed.
import { addressCity, inChina, STREET, type Here } from "./chinaMaps";
import type { GoogleMatch } from "./matching";

/** Coordinates are Amap's own (GCJ-02), which is also what the iPhone's map uses inside China. */
export type AmapPlace = GoogleMatch & { point?: { lat: number; lng: number } };
export type AmapLink = { name: string; address: string; adcode?: string; lat?: number; lng?: number };

export const amapShortLink = (text: string) => text.match(/https?:\/\/(?:surl|wb|www|uri|m|ditu)\.amap\.com\/[^\s，。]+/i)?.[0];

/** wb.amap.com/?p=<id>,<lat>,<lng>,<name>,<address or city>,<area code> */
export function readAmapUrl(url: string): AmapLink | undefined {
  const raw = url.match(/[?&]p=([^&#]+)/)?.[1];
  if (!raw) return undefined;
  let text = raw.replace(/\+/g, " ");
  try {
    text = decodeURIComponent(text);
  } catch {
    return undefined;
  }
  const [, lat, lng, name, ...rest] = text.split(",").map((v) => v.trim());
  if (!name) return undefined;
  const adcode = /^\d{6}$/.test(rest.at(-1) || "") ? rest.pop() : undefined;
  const at = { lat: Number(lat), lng: Number(lng) };
  const real = !!lat && !!lng && Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180;
  return { name, address: rest.filter(Boolean).join(" "), adcode, ...(real ? at : {}) };
}

/** Name and address from the words copied along with the link. */
export function readAmapText(text: string): AmapLink | undefined {
  const words = text
    .replace(/https?:\/\/\S+/g, "\n")
    .replace(/【?\s*高德地图\s*】?|来自高德地图的分享|我在高德地图[^，,\n]*[，,]?/g, "\n")
    .replace(/[【】《》"“”]/g, "\n");
  const parts = words.split(/[\n\t]+|\s{2,}/).map((v) => v.replace(/^[\s,，:：。]+|[\s,，:：。]+$/g, "")).filter(Boolean);
  if (!parts.length) return undefined;
  const at = parts.findIndex((p) => STREET.test(p));
  if (at < 0) return { name: parts[0].slice(0, 80), address: "" };
  if (at > 0) return { name: parts[0].slice(0, 80), address: parts[at] };
  // One line: "名称 上海市…路1号" or only an address.
  const split = parts[0].match(/^(.+?)[\s,，]+(\S*(?:路|街|道|巷)\s*\d.*)$/);
  return split ? { name: split[1].slice(0, 80), address: split[2] } : { name: parts[0].slice(0, 80), address: parts[0] };
}

export function toAmapPlace(link: AmapLink | undefined, words: AmapLink | undefined, here: Here): AmapPlace | undefined {
  const name = link?.name || words?.name;
  if (!name) return undefined;
  const street = [link?.address, words?.address].find((a) => a && STREET.test(a)) || link?.address || words?.address || "";
  const city = addressCity(street, link?.adcode, here);
  const address = !STREET.test(street)
    ? // Only a district or nothing: the name has to find it.
      city && `${city} ${name}`
    : city && !street.includes(city.slice(0, -1)) ? city + street : street;
  // Without an address nothing would tell two places of the same name apart.
  if (!address) return undefined;
  const query = (address.includes(name) ? address : `${name}, ${address}`).slice(0, 300);
  return {
    name: name.slice(0, 80),
    address: address.slice(0, 300),
    query,
    googlePlaceId: "",
    ...(link?.lat !== undefined && link.lng !== undefined && inChina(query, here) ? { point: { lat: link.lat, lng: link.lng } } : {}),
  };
}

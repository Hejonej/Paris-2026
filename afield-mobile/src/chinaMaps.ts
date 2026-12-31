// Google Maps is blocked or years out of date in mainland China, so places there open in 고덕지도 (Amap).
// No server and no coordinates: Amap searches the Chinese street address (or name) itself. Coordinates from
// Google would land a few hundred metres off, because China uses its own system (GCJ-02).
export type Here = { city: string; country?: string }[];

const HAN = "\\u4e00-\\u9fff";
/** "上海市静安区巨鹿路820弄6号", up to the building number; floors and units confuse a map search. */
export const STREET = new RegExp(`[${HAN}]{1,24}(?:路|街|道|巷)\\s*\\d+(?:-\\d+)?\\s*(?:弄(?:\\s*\\d+(?:-\\d+)?\\s*号)?|号)`);
const CITIES: [RegExp, string][] = [
  [/shanghai|상하이|상해|上海/i, "上海市"],
  [/beijing|베이징|북경|北京/i, "北京市"],
  [/guangzhou|광저우|广州/i, "广州市"],
  [/shenzhen|선전|심천|深圳/i, "深圳市"],
  [/hangzhou|항저우|항주|杭州/i, "杭州市"],
  [/suzhou|쑤저우|소주|苏州/i, "苏州市"],
  [/nanjing|난징|남경|南京/i, "南京市"],
  [/chengdu|청두|성도|成都/i, "成都市"],
  [/chongqing|충칭|중경|重庆/i, "重庆市"],
  [/xi['’]?an\b|시안|서안|西安/i, "西安市"],
  [/qingdao|칭다오|청도|青岛/i, "青岛市"],
];
const CHINA = /(?:^|[^a-z])china(?:$|[^a-z])|(?:^|[\s,])중국(?=$|[\s,])|中国/i;
// Hong Kong, Macau and Taiwan have working Google Maps; the rest are where a trip to China starts or ends.
const ELSEWHERE =
  /hong ?kong|홍콩|香港|macau|macao|마카오|澳门|taiwan|대만|타이완|台湾|台灣|australia|오스트레일리아|호주|(?:^|[^a-z])(?:nsw|vic|qld|act|tas) \d{4}|korea|대한민국|(?:^|[\s,])한국(?=$|[\s,])|incheon|인천|gimpo|김포|seoul|서울|japan|일본|日本/i;

const chinese = (c: Here[number]) =>
  c.country ? CHINA.test(c.country) && !ELSEWHERE.test(c.country) : CITIES.some(([r]) => r.test(c.city));

/** Is this address in mainland China? `here` is where the traveler is that day, for text that does not say. */
export function inChina(text: string, here: Here = []): boolean {
  if (STREET.test(text) && !/香港|澳门|台湾|日本/.test(text)) return true;
  if (ELSEWHERE.test(text)) return false;
  const local = here.filter(chinese),
    abroad = here.filter((c) => !chinese(c));
  if (abroad.some((c) => c.city && text.toLowerCase().includes(c.city.toLowerCase()))) return false;
  if (CHINA.test(text)) return true;
  if (!local.length) return !here.length && /上海|北京/.test(text);
  return !abroad.length || local.some((c) => text.toLowerCase().includes(c.city.toLowerCase())) || CITIES.some(([r]) => r.test(text));
}

/** What to type into Amap: the street address when it is in Chinese, else the Chinese name, else the name with its city. */
export function amapKeyword(name: string, query: string, here: Here = []): string {
  const all = `${name}, ${query}`;
  if (/pudong.*airport|푸[동둥].*공항|浦东.*机场/i.test(all)) return "上海浦东国际机场";
  if (/hongqiao.*airport|훙차오.*공항|홍차오.*공항|虹桥.*机场/i.test(all)) return "上海虹桥国际机场";
  const city =
    CITIES.find(([r]) => r.test(query))?.[1] ||
    CITIES.find(([r]) => here.some((c) => chinese(c) && r.test(c.city)))?.[1] || "";
  const street = query.match(STREET)?.[0].replace(/\s+/g, "");
  if (street) return /市/.test(street) ? street : city + street;
  const han = all.replace(/[\u4e00-\u9fff]{2,3}市/g, " ").match(new RegExp(`[${HAN}]{3,}`))?.[0];
  if (han) return city && !han.includes(city.slice(0, -1)) ? city + han : han;
  return [city, (name || query.split(",")[0]).trim()].filter(Boolean).join(" ");
}

/** The city an address belongs to, in Chinese: from the address, Amap's area code, or where the traveler is. */
export function addressCity(address: string, adcode?: string, here: Here = []): string {
  const byCode: Record<string, string> = { "11": "北京市", "12": "天津市", "31": "上海市", "50": "重庆市" };
  return (
    address.replace(/省|自治[区州]/g, " ").match(new RegExp(`[${HAN}]{2,3}市`))?.[0] ||
    byCode[(adcode || "").slice(0, 2)] ||
    CITIES.find(([r]) => here.some((c) => chinese(c) && r.test(c.city)))?.[1] || ""
  );
}

const WEB = "https://uri.amap.com/search?keyword=";
export const amapUrl = (name: string, query: string, here?: Here) =>
  WEB + encodeURIComponent(amapKeyword(name, query, here)) + "&src=afield&callnative=1";

/** The Amap app's own link for an amapUrl; undefined for any other link. */
export function amapAppUrl(url: string): string | undefined {
  if (!url.startsWith(WEB)) return undefined;
  return "iosamap://poi?sourceApplication=afield&name=" + url.slice(WEB.length).split("&")[0] + "&dev=0";
}

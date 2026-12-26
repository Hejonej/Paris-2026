import type { Trip } from "./data";

// One shop is written many ways: "Chemist Warehouse", "케미스트", "호주 케미스트 웨어하우스", or the branch
// on the plan, "Chemist Warehouse Oxford Village". These find out that they are the same shop, so what
// to buy there ends up in one list without the traveler rewriting anything.
export const nameKey = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
/** Lower case with accents off Latin letters (Aēsop → aesop); Hangul is left whole. */
export const plainText = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u00c0-\u024f]/g, (c) => c.normalize("NFD")[0]);

export type ShopSort = "pharmacy" | "grocery" | "brand" | "other";
type Chain = { id: string; label: string; sort: ShopSort; name: RegExp };
const CHAINS: Chain[] = [
  { id: "chemist", label: "Chemist Warehouse", sort: "pharmacy", name: /^(chemist ?warehouse|chemist$|케미스트)/ },
  { id: "priceline", label: "Priceline", sort: "pharmacy", name: /^(priceline|프라이스라인)/ },
  { id: "oliveyoung", label: "올리브영", sort: "pharmacy", name: /^(olive ?young|올리브 ?영)/ },
  { id: "woolworths", label: "Woolworths", sort: "grocery", name: /^(woolworths|woolies|울워스|울월스)/ },
  { id: "coles", label: "Coles", sort: "grocery", name: /^(coles(?![a-z])|콜스)/ },
  { id: "aldi", label: "ALDI", sort: "grocery", name: /^(aldi(?![a-z])|알디)/ },
  { id: "kmart", label: "Kmart", sort: "other", name: /^(k-?mart|케이마트)/ },
  { id: "bigw", label: "BIG W", sort: "other", name: /^(big ?w(?![a-z])|빅더블유)/ },
  { id: "aesop", label: "Aesop", sort: "brand", name: /^(aesop|이솝)/ },
  { id: "ugg", label: "UGG", sort: "brand", name: /^(ugg(?![a-z])|어그)/ },
  { id: "dutyfree", label: "공항 면세점", sort: "other", name: /(면세점|duty ?free)/ },
];
const COUNTRY = /^(호주|시드니|멜버른|australia|sydney|melbourne)\s+/;
export function shopChain(name: string): Chain | undefined {
  const s = plainText(name).trim().replace(COUNTRY, "");
  return s ? CHAINS.find((c) => c.name.test(s)) : undefined;
}
/** The same for every way of writing one chain; otherwise the name itself. "" when there is no name. */
export const shopKey = (name: string) => {
  const chain = shopChain(name);
  if (chain) return `#${chain.id}`;
  const k = nameKey(name);
  return k.length >= 2 ? k : "";
};

export type PlannedShop = { name: string; names: string[]; exact: string[]; key: string; date: string; tripId: string; shopping: boolean };
/** Stops on the plan from today on, earliest first. A stop may be named differently from its saved place. */
export function plannedStops(trips: Pick<Trip, "id" | "days" | "deletedAt">[], today: string): PlannedShop[] {
  return trips
    .filter((t) => !t.deletedAt)
    .flatMap((t) =>
      t.days
        .filter((d) => d.date >= today)
        .flatMap((d) =>
          d.items.map((e) => {
            const names = [e.name, e.location?.label || ""].filter((n) => nameKey(n).length >= 2);
            return {
              name: e.name,
              names,
              exact: names.map(nameKey),
              key: names.map(shopKey).find((k) => k.startsWith("#")) || shopKey(e.name),
              date: d.date,
              tripId: t.id,
              shopping: e.tag === "shopping" || names.some((n) => !!shopChain(n)),
            };
          }),
        ),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

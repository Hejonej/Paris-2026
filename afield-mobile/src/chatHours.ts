// Which saved places the itinerary chat needs opening hours for. Every new place is one billed Google
// lookup, so a message that only moves, removes or re-times stops asks for none.
export const CHAT_HOURS_PLACES = 15;
type Saved = { name: string; category?: string; note?: string };

// Putting a place in, swapping one, or asking what is good or open.
const WANTS_PLACE =
  /추가|넣|추천|바꿔|바꾸|교체|대신|갈\s*만|가고\s*싶|가\s*볼|어디|뭐\s*(하|먹|할)|먹고|먹을|마시|맛집|카페|커피|브런치|디저트|빵|술집|재즈|채워|찾아|골라|열어|열었|영업|휴무|문\s*(닫|여)|\b(add|swap|open|recommend)\b/i;
const plain = (v: string) => v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();

/** `saved` comes in order of priority. Places the message names come first, whatever it asks. */
export function chatHoursPlaces<T extends Saved>(message: string, saved: T[]): T[] {
  const text = plain(message);
  const words = text.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  const named = saved.filter((p) => {
    const name = plain(p.name).trim();
    return name.length >= 2 && (text.includes(name) || name.split(/[^\p{L}\p{N}]+/u).some((w) => w.length >= 3 && text.includes(w)));
  });
  if (!WANTS_PLACE.test(message)) return named.slice(0, CHAT_HOURS_PLACES);
  const about = (p: T) => {
    const s = plain(`${p.category || ""} ${p.note || ""}`);
    return words.some((w) => s.includes(w));
  };
  return [...new Set([...named, ...saved.filter(about), ...saved])].slice(0, CHAT_HOURS_PLACES);
}

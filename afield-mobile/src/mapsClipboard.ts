// Google Maps cannot hand a selected place back to another app. The closest
// honest flow is: the user copies (or shares → copies) the place in Google Maps,
// returns here, and explicitly taps paste. Nothing is saved from the clipboard
// until the user confirms the filled address.
export type MapsPaste = {
  name: string;
  address: string;
  url: string;
  // true when the text came from a Google Maps link or a Maps share text.
  fromMaps: boolean;
};

const MAPS_LINK =
  /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.|maps\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s]*/i;

export function isShortMapsLink(url: string): boolean {
  return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(url);
}

const decode = (v: string) => {
  try {
    return decodeURIComponent(v.replace(/\+/g, " ")).trim();
  } catch {
    return v.replace(/\+/g, " ").trim();
  }
};

// A line reads like a street address when it has a number or several
// comma-separated parts ("172 Bd Saint-Germain, 75006 Paris, France").
export function looksLikeAddress(line: string): boolean {
  return /\d/.test(line) || (line.match(/,/g) || []).length >= 2;
}

function splitPlace(text: string): { name: string; address: string } {
  const value = text.trim();
  if (!value) return { name: "", address: "" };
  const comma = value.indexOf(",");
  // "Café de Flore, 172 Bd Saint-Germain, 75006 Paris" → name + address.
  if (comma > 0) {
    const head = value.slice(0, comma).trim();
    const rest = value.slice(comma + 1).trim();
    if (!/\d/.test(head) && looksLikeAddress(rest))
      return { name: head, address: rest };
  }
  return looksLikeAddress(value)
    ? { name: "", address: value }
    : { name: value, address: "" };
}

// Reads the place encoded in a long Google Maps URL, if any.
export function placeFromMapsUrl(url: string): {
  name: string;
  address: string;
} {
  try {
    const u = new URL(url);
    const segment = u.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
    if (segment) return splitPlace(decode(segment));
    const q =
      u.searchParams.get("q") ||
      u.searchParams.get("query") ||
      u.searchParams.get("daddr") ||
      "";
    // Coordinates alone are not an address the user can verify.
    if (q && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(q.trim()))
      return splitPlace(q);
  } catch {}
  return { name: "", address: "" };
}

export function parseMapsClipboard(raw: string): MapsPaste {
  const text = (raw || "").replace(/\r/g, "").trim().slice(0, 2000);
  const url = text.match(MAPS_LINK)?.[0].replace(/[).,]+$/, "") || "";
  const lines = text
    .replace(MAPS_LINK, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  let name = "";
  let address = "";
  if (lines.length >= 2) {
    name = lines[0];
    address = lines.slice(1).join(", ");
  } else if (lines.length === 1) {
    ({ name, address } = splitPlace(lines[0]));
  }
  if (url && (!name || !address)) {
    const fromUrl = placeFromMapsUrl(url);
    name = name || fromUrl.name;
    address = address || fromUrl.address;
  }
  return {
    name: name.slice(0, 80),
    address: address.slice(0, 300),
    url,
    fromMaps: !!url,
  };
}

// Short share links (maps.app.goo.gl) only reveal the place after a redirect.
// Only the link the user pasted is requested; nothing else is sent.
export async function expandMapsLink(
  url: string,
  fetcher: (u: string) => Promise<{ url: string }> = (u) => fetch(u),
): Promise<string> {
  if (!isShortMapsLink(url)) return url;
  try {
    const response = await fetcher(url);
    return response.url || url;
  } catch {
    return url;
  }
}

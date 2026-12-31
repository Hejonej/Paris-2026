import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { amapShortLink, readAmapText, readAmapUrl, toAmapPlace, type AmapPlace } from "./amapPlace";
import { goingToAmap } from "./amapVisit";
import type { Here } from "./chinaMaps";
import { cityName } from "./segments";
import { rememberGeo } from "./footprints";
import { openMap } from "./openMap";
import { mapSearchUrl } from "./routing";
import { ui } from "./theme";
import { Action } from "./ui";

const LINK_URL = "https://afield-claude-ai.luckyjungheywon.workers.dev/amap-link";

/** Where a copied link leads. The words copied with it are used when this fails. */
async function followLink(url: string) {
  const direct = readAmapUrl(url);
  if (direct) return direct;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 10000);
  try {
    const r = await fetch(LINK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }), signal: stop.signal });
    const data = r.ok ? await r.json() : undefined;
    return typeof data?.url === "string" ? readAmapUrl(data.url) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Finding a place in China: search in the 고덕지도 app, copy the place's link there, and take it in here. */
export function AmapFind({ query, here, onPick }: { query: string; here: Here; onPick: (place: AmapPlace) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const q = query.trim();
  async function take() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    const text = (await Clipboard.getStringAsync().catch(() => "")).trim();
    const url = amapShortLink(text);
    const place = url ? toAmapPlace(await followLink(url), readAmapText(text), here) : undefined;
    if (!alive.current) return;
    setBusy(false);
    if (!place)
      return setMessage(
        url
          ? "링크에서 장소를 읽지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요."
          : "복사한 고덕지도 링크가 없어요. 고덕지도에서 장소를 열고 공유(分享), 링크 복사(复制链接)를 눌러 주세요.",
      );
    if (place.point) void rememberGeo(new Map([[place.query, place.point], [place.address, place.point]]));
    Keyboard?.dismiss();
    onPick(place);
  }
  return (
    <View style={{ gap: 4, marginTop: 8 }}>
      <Action
        title={q ? `고덕지도에서 ‘${q}’ 찾기 ↗` : "고덕지도에서 찾기 ↗"}
        tone="secondary"
        disabled={!q}
        onPress={() => {
          goingToAmap();
          setMessage("");
          openMap(mapSearchUrl(q, `${q}, ${here.map((c) => cityName(c.city)).join(", ")}`, here)).catch(() => setMessage("고덕지도를 열지 못했어요."));
        }}
      />
      <Text style={{ fontSize: 16, lineHeight: 23, color: ui.muted }}>
        장소를 열고 공유(分享), 링크 복사(复制链接)를 누른 뒤 돌아와서 아래 버튼을 누르세요. 영어나 중국어 이름이 잘 찾아져요.
      </Text>
      <Action title={busy ? "장소 읽는 중…" : "복사한 장소 가져오기"} tone="secondary" disabled={busy} onPress={() => void take()} />
      {!!message && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 23, color: ui.danger }}>
          {message}
        </Text>
      )}
    </View>
  );
}

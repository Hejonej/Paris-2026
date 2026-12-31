import React, { useEffect, useRef, useState } from "react";
import { cityName } from "./segments";
import { inChina } from "./chinaMaps";
import { AmapFind } from "./amapFind";
import { openMap } from "./openMap";
import { mapSearchUrl } from "./routing";
import { View, Text, Pressable, Keyboard } from "react-native";
import { ui } from "./theme";
import {
  SearchDropdown,
  searchStyles,
  useSearchVisibility,
} from "./searchDropdown";
import { Action, Field, P, s } from "./ui";
import { searchPlaceAddress } from "./liveRoutes";
import { matchPlace } from "./matching";
import type { GoogleMatch } from "./matching";

/** Google places for a name in a city, trying the second search service when the first one fails. */
export async function findOnGoogle(city: string, country: string, name: string): Promise<GoogleMatch[]> {
  try {
    return await matchPlace(city, country, name);
  } catch (original) {
    try {
      return await searchPlaceAddress(city, country, name);
    } catch (local) {
      throw local &&
        typeof (local as Error).message === "string" &&
        (local as Error).message.includes("Places API")
        ? local
        : original;
    }
  }
}

// Search explicitly, never send captions or follow an external Maps page as if it returned a selection.
export function PlaceSearch({
  city: defaultCity,
  country: defaultCountry = "",
  choices,
  name,
  onNameChange,
  onSelect,
  live = false,
  startCity,
  onCity,
  hint = "결과를 누르면 이름과 주소가 바로 채워져요.",
}: {
  city: string;
  country?: string;
  // Cities of a multi-city chapter; the traveler picks which one to search in.
  choices?: { city: string; country?: string }[];
  name: string;
  onNameChange?: (name: string) => void;
  onSelect: (place: GoogleMatch) => void;
  // Search as the traveler types (short pause), instead of waiting for the button.
  live?: boolean;
  // Which of `choices` to search in first (e.g. the city the traveler is in today).
  startCity?: string;
  // The traveler tapped a city of `choices`.
  onCity?: (city: string) => void;
  // What happens when a result is tapped.
  hint?: string;
}) {
  const [query, setQuery] = useState(name);
  const [picked, setPicked] = useState(() =>
    Math.max(0, choices?.findIndex((c) => !!startCity && c.city.toLowerCase() === startCity.toLowerCase()) ?? 0),
  );
  const choice = choices && choices.length > 1 ? choices[Math.min(picked, choices.length - 1)] : undefined;
  const city = choice?.city ?? defaultCity;
  const country = choice ? choice.country || "" : defaultCountry;
  const here = [{ city, country }];
  const china = inChina("", here);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<GoogleMatch[]>([]);
  const [message, setMessage] = useState("");
  const request = useRef(0);
  const anchor = useRef<View>(null);
  const reveal = useSearchVisibility();
  useEffect(() => {
    if (results.length) reveal(anchor, Math.min(results.length * 88, 200) + 36);
    else reveal(anchor, 0);
    return () => reveal(anchor, 0);
  }, [results]);
  useEffect(() => {
    setQuery(name);
    setResults([]);
    setMessage("");
    request.current++;
    setBusy(false);
  }, [name]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  const typed = useRef(false);
  useEffect(() => {
    if (china || !live || !typed.current || query.trim().length < 2) return;
    const t = setTimeout(() => void search(), 600);
    return () => clearTimeout(t);
  }, [query, city, live]);
  async function search() {
    const token = ++request.current;
    setBusy(true);
    setMessage("");
    setResults([]);
    try {
      const rows = await findOnGoogle(city, country, query.trim());
      if (token !== request.current) return;
      setResults(rows);
      if (!rows.length)
        setMessage(
          "검색 결과가 없어요. 이름이나 지점을 바꿔 검색하거나 아래에서 주소를 직접 입력해 주세요.",
        );
    } catch (e) {
      if (token === request.current)
        setMessage(
          e && typeof (e as Error).message === "string"
            ? (e as Error).message
            : "장소를 검색하지 못했어요.",
        );
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  return (
    <View style={{ marginBottom: 12, zIndex: results.length ? 100 : 0 }}>
      {choices && choices.length > 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          {choices.map((c, i) => (
            <Pressable
              key={c.city + i}
              accessibilityRole="radio"
              accessibilityState={{ selected: city === c.city }}
              accessibilityLabel={`${c.city}에서 검색`}
              onPress={() => {
                setPicked(i);
                onCity?.(c.city);
                setResults([]);
                setMessage("");
              }}
              style={{
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: city === c.city ? ui.ink : ui.line,
                backgroundColor: city === c.city ? ui.ink : "transparent",
              }}
            >
              <Text style={{ fontSize: 16, color: city === c.city ? "#fff" : ui.muted }}>{cityName(c.city)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View ref={anchor} collapsable={false} style={{ zIndex: 100 }}>
        <Field
          accessibilityLabel="장소 검색어"
          placeholder="호텔·장소 이름으로 검색"
          value={query}
          style={{
            marginBottom: 0,
            ...(results.length ? { borderColor: ui.blue } : {}),
          }}
          onChangeText={(v) => {
            request.current++;
            setBusy(false);
            typed.current = true;
            setQuery(v);
            onNameChange?.(v);
            setResults([]);
            setMessage("");
          }}
          maxLength={120}
          returnKeyType="search"
          onSubmitEditing={() => {
            if (query.trim() && !busy && !china) void search();
          }}
        />
        {!!results.length && (
          <SearchDropdown
            anchor={anchor}
            count={results.length}
            label="Google Maps · 검색 결과"
          >
            {results.map((r) => (
              <Pressable
                key={r.googlePlaceId}
                accessibilityRole="button"
                accessibilityLabel={`이 장소 선택 · 주소 가져오기: ${r.name}`}
                onPress={() => {
                  onSelect(r);
                  setResults([]);
                  setMessage("선택한 장소의 주소를 가져왔어요.");
                  Keyboard?.dismiss();
                }}
                style={({ pressed }) => [
                  searchStyles.row,
                  pressed && { backgroundColor: ui.subtle },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={searchStyles.name}>{r.name}</Text>
                  <Text style={searchStyles.detail}>{r.address}</Text>
                </View>
                <Text style={searchStyles.chevron}>›</Text>
              </Pressable>
            ))}
          </SearchDropdown>
        )}
      </View>
      {china ? (
        <AmapFind
          query={query}
          here={here}
          onPick={(place) => {
            onSelect(place);
            setMessage("선택한 장소의 주소를 가져왔어요.");
          }}
        />
      ) : live ? (
        <P>{busy ? "찾는 중…" : "이름을 쓰면 바로 찾아요. 결과를 누르면 주소가 채워져요."}</P>
      ) : (
        <>
          <Action
            title={busy ? "주소 찾는 중…" : "이름으로 주소 검색"}
            disabled={busy || !query.trim()}
            onPress={search}
          />
          <P>{hint}</P>
        </>
      )}
      {!!message && (
        <Text accessibilityRole="alert" style={s.p}>
          {message}
        </Text>
      )}
      {!china && <Action
        title="Google Maps에서 보기 ↗"
        tone="link"
        onPress={() => {
          openMap(mapSearchUrl(query || name, `${query || name}, ${city}`, here)).catch(() => setMessage("지도를 열지 못했어요."));
        }}
      />}
    </View>
  );
}

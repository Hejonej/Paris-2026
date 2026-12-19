import { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PLACE_BOOK_KEY, emptyOverrides, setOverride, validOverrides } from "./placeBook";
import type { BookOverrides, ChapterId } from "./placeBook";

// Hand-picked chapters for 저장한 곳 책. Kept apart from trips and the inbox.
export function usePlaceBookOverrides() {
  const [overrides, setOverrides] = useState<BookOverrides>(emptyOverrides);
  const current = useRef(overrides);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(PLACE_BOOK_KEY)
      .then((raw) => {
        if (!live) return;
        if (!raw) return;
        const next = validOverrides(JSON.parse(raw));
        current.current = next;
        setOverrides(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const pick = useCallback((name: string, ids: ChapterId[]) => {
    const next = setOverride(current.current, name, ids);
    current.current = next;
    setOverrides(next);
    AsyncStorage.setItem(PLACE_BOOK_KEY, JSON.stringify(next))
      .then(() => setError(""))
      .catch(() => setError("챕터를 기기에 저장하지 못했어요. 앱을 닫으면 사라질 수 있어요."));
  }, []);
  return { overrides, pick, error };
}

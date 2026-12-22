import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PLACE_BOOK_KEY, emptyOverrides, setOverride, validOverrides } from "./placeBook";
import type { BookOverrides, ChapterId } from "./placeBook";

// Hand-picked 종류 for saved places. Kept apart from trips and the inbox.
// One copy for the whole app: a 종류 changed on the place screen shows in the list behind it, and
// no screen can save an older copy over it.
let current: BookOverrides = emptyOverrides();
let error = "";
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const load = () =>
  (loading ??= AsyncStorage.getItem(PLACE_BOOK_KEY)
    .then((raw) => {
      if (!raw) return;
      // Anything picked before the saved copy arrived stays on top of it.
      current = { version: 1, chapters: { ...validOverrides(JSON.parse(raw)).chapters, ...current.chapters } };
      tell();
    })
    .catch(() => undefined));

export function usePlaceBookOverrides() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const listener = () => refresh((v) => v + 1);
    listeners.add(listener);
    void load();
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const pick = useCallback((name: string, ids: ChapterId[]) => {
    void load().then(() => {
      current = setOverride(current, name, ids);
      tell();
      return AsyncStorage.setItem(PLACE_BOOK_KEY, JSON.stringify(current)).then(
        () => { error = ""; },
        () => { error = "종류를 기기에 저장하지 못했어요. 앱을 닫으면 사라질 수 있어요."; },
      ).then(tell);
    });
  }, []);
  return { overrides: current, pick, error };
}

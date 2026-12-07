import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { InboxItem, SharePayload, MAX_ITEMS, isDuplicate, isInboxItem, normalizeShare } from "./shareCapture";
const STORAGE_KEY = "afield:share-inbox:v1";
type Result = { ok: boolean; message: string; item?: InboxItem };
type InboxStore = {
  items: InboxItem[];
  ready: boolean;
  error: string;
  add: (payload: SharePayload) => Promise<Result>;
  assign: (id: string, tripId: string | undefined) => Promise<Result>;
  remove: (id: string) => Promise<Result>;
};
const Context = createContext<InboxStore | null>(null);
export function ShareInboxProvider({children}: {children: React.ReactNode}) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<InboxItem[]>([]);
  const failed = useRef(false);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!active || !raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length > MAX_ITEMS || !parsed.every(isInboxItem))
        throw Error("invalid inbox");
      current.current = parsed;
      setItems(parsed);
    }).catch(() => {
      failed.current = true;
      if (active) setError("보관함을 불러오지 못했어요. 기존 데이터를 보호하기 위해 저장을 중단했어요.");
    }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  async function persist(next: InboxItem[]): Promise<Result> {
    if (!ready || failed.current) return { ok: false, message: "보관함을 안전하게 불러온 뒤 다시 시도해 주세요." };
    // Serialize writes: never overwrite a prior failed write without surfacing the failure.
    try {
      const previous = queue.current;
      const task = previous.then(() => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)));
      queue.current = task.catch(() => undefined);
      await task;
      current.current = next;
      setItems(next);
      setError("");
      return {ok:true,message:"보관함에 저장했어요."};
    } catch {
      setError("저장하지 못했어요. 저장 공간을 확인해 주세요.");
      return {ok:false,message:"저장 실패 · 다시 시도해 주세요."};
    }
  }
  async function add(payload: SharePayload): Promise<Result> {
    const item = normalizeShare(payload);
    if (!item) return {ok:false,message:"공유된 텍스트, 링크 또는 파일이 없어요."};
    const previous = current.current.find(existing => isDuplicate(existing, item));
    if (previous) return {ok:true,message:"이미 보관함에 저장된 콘텐츠예요.",item:previous};
    if (current.current.length >= MAX_ITEMS) return {ok:false,message:"보관함에 1,000개가 있어요. 일부를 정리한 뒤 저장해 주세요."};
    const result = await persist([item,...current.current]);
    return {...result,item:result.ok ? item : undefined};
  }
  async function assign(id:string,tripId:string|undefined):Promise<Result> {
    if (!current.current.some(i=>i.id===id)) return {ok:false,message:"콘텐츠를 찾을 수 없어요."};
    return persist(current.current.map(i=>i.id===id ? {...i,tripId} : i));
  }
  async function remove(id:string):Promise<Result> {
    if (!current.current.some(i=>i.id===id)) return {ok:false,message:"콘텐츠를 찾을 수 없어요."};
    return persist(current.current.filter(i=>i.id!==id));
  }
  return <Context.Provider value={{items,ready,error,add,assign,remove}}>{children}</Context.Provider>;
}
export function useShareInbox() {
  const value=useContext(Context);
  if (!value) throw Error("ShareInboxProvider missing");
  return value;
}

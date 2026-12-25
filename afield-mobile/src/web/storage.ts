// 웹 테스트 버전의 저장소 (웹에서만 AsyncStorage 대신 씀). localStorage는 5MB뿐이라 IndexedDB를 씀.
let opened: Promise<IDBDatabase> | undefined;
const db = () =>
  (opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("afield", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opened = undefined; reject(r.error); };
  }));
async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await db()).transaction("kv", mode);
  const request = act(tx.objectStore("kv"));
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error || Error("저장하지 못했어요."));
  });
}
export default {
  getItem: async (key: string): Promise<string | null> => (await run("readonly", (s) => s.get(key))) ?? null,
  setItem: async (key: string, value: string) => void (await run("readwrite", (s) => s.put(value, key))),
  removeItem: async (key: string) => void (await run("readwrite", (s) => s.delete(key))),
};

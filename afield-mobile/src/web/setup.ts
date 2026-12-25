// 웹 테스트 버전에서만, 앱 화면보다 먼저 실행됨 (app/_layout.web.tsx).
import { Alert } from "react-native";
import type { AlertButton } from "react-native";
import "leaflet/dist/leaflet.css";

const CODE_KEY = "afield-test-code";
const fromLink = new URLSearchParams(location.search).get("code");
if (fromLink) localStorage.setItem(CODE_KEY, fromLink);
export const inviteCode = () => localStorage.getItem(CODE_KEY) || "";

// 사진 보관 주소(/local-files/)를 열어 주는 일꾼.
navigator.serviceWorker?.register("/sw.js").catch(() => {});

let onLimit: (message: string) => void = () => {};
export const whenLimited = (show: typeof onLimit) => void (onLimit = show);

// AI·지도 서버로 가는 요청은 모두 초대 코드와 함께 테스트 서버를 거침 (사람별 횟수 제한).
const SERVERS: [string, string][] = [
  ["https://travel-ai.luckyjungheywon.workers.dev/", "/api/travel-ai/"],
  ["https://afield-claude-ai.luckyjungheywon.workers.dev/", "/api/claude-ai/"],
  ["https://afield-share.luckyjungheywon.workers.dev/", "/api/share/"],
];
const send = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const server = typeof input === "string" ? SERVERS.find(([from]) => input.startsWith(from)) : undefined;
  if (!server) return send(input, init);
  const headers = new Headers(init?.headers);
  headers.set("X-Afield-Code", inviteCode());
  const response = await send(server[1] + (input as string).slice(server[0].length), { ...init, headers });
  if (response.status === 429)
    response.clone().json().then((r) => r?.error === "test_limit" && onLimit(r.message)).catch(() => {});
  return response;
};

// react-native-web의 Alert는 아무 일도 하지 않으므로 간단한 확인 창으로 바꿈.
Alert.alert = (title: string, message?: string, buttons: AlertButton[] = [{ text: "확인" }]) => {
  const dialog = document.createElement("dialog");
  dialog.className = "afield-alert";
  const add = (tag: string, text: string) => dialog.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
  add("h2", title);
  if (message) add("p", message);
  let chosen = buttons.find((b) => b.style === "cancel");
  for (const b of buttons) {
    const el = add("button", b.text || "확인") as HTMLButtonElement;
    if (b.style === "destructive") el.className = "danger";
    el.onclick = () => { chosen = b; dialog.close(); };
  }
  dialog.onclose = () => { dialog.remove(); chosen?.onPress?.(); };
  document.body.appendChild(dialog);
  dialog.showModal();
};

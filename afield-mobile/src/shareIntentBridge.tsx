import { useEffect, useRef } from "react";
import { useRouter } from "expo-router";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { useShareIntent } from "expo-share-intent";
import { useInbox } from "./inboxStore";
import { persistSharedFiles } from "./captureMedia";

// Expo Go has no share extension; the hook is disabled there and the native module is optional,
// so the same bundle runs in Expo Go (paste flow) and in a development/preview build (share flow).
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export function ShareIntentBridge() {
  const router = useRouter();
  const inbox = useInbox();
  const busy = useRef(false);
  const { hasShareIntent, shareIntent, resetShareIntent, error } = useShareIntent({
    disabled: inExpoGo,
    resetOnBackground: true,
  });
  useEffect(() => {
    if (!hasShareIntent || busy.current) return;
    busy.current = true;
    (async () => {
      let media;
      try {
        media = shareIntent.files?.length ? await persistSharedFiles(shareIntent.files) : undefined;
      } catch {
        media = undefined;
      }
      const result = await inbox.receive({
        text: [shareIntent.meta?.title, shareIntent.text].filter(Boolean).join("\n"),
        url: shareIntent.webUrl || "",
        via: "share",
        media: media?.media,
        mediaKind: media?.kind,
        videoDurationMs: media?.videoDurationMs,
      });
      resetShareIntent();
      if (result.ok)
        router.replace({ pathname: "/share", params: { itemId: result.itemId, notice: result.message } });
      else router.replace({ pathname: "/inbox", params: { notice: result.message } });
    })().finally(() => {
      busy.current = false;
    });
  }, [hasShareIntent]);
  useEffect(() => {
    if (error) router.replace({ pathname: "/inbox", params: { notice: "공유받은 내용을 읽지 못했어요. 링크를 복사해 붙여 넣어 주세요." } });
  }, [error]);
  return null;
}

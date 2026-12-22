import { sharedItems } from "../inbox";
import React, { useState } from "react";
import { Text, View, ActivityIndicator } from "react-native";
import { Page, Action } from "../ui";
import { ui } from "../theme";
import { useTrips, validTripList } from "../store";
import { useInbox } from "../inboxStore";
import { buildBackup, parseBackup, countFileLinks } from "../backup";
import { shareBackup, pickBackupText } from "../backupIO";

// Moving to a new version of the app (published update, real build) starts with empty storage.
// Export here first, then import in the new version. Import only adds; nothing here is removed.
export default function BackupScreen() {
  const trips = useTrips();
  const inbox = useInbox();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const all = trips.exportTrips();
  const posts = all.reduce((n, t) => n + (t.inspirations?.length || 0), 0);
  const places = all.reduce((n, t) => n + (t.importedPlaces?.length || 0), 0);

  async function exportNow() {
    if (busy) return;
    if (trips.loadFailed || inbox.failed)
      return setMessage("저장된 데이터를 다 불러오지 못해 지금은 내보낼 수 없어요. 앱을 다시 열어 주세요.");
    setBusy("백업 파일 만드는 중");
    setMessage("");
    try {
      const r = await shareBackup(buildBackup(all, inbox.state, new Date().toISOString()));
      setMessage(
        r.shared
          ? `백업 파일을 보냈어요 (${Math.round(r.bytes / 1024)}KB). 새 버전 앱에서 ‘백업 가져오기’로 불러오세요.`
          : "공유를 취소했어요. 데이터는 그대로예요.",
      );
    } catch (e) {
      setMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "백업을 만들지 못했어요.");
    } finally {
      setBusy("");
    }
  }
  async function importNow() {
    if (busy) return;
    setBusy("백업 파일 읽는 중");
    setMessage("");
    try {
      const text = await pickBackupText();
      if (!text) return;
      const parsed = parseBackup(text, validTripList);
      if (!parsed.ok) return setMessage(parsed.message);
      const t = trips.restoreTrips(parsed.backup.trips);
      const i = inbox.restore(parsed.backup.inbox);
      const files = countFileLinks(parsed.backup);
      setMessage(
        [
          t.message,
          i.message,
          files ? `사진·스크린샷 ${files}개는 예전 앱에만 있는 파일이라 이 버전에서는 안 보일 수 있어요. 글과 장소는 모두 옮겨졌어요.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (e) {
      setMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "파일을 읽지 못했어요.");
    } finally {
      setBusy("");
    }
  }
  return (
    <Page>
      <Text style={{ fontSize: 16, color: ui.ink, lineHeight: 22 }}>
        새 버전의 Afield(게시본, 설치형 앱)는 저장 공간이 따로라서 지금 데이터가 자동으로 보이지 않아요. 여기서
        내보낸 파일을 새 버전에서 가져오면 돼요.
      </Text>
      <Text style={{ fontSize: 16, color: ui.muted, marginTop: 8 }}>
        이 기기: 여행 {all.length}개 · 저장한 게시물 {posts}개 · 장소 {places}곳 · 받은 공유 {sharedItems(inbox.state).length}개 · 내
        보관함 {inbox.state.library.length}곳
      </Text>
      <Action title="백업 내보내기" tone="primary" disabled={!!busy} onPress={exportNow} />
      <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 8 }}>
        ‘파일에 저장’이나 에어드롭으로 보관하세요. 내보내기는 기존 데이터를 바꾸지 않아요.
      </Text>
      <Action title="백업 가져오기" tone="secondary" disabled={!!busy} onPress={importNow} />
      <Text style={{ fontSize: 16, color: ui.muted }}>
        가져오기는 더하기만 해요. 이 기기에 이미 있는 여행은 지우거나 덮어쓰지 않고, 내용이 다르면 ‘(백업)’ 사본으로
        더해요.
      </Text>
      {!!busy && (
        <View style={{ flexDirection: "row", gap: 10, alignItems: "center", marginTop: 12 }}>
          <ActivityIndicator />
          <Text style={{ color: ui.muted }}>{busy}</Text>
        </View>
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginTop: 12, lineHeight: 22 }}>
          {message}
        </Text>
      )}
    </Page>
  );
}

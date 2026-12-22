import React, { useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Page, Action, Field } from "../../ui";
import { ui } from "../../theme";
import { useInbox } from "../../inboxStore";
import { useTrips } from "../../store";
import { itemStatus, pendingCandidates, inboxCounts, sharedItems } from "../../inbox";
import type { ItemStatus } from "../../inbox";
import { platformLabel } from "../../capture";
import { Chip, ItemRow, Segments, statusLabel } from "../../inboxUI";
import { routeValue } from "../../route";
import { ShoppingPanel } from "../../shoppingUI";
import { shoppingCounts } from "../../shopping";

export default function InboxHome() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; notice?: string; trip?: string }>();
  const inbox = useInbox();
  const { trips } = useTrips();
  const initialTab = routeValue(params.tab);
  const [tab, setTab] = useState<"shares" | "library" | "shopping">(
    initialTab === "library" || initialTab === "shopping" ? initialTab : "shares",
  );
  const shop = shoppingCounts(inbox.state);
  const [text, setText] = useState("");
  const [message, setMessage] = useState(routeValue(params.notice));
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [open, setOpen] = useState("");
  const counts = inboxCounts(inbox.state);
  const live = trips.filter((t) => !t.deletedAt);

  async function receive(raw: string, via: "clipboard" | "typed") {
    if (busy) return;
    setBusy(true);
    const r = await inbox.receive({ text: raw, via });
    setBusy(false);
    setMessage(r.message);
    if (r.ok) setText("");
  }
  async function pasteClipboard() {
    // Read only when tapped, so iOS shows its paste prompt at a moment the user expects.
    const raw = await Clipboard.getStringAsync().catch(() => "");
    if (!raw.trim()) return setMessage("복사한 링크가 없어요. SNS에서 ‘링크 복사’를 누른 뒤 다시 눌러 주세요.");
    await receive(raw, "clipboard");
  }

  const groups: ItemStatus[] = ["to_review", "needs_screenshot"];
  const items = sharedItems(inbox.state);
  const openItem = (itemId: string) => router.push({ pathname: "/inbox/[itemId]", params: { itemId } });
  return (
    <Page>
      {inbox.failed && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginBottom: 10 }}>
          보관함을 불러오지 못했어요. 저장된 내용을 지키기 위해 변경을 멈췄어요. 앱을 완전히 닫았다가 다시 열어 주세요.
        </Text>
      )}
      {!!inbox.error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginBottom: 10 }}>
          {inbox.error}
        </Text>
      )}
      <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 8 }}>
        SNS에서 ‘링크 복사’ 후 여기서 붙여 넣으면 보관함에 쌓여요. 일정은 나중에 정해도 돼요.
      </Text>
      <Action title={busy ? "저장 중…" : "복사한 링크 붙여넣기"} tone="primary" disabled={busy} onPress={pasteClipboard} />
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8, alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Field
            accessibilityLabel="링크나 글 직접 입력"
            placeholder="또는 링크·글 직접 붙여넣기"
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            maxLength={20000}
            style={{ minHeight: 44, marginBottom: 0 }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!text.trim() || busy}
          onPress={() => receive(text, "typed")}
          style={{
            minHeight: 44,
            paddingHorizontal: 14,
            justifyContent: "center",
            borderRadius: 10,
            borderWidth: 1,
            borderColor: ui.line,
            backgroundColor: ui.surface,
            opacity: !text.trim() || busy ? 0.4 : 1,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>저장</Text>
        </Pressable>
      </View>
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginTop: 10 }}>
          {message}
        </Text>
      )}
      <View style={{ height: 16 }} />
      <Segments
        value={tab}
        onChange={(v) => {
          setTab(v);
          setOpen("");
        }}
        options={[
          { id: "shares", label: `받은 공유 ${items.filter((i) => itemStatus(i) !== "done").length}` },
          { id: "library", label: `내 보관함 ${inbox.state.library.length}` },
          { id: "shopping", label: `쇼핑템 ${shop.left}` },
        ]}
      />
      {tab === "shares" && (
        <>
          {!items.length && (
            <Text style={{ fontSize: 16, color: ui.muted, lineHeight: 22 }}>
              아직 받은 공유가 없어요. Instagram·샤오홍슈에서 ‘링크 복사’를 누르고 위 버튼을 눌러 보세요.
            </Text>
          )}
          {counts.to_review > 0 && (
            <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 4 }}>
              게시물 {counts.to_review}개에서 장소 후보 {counts.places}곳을 확인할 수 있어요.
            </Text>
          )}
          {groups.map((g) => {
            const list = items.filter((i) => itemStatus(i) === g);
            if (!list.length) return null;
            return (
              <View key={g} style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, marginTop: 6 }}>
                  {statusLabel[g]} · {list.length}
                </Text>
                {list.map((i) => (
                  <ItemRow
                    key={i.id}
                    item={i}
                    status={g}
                    pending={pendingCandidates(i).length}
                    onPress={() => openItem(i.id)}
                  />
                ))}
              </View>
            );
          })}
          {counts.done > 0 && (
            <>
              <Action
                title={showDone ? "정리 완료 접기" : `정리 완료 ${counts.done}개 보기`}
                tone="link"
                onPress={() => setShowDone(!showDone)}
              />
              {showDone &&
                items
                  .filter((i) => itemStatus(i) === "done")
                  .map((i) => (
                    <ItemRow key={i.id} item={i} status="done" pending={0} onPress={() => openItem(i.id)} />
                  ))}
            </>
          )}
        </>
      )}
      {tab === "shopping" && <ShoppingPanel initialFilter={routeValue(params.trip) || "all"} />}
      {tab === "library" && (
        <>
          <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 4, lineHeight: 22 }}>
            아직 여행이 정해지지 않은 장소예요. 여행을 만들면 여기서 바로 연결할 수 있어요.
          </Text>
          {!inbox.state.library.length && (
            <Text style={{ fontSize: 16, color: ui.muted, marginTop: 8 }}>
              받은 공유에서 장소를 고르고 ‘내 보관함’에 저장하면 여기에 모여요.
            </Text>
          )}
          {inbox.state.library.map((p) => {
            const linked = (p.tripIds || []).map((id) => live.find((t) => t.id === id)?.name).filter(Boolean);
            const expanded = open === p.id;
            return (
              <View key={p.id} style={{ borderBottomWidth: 1, borderBottomColor: ui.line }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setOpen(expanded ? "" : p.id)}
                  style={{ paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, color: ui.ink }}>{p.name}</Text>
                    <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>
                      {[p.area || "지역 미정", p.category, platformLabel(p.platform), "주소 미확인"].join(" · ")}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 16, color: linked.length ? ui.ink : ui.muted }}>
                    {linked.length ? linked.join(", ") : "여행 미정"}
                  </Text>
                </Pressable>
                {expanded && (
                  <View style={{ paddingBottom: 12, gap: 8 }}>
                    <Text style={{ fontSize: 16, color: ui.muted }}>여행에 연결</Text>
                    {!live.length && (
                      <Text style={{ fontSize: 16, color: ui.muted }}>먼저 여행을 만들어 주세요.</Text>
                    )}
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {live.map((t) => (
                        <Chip
                          key={t.id}
                          label={(p.tripIds || []).includes(t.id) ? `${t.name} ✓` : t.name}
                          selected={(p.tripIds || []).includes(t.id)}
                          onPress={() => setMessage(inbox.linkLibrary(p.id, t.id).message)}
                        />
                      ))}
                    </View>
                    <View style={{ flexDirection: "row", gap: 16 }}>
                      {!!p.sourceUrl && (
                        <Action title="원본 보기" tone="link" onPress={() => Linking.openURL(p.sourceUrl)} />
                      )}
                      <Action
                        title="보관함에서 지우기"
                        tone="link"
                        onPress={() => {
                          setOpen("");
                          setMessage(inbox.removeLibrary(p.id).message);
                        }}
                      />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </>
      )}
    </Page>
  );
}

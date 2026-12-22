import { guessTripCity, multiCity, suggestTrip } from "../../tripCity";
import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Linking, ActivityIndicator, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Page, Action, Field } from "../../ui";
import { ui } from "../../theme";
import { localToday } from "../../planner";
import { useInbox } from "../../inboxStore";
import { useTrips } from "../../store";
import { itemStatus, pendingCandidates } from "../../inbox";
import { platformLabel, postLink, placeKey } from "../../capture";
import { pickCapture } from "../../captureMedia";
import { readInboxItem } from "../../inboxRun";
import { MediaStrip } from "../../captureUI";
import { Chip } from "../../inboxUI";
import { Sheet } from "../../sheet";
import { routeValue } from "../../route";
import { shoppingList } from "../../shopping";
import { tipList } from "../../postReading";
import type { ReadProduct, ReadTip } from "../../postReading";
import { ShoppingRow } from "../../shoppingUI";
import { suggestSlot } from "../../slotSuggest";
import { tripPlaces } from "../../data";
import { addressProgress, isConfirmed } from "../../addressCheck";
import { AddressBar } from "../../addressCheckUI";

// 저장 확인 (12-21 design): one saved post → 장소 · 살 것 · 꿀팁 read in one call, all on one screen,
// saved with one button to the trip whose city the post names. Wrong rows are unticked or moved with ···.
const hint = {
  link_only:
    "링크만 받았어요. Afield는 SNS 페이지를 대신 열어 읽지 않아요. 게시물 화면을 스크린샷으로 넣어 주면 장소·살 것·꿀팁을 찾아 드려요.",
  title: "제목만 받았어요. 본문이나 영상 화면을 스크린샷으로 넣어 주면 더 정확해요.",
  text: "",
  screen: "",
};
const tipWhere = (t: ReadTip, city: string) =>
  t.kind === "place" ? `${t.place} 메모에 넣어요` : t.kind === "prep" ? "출발 전에 챙길 것" : city ? `${city} 꿀팁` : "도시 꿀팁";

type Fix = { kind: "place"; id: string; name: string } | { kind: "product"; p: ReadProduct } | null;

export default function InboxItemScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ itemId?: string; tripId?: string }>();
  const itemId = routeValue(params.itemId);
  // Opened from a trip's capture screen: save to that trip unless the traveler picks another.
  const fromTrip = routeValue(params.tripId);
  const inbox = useInbox();
  const { trips, place: placeOnDay } = useTrips();
  const live = trips.filter((t) => !t.deletedAt);
  const item = inbox.state.items.find((i) => i.id === itemId);
  // Places just saved to a planned trip: offer an empty spot in the plan for each.
  const [justSaved, setJustSaved] = useState<{ tripId: string; names: string[] } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Products and tips the traveler unticked (or moved to places) before saving.
  const [off, setOff] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<string>("library");
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [fix, setFix] = useState<Fix>(null);
  const [area, setArea] = useState("");
  const [name, setName] = useState("");
  const [product, setProduct] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const locked = useRef(false);
  const seen = useRef(new Set<string>());
  const autoRead = useRef("");
  const pending = item ? pendingCandidates(item) : [];
  const pendingKey = pending.map((c) => c.id).join("|");
  // New candidates (reading, manual add) start selected; decided ones drop out.
  useEffect(() => {
    setSelected((old) => {
      const next = new Set<string>();
      for (const c of pending) if (old.has(c.id) || !seen.current.has(c.id)) next.add(c.id);
      for (const c of pending) seen.current.add(c.id);
      return next;
    });
  }, [pendingKey]);
  // Save to the trip whose city this post names (decided 12-19: no extra choice when it's clear).
  const autoTarget = useRef("");
  useEffect(() => {
    if (!item || autoTarget.current === item.id) return;
    autoTarget.current = item.id;
    const guess = suggestTrip(live, localToday(), item.post.name, item.post.caption, item.post.capture?.screenText);
    setTarget((fromTrip && live.some((t) => t.id === fromTrip) ? fromTrip : guess) || "library");
  }, [item?.id, live.length]);
  // Read the post once when it arrives with screenshots or a caption and nothing was read yet.
  useEffect(() => {
    if (!item || autoRead.current === item.id || item.reading) return;
    const status = item.post.capture?.extraction?.status;
    const canRead = item.post.capture?.media.length ? status === "not_requested" : item.readable === "text";
    if (!canRead) return;
    autoRead.current = item.id;
    run(item);
  }, [item?.id]);
  if (!item)
    return (
      <Page>
        <Text style={{ fontSize: 16, color: ui.muted }}>보관함 항목을 찾을 수 없어요.</Text>
        <Action title="보관함으로" tone="secondary" onPress={() => router.replace("/inbox")} />
      </Page>
    );
  const current = item;
  const link = postLink(current.post);
  const chosen = pending.filter((c) => selected.has(c.id)).map((c) => c.id);
  const targetTrip = target === "library" ? undefined : live.find((t) => t.id === target);
  const targetName = targetTrip ? targetTrip.name : "내 보관함";
  // A multi-city trip: hint only the city this post talks about, never just the first city.
  const tripCity = !targetTrip
    ? ""
    : multiCity(targetTrip)
      ? guessTripCity(targetTrip, current.post.name, current.post.caption, current.post.capture?.screenText)
      : targetTrip.city;
  const city = (area.trim() || tripCity || "").trim();
  const reading = current.reading && !current.reading.savedAt ? current.reading : undefined;
  const products = (reading?.products || []).filter((p) => !off.has(p.id + ":moved"));
  const tips = reading?.tips || [];
  const keptProducts = products.filter((p) => !off.has(p.id));
  const keptTips = tips.filter((t) => !off.has(t.id));
  const linked = (placeName: string) => products.filter((p) => p.place && placeKey(p.place) === placeKey(placeName));
  const placeTips = (placeName: string) => tips.filter((t) => t.kind === "place" && placeKey(t.place) === placeKey(placeName));
  const postShopping = shoppingList(inbox.state).filter((x) => x.sourceItemId === current.id);
  const savedTips = tipList(inbox.state).filter((t) => t.sourceItemId === current.id);
  const nextItem = inbox.state.items.find((i) => i.id !== current.id && itemStatus(i) === "to_review");
  const total = chosen.length + keptProducts.length + keptTips.length;
  const offerTrip = justSaved ? live.find((t) => t.id === justSaved.tripId) : undefined;
  const offers = offerTrip
    ? tripPlaces(offerTrip)
        .filter((p) => justSaved!.names.some((n) => placeKey(n) === placeKey(p.name)))
        .map((p) => ({ p, offer: suggestSlot(offerTrip, p as any, localToday()) }))
        .filter((x) => x.offer)
        .slice(0, 4)
    : [];
  // Addresses of what was just saved are still unconfirmed: offer to go through them one by one.
  const toCheck = offerTrip?.importedPlaces?.find(
    (p) => !isConfirmed(p) && justSaved!.names.some((n) => placeKey(n) === placeKey(p.name)),
  );
  const checkPost = toCheck?.sourcePostIds.at(-1) || "";
  const checked = addressProgress(offerTrip, checkPost);
  const nothingFound = !pending.length && !products.length && !tips.length;
  const extraction = current.post.capture?.extraction;

  async function run(it = current) {
    if (locked.current) return;
    locked.current = true;
    setMessage("");
    try {
      const r = await readInboxItem(it, area || tripCity, inbox, setBusy);
      setOff(new Set());
      if (r.message) setMessage(r.message);
    } finally {
      locked.current = false;
      setBusy("");
    }
  }
  async function addScreens() {
    if (locked.current) return;
    locked.current = true;
    setMessage("");
    let fresh = current;
    try {
      setBusy("선택한 파일 저장 중");
      const picked = await pickCapture(setBusy);
      if (!picked) return;
      const r = inbox.attachMedia(current.id, picked);
      if (!r.ok) return setMessage(r.message);
      fresh = {
        ...current,
        post: {
          ...current.post,
          capture: { kind: picked.kind, media: picked.media, note: "", createdAt: "", extraction: { status: "not_requested" as const } },
        },
      };
    } catch (e) {
      setMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "파일을 읽지 못했어요.");
      return;
    } finally {
      locked.current = false;
      setBusy("");
    }
    await run(fresh);
  }
  function toggle(set: Set<string>, id: string, apply: (s: Set<string>) => void) {
    const next = new Set(set);
    next.has(id) ? next.delete(id) : next.add(id);
    apply(next);
  }
  function save() {
    if (!total) return;
    const tripId = targetTrip?.id;
    const r1 = inbox.saveReading(current.id, {
      products: keptProducts,
      tips: keptTips,
      tripId,
      city,
      media: current.post.capture?.media || [],
    });
    let placesOk = true;
    let placeMsg = "";
    if (chosen.length) {
      const r2 = targetTrip ? inbox.toTrip(current.id, chosen, targetTrip.id) : inbox.toLibrary(current.id, chosen, area);
      placesOk = r2.ok;
      placeMsg = r2.message;
    }
    if (!placesOk) return setMessage(placeMsg);
    if (chosen.length && targetTrip)
      setJustSaved({ tripId: targetTrip.id, names: pending.filter((c) => chosen.includes(c.id)).map((c) => c.name) });
    const parts = [
      chosen.length ? `장소 ${chosen.length}` : "",
      r1.products ? `살 것 ${r1.products}` : "",
      r1.tips ? `꿀팁 ${r1.tips}` : "",
    ].filter(Boolean);
    setOff(new Set());
    setMessage(parts.length ? `${targetName}에 ${parts.join(" · ")} 저장했어요.` : placeMsg || "이미 저장돼 있어요.");
  }
  function applyFix(action: "toShopping" | "reject" | "toPlace") {
    if (!fix) return;
    if (fix.kind === "place") {
      const r =
        action === "toShopping"
          ? inbox.shopCandidates(current.id, [fix.id], { where: city, tripId: targetTrip?.id })
          : inbox.reject(current.id, [fix.id]);
      setMessage(r.message);
    } else if (action === "toPlace") {
      const r = inbox.addCandidate(current.id, fix.p.name);
      if (r.ok) setOff((o) => new Set([...o, fix.p.id + ":moved"]));
      setMessage(r.message);
    }
    setFix(null);
  }

  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <Page>
        <Text style={{ fontSize: 16, color: ui.muted }}>
          {platformLabel(current.post.platform)} · {current.via === "share" ? "공유로 받음" : "붙여넣기"} · {current.receivedAt.slice(0, 10)}
        </Text>
        <Text style={{ fontSize: 22, fontWeight: "800", color: ui.ink, marginTop: 4 }}>{current.post.name}</Text>
        {!!current.post.caption && current.post.caption !== current.post.name && (
          <Text numberOfLines={3} style={{ fontSize: 16, color: ui.muted, lineHeight: 22, marginTop: 6 }}>
            {current.post.caption}
          </Text>
        )}
        <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
          {!!link && <Action title="원본 열기" tone="link" onPress={() => Linking.openURL(link)} />}
          {!!current.post.capture && (
            <Action title="스크린샷 다시 선택" tone="link" disabled={!!busy} onPress={addScreens} />
          )}
          {(!!current.post.capture?.media.length || current.readable === "text") && !busy && (
            <Action title="다시 찾기" tone="link" onPress={() => run()} />
          )}
        </View>
        {!!current.post.capture?.media.length && <MediaStrip media={current.post.capture.media} />}

        {!!hint[current.readable] && !current.post.capture?.media.length && (
          <View style={st.card}>
            <Text style={{ fontSize: 16, color: ui.ink, lineHeight: 23 }}>{hint[current.readable]}</Text>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={addScreens} style={[st.pick, { marginTop: 12 }]}>
              <Ionicons name="images-outline" size={22} color={ui.ink} />
              <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>스크린샷 넣기</Text>
            </Pressable>
          </View>
        )}
        {!!busy && (
          <View style={[st.card, { flexDirection: "row", alignItems: "center", gap: 12 }]}>
            <ActivityIndicator color={ui.ink} />
            <Text style={{ fontSize: 16, color: ui.ink, flex: 1 }}>{busy}</Text>
          </View>
        )}
        {extraction && extraction.status !== "done" && extraction.status !== "not_requested" && !busy && (
          <Text style={{ fontSize: 16, color: ui.danger, marginTop: 8 }}>{extraction.message || "인식하지 못했어요."}</Text>
        )}

        {!nothingFound && (
          <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
            {[
              ["장소", pending.length],
              ["살 것", products.length],
              ["꿀팁", tips.length],
            ].map(([label, n]) => (
              <View key={label} style={st.count}>
                <Text style={{ fontSize: 22, fontWeight: "800", color: ui.ink }}>{n}</Text>
                <Text style={{ fontSize: 15, fontWeight: "600", color: ui.lemonInk }}>{label}</Text>
              </View>
            ))}
          </View>
        )}

        {pending.length > 0 && (
          <View style={st.card}>
            <SectionTitle icon="location-outline" title="장소" />
            {pending.map((c, i) => {
              const on = selected.has(c.id);
              const buy = linked(c.name).length;
              const ptips = placeTips(c.name);
              return (
                <Row
                  key={c.id}
                  first={i === 0}
                  on={on}
                  onPress={() => toggle(selected, c.id, setSelected)}
                  onMore={() => setFix({ kind: "place", id: c.id, name: c.name })}
                  title={c.name}
                  sub={[c.confidence === "low" ? "장소가 맞는지 확인해 주세요" : "", ...ptips.map((t) => "꿀팁: " + t.text)].filter(Boolean).join("\n")}
                  badge={buy ? `살 것 ${buy}` : ""}
                />
              );
            })}
          </View>
        )}
        {products.length > 0 && (
          <View style={st.card}>
            <SectionTitle icon="bag-handle-outline" title="살 것" />
            {products.map((p, i) => (
              <Row
                key={p.id}
                first={i === 0}
                on={!off.has(p.id)}
                onPress={() => toggle(off, p.id, setOff)}
                onMore={() => setFix({ kind: "product", p })}
                title={[p.brand, p.name].filter(Boolean).join(" ")}
                sub={p.note}
                right={p.place || p.where}
              />
            ))}
          </View>
        )}
        {tips.length > 0 && (
          <View style={st.card}>
            <SectionTitle icon="bulb-outline" title="꿀팁" />
            {tips.map((t, i) => (
              <Row
                key={t.id}
                first={i === 0}
                on={!off.has(t.id)}
                onPress={() => toggle(off, t.id, setOff)}
                title={t.text}
                sub={tipWhere(t, city)}
                wrap
              />
            ))}
          </View>
        )}
        {nothingFound && !busy && current.readable !== "link_only" && (
          <Text style={{ fontSize: 16, color: ui.muted, marginTop: 16, lineHeight: 23 }}>
            {current.post.candidates.length || postShopping.length
              ? "이 게시물은 모두 정리했어요."
              : "아직 찾은 게 없어요. 스크린샷을 넣거나 아래에서 직접 추가해 주세요."}
          </Text>
        )}

        <Pressable accessibilityRole="button" onPress={() => setAdding(!adding)} style={st.more}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>직접 추가</Text>
          <Ionicons name={adding ? "chevron-up" : "chevron-down"} size={18} color={ui.muted} />
        </Pressable>
        {adding && (
          <View style={{ gap: 8 }}>
            <AddLine
              placeholder="장소 이름 · 예: Lune Croissanterie"
              value={name}
              onChange={setName}
              onAdd={() => {
                const r = inbox.addCandidate(current.id, name);
                setMessage(r.message);
                if (r.ok) setName("");
              }}
            />
            <AddLine
              placeholder="살 것 · 예: 이솝 핸드크림"
              value={product}
              onChange={setProduct}
              onAdd={() => {
                const r = inbox.addShopping({ name: product, sourceItemId: current.id, where: city, tripId: targetTrip?.id });
                setMessage(r.message);
                if (r.ok) setProduct("");
              }}
            />
          </View>
        )}

        {!!message && (
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginTop: 14, lineHeight: 22 }}>
            {message}
          </Text>
        )}

        {toCheck && offerTrip && (
          <View style={st.card}>
            <AddressBar done={checked.done} total={checked.total} />
            <Action
              title="주소 확인하기 →"
              tone="primary"
              onPress={() =>
                router.push({
                  pathname: "/trip/[tripId]/place/[placeId]",
                  params: { tripId: offerTrip.id, placeId: toCheck.id, postId: checkPost },
                })
              }
            />
          </View>
        )}
        {offers.length > 0 && offerTrip && (
          <View style={[st.card, { backgroundColor: ui.lemon }]}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>일정 빈 칸에 넣을까요?</Text>
            {offers.map(({ p, offer }) => (
              <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, color: ui.ink }}>{p.name}</Text>
                  <Text style={{ fontSize: 15, color: ui.lemonInk, marginTop: 2 }}>{offer!.label}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name} ${offer!.label}에 넣기`}
                  onPress={() => {
                    const confirmed = !("matchStatus" in p) || p.matchStatus === "confirmed";
                    if (!confirmed)
                      return router.push({
                        pathname: "/trip/[tripId]/place/[placeId]",
                        params: { tripId: offerTrip.id, placeId: p.id, date: offer!.date, addToDay: "1" },
                      });
                    const r = placeOnDay(offerTrip.id, p.id, p.name, offer!.date, offer!.time);
                    setMessage(r.ok ? `${p.name}, ${offer!.label}에 넣었어요.` : r.message);
                  }}
                  style={{ minHeight: 40, paddingHorizontal: 16, justifyContent: "center", borderRadius: 10, backgroundColor: ui.ink }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "700", color: ui.lemon }}>넣기</Text>
                </Pressable>
              </View>
            ))}
            <Text style={{ fontSize: 15, color: ui.lemonInk, lineHeight: 21 }}>주소 확인이 필요한 곳은 확인 화면으로 가요.</Text>
          </View>
        )}
        {(postShopping.length > 0 || savedTips.length > 0) && (
          <View style={st.card}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink, marginBottom: 4 }}>이 게시물에서 저장한 것</Text>
            {postShopping.map((x) => (
              <View key={x.id} style={{ borderTopWidth: 1, borderTopColor: ui.subtle }}>
                <ShoppingRow
                  item={x}
                  tripName={live.find((t) => t.id === x.tripId)?.name}
                  onToggle={() => setMessage(inbox.setBought(x.id, !x.boughtAt).message)}
                  onPress={() => router.push({ pathname: "/inbox", params: { tab: "shopping" } })}
                />
              </View>
            ))}
            {savedTips.map((t) => (
              <View key={t.id} style={{ flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: ui.subtle }}>
                <Ionicons name="bulb-outline" size={20} color={ui.ink} />
                <Text style={{ flex: 1, fontSize: 16, color: ui.ink, lineHeight: 22 }}>{t.text}</Text>
              </View>
            ))}
          </View>
        )}

        <Decided current={current} live={live} onUndo={(id) => setMessage(inbox.undo(current.id, id).message)} />

        <View style={{ flexDirection: "row", gap: 16, marginTop: 18, flexWrap: "wrap" }}>
          <Action
            title={current.archivedAt ? "다시 확인할 목록으로" : "이 게시물 정리 완료"}
            tone="link"
            onPress={() => setMessage(inbox.archive(current.id, !current.archivedAt).message)}
          />
          <Action
            title="보관함에서 지우기"
            tone="link"
            onPress={() => {
              inbox.remove(current.id);
              router.replace({ pathname: "/inbox", params: { notice: "보관함에서 지웠어요. 이미 저장한 장소는 그대로 있어요." } });
            }}
          />
        </View>
        <View style={{ height: 170 }} />
      </Page>

      <View style={st.bar}>
        {total > 0 ? (
          <>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={save} style={[st.btn, !!busy && st.btnOff]}>
              <Text style={[st.btnText, { color: ui.lemon }]}>{targetName}에 저장</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={{ paddingTop: 12, alignItems: "center" }}>
              <Text style={{ fontSize: 16, color: ui.muted }}>
                저장할 곳 바꾸기{city && !targetTrip ? ` · ${city}` : ""}
              </Text>
            </Pressable>
          </>
        ) : nextItem ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace({ pathname: "/inbox/[itemId]", params: { itemId: nextItem.id } })}
            style={st.btn}
          >
            <Text style={[st.btnText, { color: ui.lemon }]}>다음 게시물 확인</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={[st.btn, { backgroundColor: ui.surface, borderWidth: 1, borderColor: ui.line }]}>
            <Text style={[st.btnText, { color: ui.ink }]}>완료</Text>
          </Pressable>
        )}
      </View>

      <Sheet visible={picking} title="저장할 곳" onClose={() => setPicking(false)}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {live.map((t) => (
            <Chip key={t.id} label={t.name} selected={target === t.id} onPress={() => setTarget(t.id)} />
          ))}
          <Chip label="내 보관함 (여행 미정)" selected={target === "library"} onPress={() => setTarget("library")} />
        </View>
        {target === "library" && (
          <Field
            accessibilityLabel="지역"
            placeholder="지역 (선택) · 예: 도쿄, 멜버른"
            value={area}
            onChangeText={setArea}
            maxLength={80}
            style={{ marginTop: 12, marginBottom: 0, minHeight: 44 }}
          />
        )}
        <Action title="확인" tone="primary" onPress={() => setPicking(false)} />
      </Sheet>

      <Sheet visible={!!fix} title={fix?.kind === "place" ? fix.name : fix?.kind === "product" ? fix.p.name : ""} onClose={() => setFix(null)}>
        {fix?.kind === "place" ? (
          <>
            <SheetLine icon="bag-handle-outline" label="살 것으로 옮기기" onPress={() => applyFix("toShopping")} />
            <SheetLine icon="close-circle-outline" label="장소 아님 · 빼기" onPress={() => applyFix("reject")} />
          </>
        ) : (
          <>
            <SheetLine icon="location-outline" label="장소로 옮기기" onPress={() => applyFix("toPlace")} />
            <SheetLine
              icon="close-circle-outline"
              label="빼기"
              onPress={() => {
                if (fix?.kind === "product") setOff((o) => new Set([...o, fix.p.id]));
                setFix(null);
              }}
            />
          </>
        )}
      </Sheet>
    </View>
  );
}

function SectionTitle({ icon, title }: { icon: React.ComponentProps<typeof Ionicons>["name"]; title: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 }}>
      <View style={st.icon}>
        <Ionicons name={icon} size={18} color={ui.ink} />
      </View>
      <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>{title}</Text>
    </View>
  );
}

function Row({
  first,
  on,
  onPress,
  onMore,
  title,
  sub,
  badge,
  right,
  wrap,
}: {
  first: boolean;
  on: boolean;
  onPress: () => void;
  onMore?: () => void;
  title: string;
  sub?: string;
  badge?: string;
  right?: string;
  wrap?: boolean;
}) {
  return (
    <View style={[st.row, !first && { borderTopWidth: 1, borderTopColor: ui.subtle }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        onPress={onPress}
        style={{ flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 11 }}
      >
        <View style={[st.box, on && st.boxOn]}>{on && <Ionicons name="checkmark" size={15} color={ui.lemon} />}</View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={wrap ? undefined : 2} style={{ fontSize: 17, color: on ? ui.ink : ui.muted, lineHeight: 23 }}>
            {title}
          </Text>
          {!!sub && (
            <Text numberOfLines={3} style={{ fontSize: 15, color: ui.muted, marginTop: 2, lineHeight: 21 }}>
              {sub}
            </Text>
          )}
        </View>
        {!!badge && (
          <View style={st.badge}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: ui.ink }}>{badge}</Text>
          </View>
        )}
        {!!right && (
          <Text numberOfLines={1} style={{ fontSize: 15, color: ui.muted, maxWidth: 110 }}>
            {right}
          </Text>
        )}
      </Pressable>
      {onMore && (
        <Pressable accessibilityRole="button" accessibilityLabel="고치기" onPress={onMore} hitSlop={8} style={{ paddingLeft: 10, paddingVertical: 12 }}>
          <Ionicons name="ellipsis-horizontal" size={20} color={ui.muted} />
        </Pressable>
      )}
    </View>
  );
}

function AddLine({ placeholder, value, onChange, onAdd }: { placeholder: string; value: string; onChange: (v: string) => void; onAdd: () => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Field accessibilityLabel={placeholder} placeholder={placeholder} value={value} onChangeText={onChange} maxLength={90} style={{ marginBottom: 0, minHeight: 46 }} />
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={!value.trim()}
        onPress={onAdd}
        style={{ minHeight: 46, paddingHorizontal: 16, justifyContent: "center", borderRadius: 10, backgroundColor: ui.ink, opacity: value.trim() ? 1 : 0.3 }}
      >
        <Text style={{ fontSize: 16, fontWeight: "700", color: ui.lemon }}>추가</Text>
      </Pressable>
    </View>
  );
}

function SheetLine({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54 }}>
      <Ionicons name={icon} size={22} color={ui.ink} />
      <Text style={{ fontSize: 17, color: ui.ink }}>{label}</Text>
    </Pressable>
  );
}

function Decided({
  current,
  live,
  onUndo,
}: {
  current: NonNullable<ReturnType<typeof useInbox>["state"]["items"][number]>;
  live: { id: string; name: string }[];
  onUndo: (candidateId: string) => void;
}) {
  const decided = current.decisions
    .map((d) => ({ d, c: current.post.candidates.find((c) => c.id === d.candidateId) }))
    .filter((x) => x.c);
  if (!decided.length) return null;
  return (
    <View style={{ marginTop: 18 }}>
      <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 4 }}>정리한 장소</Text>
      {decided.map(({ d, c }) => (
        <View key={d.candidateId} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6, gap: 8 }}>
          <Text style={{ flex: 1, fontSize: 16, color: d.target === "rejected" ? ui.muted : ui.ink }}>{c!.name}</Text>
          <Text style={{ fontSize: 16, color: ui.muted }}>
            {d.target === "rejected" ? "장소 아님" : d.target === "library" ? "내 보관함" : live.find((t) => t.id === d.tripId)?.name || "여행"}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => onUndo(d.candidateId)} style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 6 }}>
            <Text style={{ fontSize: 16, color: ui.ink, textDecorationLine: "underline" }}>되돌리기</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  card: {
    backgroundColor: ui.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  count: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 12, backgroundColor: ui.lemon },
  icon: { width: 30, height: 30, borderRadius: 9, backgroundColor: ui.lemon, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start" },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: "#8A8A8A", alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: ui.ink, borderColor: ui.ink },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: ui.lemon, borderWidth: 1.5, borderColor: ui.ink },
  pick: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 14, backgroundColor: ui.lemon },
  more: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 50, marginTop: 14, paddingHorizontal: 4 },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 30,
    backgroundColor: ui.bg,
    borderTopWidth: 1,
    borderTopColor: ui.line,
  },
  btn: { minHeight: 56, borderRadius: 16, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" },
  btnOff: { backgroundColor: "#D6D6D6" },
  btnText: { fontSize: 18, fontWeight: "800", color: "#fff" },
});

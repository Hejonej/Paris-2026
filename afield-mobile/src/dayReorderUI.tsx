// Drag the ≡ handle to change the order of one day's stops. Plain PanResponder + Animated so it
// runs in Expo Go without extra native modules. Times are recalculated live to follow the order.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Day, Entry, Trip } from "./data";
import { retimeDay, moveItem, reorderedDays } from "./dayReorder";
import { placeText } from "./placeText";
import { editHaptic } from "./haptics";
import { ui } from "./theme";

const ROW = 58;
const EDGE = 56;

export function DayReorder({
  trip,
  day,
  onSave,
  onCancel,
}: {
  trip: Trip;
  day: Day;
  /** Returns an error message, or "" when saved. */
  onSave: (days: Day[]) => string;
  onCancel: () => void;
}) {
  const [order, setOrder] = useState<Entry[]>(() => day.items);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<{ index: number; entry: Entry }[]>([]);
  const dragY = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const view = useRef({ top: 0, height: 0, content: 0 });
  const listBox = useRef<View>(null);
  const gesture = useRef({ from: -1, over: -1, startScroll: 0, dy: 0, moveY: 0 });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setOrder(day.items);
    setRemoved([]);
    setError("");
  }, [day]);
  useEffect(() => () => stopAuto(), []);

  const rows = useMemo(() => retimeDay(trip, day.date, day.items, order), [trip, day, order]);
  const changed = order.length !== day.items.length || order.some((e, i) => e.id !== day.items[i]?.id);
  const remove = (i: number) => {
    editHaptic();
    setRemoved((r) => [...r, { index: i, entry: order[i] }]);
    setOrder((o) => o.filter((_, k) => k !== i));
  };
  const restore = () => {
    const last = removed[removed.length - 1];
    if (!last) return;
    setRemoved((r) => r.slice(0, -1));
    setOrder((o) => [...o.slice(0, last.index), last.entry, ...o.slice(last.index)]);
  };

  function track() {
    const g = gesture.current;
    const delta = g.dy + scrollY.current - g.startScroll;
    dragY.setValue(delta);
    const over = Math.max(0, Math.min(order.length - 1, Math.round(g.from + delta / ROW)));
    if (over !== g.over) {
      g.over = over;
      editHaptic();
      setDrag({ from: g.from, over });
    }
  }
  function stopAuto() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }
  function autoScroll() {
    const g = gesture.current,
      v = view.current;
    const dir = g.moveY < v.top + EDGE ? -1 : g.moveY > v.top + v.height - EDGE ? 1 : 0;
    if (!dir) return stopAuto();
    if (timer.current) return;
    timer.current = setInterval(() => {
      const max = Math.max(0, v.content - v.height);
      const next = Math.max(0, Math.min(max, scrollY.current + dir * 9));
      if (next === scrollY.current) return;
      scrollY.current = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      track();
    }, 16);
  }
  const handlers = {
    start(index: number) {
      gesture.current = { from: index, over: index, startScroll: scrollY.current, dy: 0, moveY: 0 };
      dragY.setValue(0);
      editHaptic();
      setError("");
      setDrag({ from: index, over: index });
      listBox.current?.measureInWindow((_x, y, _w, h) => {
        view.current.top = y;
        view.current.height = h;
      });
    },
    move(dy: number, moveY: number) {
      gesture.current.dy = dy;
      gesture.current.moveY = moveY;
      track();
      autoScroll();
    },
    end() {
      stopAuto();
      const { from, over } = gesture.current;
      if (from >= 0 && over >= 0 && from !== over) setOrder((o) => moveItem(o, from, over));
      gesture.current.from = -1;
      dragY.setValue(0);
      setDrag(null);
    },
  };
  const latest = useRef(handlers);
  latest.current = handlers;

  const shiftOf = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < drag.over && i > drag.from && i <= drag.over) return -ROW;
    if (drag.from > drag.over && i >= drag.over && i < drag.from) return ROW;
    return 0;
  };

  return (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 14, lineHeight: 21, color: ui.muted, marginBottom: 10 }}>
        ≡ 를 잡고 끌어서 순서를 바꾸고, 휴지통으로 지울 수 있어요. 순서는 그대로 두고 첫 시각과 마지막 시각 사이에서 시간만 다시
        계산해요. 항공·예약 시간은 그대로예요.
      </Text>
      <View
        ref={listBox}
        style={{ flex: 1 }}
        onLayout={(e) => (view.current.height = e.nativeEvent.layout.height)}
      >
        <ScrollView
          ref={scroll}
          scrollEnabled={!drag}
          scrollEventThrottle={16}
          onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
          onContentSizeChange={(_w, h) => (view.current.content = h)}
          contentContainerStyle={{ paddingBottom: 12 }}
        >
          {rows.map((r, i) => (
            <ReorderRow
              key={r.entry.id}
              index={i}
              count={rows.length}
              entry={r.entry}
              oldTime={r.oldTime}
              pinned={r.pinned}
              dragging={drag?.from === i}
              shift={shiftOf(i)}
              dragY={dragY}
              handlers={latest}
              onMove={(to) => setOrder((o) => moveItem(o, i, to))}
              onDelete={() => remove(i)}
            />
          ))}
        </ScrollView>
      </View>
      {!!removed.length && (
        <Pressable accessibilityRole="button" onPress={restore} style={{ minHeight: 40, justifyContent: "center" }}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: ui.blue }}>
            지울 예정 {removed.length}개 · 마지막 삭제 되돌리기
          </Text>
        </Pressable>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, fontSize: 14, marginTop: 8 }}>
          {error}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: ui.line }}>
        <Pressable
          accessibilityRole="button"
          onPress={changed ? () => (setOrder(day.items), setRemoved([])) : onCancel}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 48,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: ui.line,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>{changed ? "처음 순서로" : "닫기"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !changed }}
          disabled={!changed}
          onPress={() => {
            const message = onSave(reorderedDays(trip, day.date, order));
            if (message) setError(message);
          }}
          style={({ pressed }) => ({
            flex: 2,
            minHeight: 48,
            borderRadius: 10,
            backgroundColor: ui.ink,
            alignItems: "center",
            justifyContent: "center",
            opacity: !changed ? 0.4 : pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: "white" }}>{removed.length ? `저장 (${removed.length}개 삭제)` : "이 순서로 저장"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ReorderRow({
  index,
  count,
  entry,
  oldTime,
  pinned,
  dragging,
  shift,
  dragY,
  handlers,
  onMove,
  onDelete,
}: {
  index: number;
  count: number;
  entry: Entry;
  oldTime: string;
  pinned: boolean;
  dragging: boolean;
  shift: number;
  dragY: Animated.Value;
  handlers: React.MutableRefObject<{
    start: (i: number) => void;
    move: (dy: number, moveY: number) => void;
    end: () => void;
  }>;
  onMove: (to: number) => void;
  onDelete: () => void;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  const indexRef = useRef(index);
  indexRef.current = index;
  useEffect(() => {
    Animated.timing(offset, { toValue: shift, duration: 120, useNativeDriver: true }).start();
  }, [shift]);
  // After a drop the list re-renders in the new order: snap rows back without animating.
  useEffect(() => {
    offset.setValue(0);
  }, [index]);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderGrant: () => handlers.current.start(indexRef.current),
      onPanResponderMove: (_e, g) => handlers.current.move(g.dy, g.moveY),
      onPanResponderRelease: () => handlers.current.end(),
      onPanResponderTerminate: () => handlers.current.end(),
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;
  const moved = entry.time !== oldTime;
  return (
    <Animated.View
      accessible
      accessibilityLabel={`${entry.time} ${placeText(entry.name)}, ${index + 1}번째`}
      accessibilityActions={[
        { name: "moveUp", label: "위로 옮기기" },
        { name: "moveDown", label: "아래로 옮기기" },
        { name: "delete", label: "삭제" },
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "moveUp" && index > 0) onMove(index - 1);
        if (e.nativeEvent.actionName === "moveDown" && index < count - 1) onMove(index + 1);
        if (e.nativeEvent.actionName === "delete") onDelete();
      }}
      style={{
        height: ROW,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingLeft: 4,
        borderBottomWidth: 1,
        borderColor: ui.line,
        backgroundColor: ui.surface,
        zIndex: dragging ? 10 : 0,
        ...(dragging
          ? {
              shadowColor: "#000",
              shadowOpacity: 0.15,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
              elevation: 6,
              borderRadius: 8,
              borderBottomWidth: 0,
            }
          : null),
        transform: [{ translateY: dragging ? dragY : offset }, { scale: dragging ? 1.02 : 1 }],
      }}
    >
      <View style={{ width: 52 }}>
        <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, fontVariant: ["tabular-nums"] }}>
          {entry.time}
        </Text>
        {moved && (
          <Text style={{ fontSize: 12, color: ui.muted, textDecorationLine: "line-through", fontVariant: ["tabular-nums"] }}>
            {oldTime}
          </Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>
          {placeText(entry.name)}
        </Text>
        {(pinned || !!entry.visitedOn) && (
          <Text numberOfLines={1} style={{ fontSize: 12, color: ui.muted, marginTop: 2 }}>
            {[entry.visitedOn ? "다녀옴" : "", pinned ? "시간 고정" : ""].filter(Boolean).join(" · ")}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${placeText(entry.name)} 삭제`}
        onPress={onDelete}
        hitSlop={4}
        style={{ width: 36, height: ROW, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name="trash-outline" size={19} color={ui.danger} />
      </Pressable>
      <View
        {...pan.panHandlers}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        hitSlop={{ top: 6, bottom: 6, left: 12, right: 8 }}
        style={{ width: 52, height: ROW, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name="reorder-three" size={26} color={dragging ? ui.blue : ui.muted} />
      </View>
    </Animated.View>
  );
}

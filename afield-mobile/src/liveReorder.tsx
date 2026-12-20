// Reorder and delete right in the itinerary list, without opening an editor:
// hold a stop (~0.4 s) and drag it up or down; swipe it left to delete.
// Rows have different heights (route legs, notes), so positions come from each row's onLayout.
// Plain PanResponder + Animated so it runs in Expo Go without extra native modules.
import React, { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, ScrollView, View, useWindowDimensions } from "react-native";
import { SwipeRow } from "./swipeRow";
import { ui } from "./theme";
import { editHaptic } from "./haptics";

const HOLD_MS = 380;
const SLOP = 8;

type Box = { y: number; h: number };

export function useLiveReorder({
  ids,
  onDrop,
  scroll,
  scrollY,
}: {
  /** Ids of the rows as shown, top to bottom. */
  ids: string[];
  onDrop: (id: string, toIndex: number) => void;
  scroll: React.RefObject<ScrollView | null>;
  scrollY: React.MutableRefObject<number>;
}) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const [swiping, setSwiping] = useState(false);
  const dy = useRef(new Animated.Value(0)).current;
  const boxes = useRef<Record<string, Box>>({});
  const g = useRef({ id: "", from: -1, to: -1, startScroll: 0, dy: 0, moveY: 0 });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // A press that just ended a drag must not also open the place.
  const guardUntil = useRef(0);
  const { height: screenH } = useWindowDimensions();
  const live = useRef({ ids, onDrop, screenH });
  live.current = { ids, onDrop, screenH };
  useEffect(() => () => stopAuto(), []);

  function target() {
    const s = g.current,
      list = live.current.ids;
    const me = boxes.current[s.id];
    if (!me) return s.from;
    const center = me.y + me.h / 2 + s.dy + scrollY.current - s.startScroll;
    let to = 0;
    for (const id of list) {
      if (id === s.id) continue;
      const b = boxes.current[id];
      if (b && b.y + b.h / 2 < center) to++;
    }
    return to;
  }
  function track() {
    const s = g.current;
    dy.setValue(s.dy + scrollY.current - s.startScroll);
    const to = target();
    if (to !== s.to) {
      s.to = to;
      editHaptic();
      setDrag({ id: s.id, to });
    }
  }
  function stopAuto() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }
  function autoScroll() {
    const s = g.current,
      h = live.current.screenH;
    const dir = s.moveY < 150 ? -1 : s.moveY > h - 130 ? 1 : 0;
    if (!dir) return stopAuto();
    if (timer.current) return;
    timer.current = setInterval(() => {
      const next = Math.max(0, scrollY.current + dir * 10);
      if (next === scrollY.current) return;
      scrollY.current = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      track();
    }, 16);
  }
  const api = {
    start(id: string) {
      const from = live.current.ids.indexOf(id);
      if (from < 0) return;
      g.current = { id, from, to: from, startScroll: scrollY.current, dy: 0, moveY: 0 };
      dy.setValue(0);
      guardUntil.current = Date.now() + 60_000;
      editHaptic();
      setDrag({ id, to: from });
    },
    move(d: number, moveY: number) {
      if (!g.current.id) return;
      g.current.dy = d;
      g.current.moveY = moveY;
      track();
      autoScroll();
    },
    end() {
      stopAuto();
      const { id, from, to } = g.current;
      g.current.id = "";
      guardUntil.current = Date.now() + 400;
      dy.setValue(0);
      setDrag(null);
      if (id && to !== from) live.current.onDrop(id, to);
    },
  };
  const apiRef = useRef(api);
  apiRef.current = api;
  const shiftOf = (id: string) => {
    if (!drag || id === drag.id) return 0;
    const list = ids,
      from = list.indexOf(drag.id),
      i = list.indexOf(id),
      h = boxes.current[drag.id]?.h || 0;
    if (from < drag.to && i > from && i <= drag.to) return -h;
    if (from > drag.to && i >= drag.to && i < from) return h;
    return 0;
  };
  return {
    active: drag?.id || "",
    /** Turn the page's scrolling off while a row is dragged or swiped. */
    scrollLocked: !!drag || swiping,
    setSwiping,
    pressBlocked: () => Date.now() < guardUntil.current,
    rowProps: (id: string) => ({
      id,
      dragging: drag?.id === id,
      shift: shiftOf(id),
      dy,
      api: apiRef,
      boxes,
    }),
  };
}

export function LiveRow({
  id,
  dragging,
  shift,
  dy,
  api,
  boxes,
  label,
  onDelete,
  onErase,
  onSwiping,
  children,
}: {
  id: string;
  dragging: boolean;
  shift: number;
  dy: Animated.Value;
  api: React.MutableRefObject<{
    start: (id: string) => void;
    move: (dy: number, moveY: number) => void;
    end: () => void;
  }>;
  boxes: React.MutableRefObject<Record<string, Box>>;
  label: string;
  onDelete: () => void;
  /** Delete for good (duplicates): the red button next to 가고 싶은 곳으로. */
  onErase?: () => void;
  onSwiping: (active: boolean) => void;
  children: React.ReactNode;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  const holding = useRef(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touch = useRef({ x: 0, y: 0 });
  // Make room while dragging; back to 0 snaps, so rows don't slide after the list re-renders in the new order.
  useEffect(() => {
    if (shift) Animated.timing(offset, { toValue: shift, duration: 140, useNativeDriver: true }).start();
    else offset.setValue(0);
  }, [shift]);
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => cancelHold, []);
  const finish = () => {
    cancelHold();
    if (holding.current) {
      holding.current = false;
      api.current.end();
    }
  };
  const pan = useRef(
    PanResponder.create({
      // Only after the hold has started a drag: take every move, before the list or the swipe.
      onMoveShouldSetPanResponderCapture: () => holding.current,
      onStartShouldSetPanResponderCapture: () => false,
      onPanResponderMove: (_e, gs) => api.current.move(gs.dy, gs.moveY),
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;
  return (
    <Animated.View
      {...pan.panHandlers}
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        boxes.current[id] = { y, h: height };
      }}
      onTouchStart={(e) => {
        touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        cancelHold();
        hold.current = setTimeout(() => {
          hold.current = null;
          holding.current = true;
          api.current.start(id);
        }, HOLD_MS);
      }}
      onTouchMove={(e) => {
        if (
          hold.current &&
          (Math.abs(e.nativeEvent.pageX - touch.current.x) > SLOP ||
            Math.abs(e.nativeEvent.pageY - touch.current.y) > SLOP)
        )
          cancelHold();
      }}
      onTouchEnd={finish}
      onTouchCancel={() => {
        // iOS cancels the touch when our responder takes over; the drag itself goes on.
        cancelHold();
      }}
      style={{
        zIndex: dragging ? 20 : 0,
        transform: [{ translateY: dragging ? dy : offset }, { scale: dragging ? 1.02 : 1 }],
        ...(dragging
          ? {
              shadowColor: "#000",
              shadowOpacity: 0.16,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            }
          : null),
      }}
    >
      <SwipeRow onRemove={onDelete} label="가고 싶은 곳으로" color={ui.blue} extraLabel={onErase ? "삭제" : undefined} onExtra={onErase} accessibilityLabel={label} onSwiping={onSwiping}>
        <View style={{ flex: 1 }}>{children}</View>
      </SwipeRow>
    </Animated.View>
  );
}

/** A row that can't be dragged (a meal slot) but takes part in the list: it is measured and makes room. */
export function StaticRow({
  id,
  shift,
  boxes,
  children,
}: {
  id: string;
  shift: number;
  boxes: React.MutableRefObject<Record<string, Box>>;
  children: React.ReactNode;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (shift) Animated.timing(offset, { toValue: shift, duration: 140, useNativeDriver: true }).start();
    else offset.setValue(0);
  }, [shift]);
  return (
    <Animated.View
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        boxes.current[id] = { y, h: height };
      }}
      style={{ transform: [{ translateY: offset }] }}
    >
      {children}
    </Animated.View>
  );
}

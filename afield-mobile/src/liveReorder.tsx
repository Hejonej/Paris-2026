// Reorder and delete right in the itinerary list, without opening an editor:
// hold a stop (~0.4 s) and drag it up or down; swipe it left to delete.
// Rows have different heights (route legs, notes), so positions come from each row's onLayout.
// Plain PanResponder + Animated so it runs in Expo Go without extra native modules.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, AppState, PanResponder, ScrollView, View, useWindowDimensions } from "react-native";
import { SwipeRow } from "./swipeRow";
import { ui } from "./theme";
import { editHaptic } from "./haptics";

const HOLD_MS = 380;
const SLOP = 8;
const GLIDE_MS = 320;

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
  // Space kept under the list while rows are folded for a drag. Without it the page gets shorter,
  // the scroll position jumps, and that jump makes the list take the touch away from the row.
  const [reserve, setReserve] = useState(0);
  const [swiping, setSwiping] = useState(false);
  // Rows sliding to a new order on their own (가까운 순): how far each one still has to go.
  const [glide, setGlide] = useState<Record<string, number> | null>(null);
  const gliding = useRef(false);
  const dy = useRef(new Animated.Value(0)).current;
  const boxes = useRef<Record<string, Box>>({});
  const views = useRef<Record<string, View | null>>({});
  // base: extra offset so the held row stays under the finger after every row folds to one line.
  const g = useRef({
    id: "",
    from: -1,
    to: -1,
    startScroll: 0,
    dy: 0,
    raw: 0,
    grantDy: 0,
    moveY: 0,
    base: 0,
    granted: false,
    folded: false,
  });
  // After the list changes height (fold on pick-up, unfold after the drop), scroll so this row
  // sits at `top` on screen.
  const anchor = useRef<{ id: string; top: number; center: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const speed = useRef(0);
  const direction = useRef(0);
  // A press that just ended a drag must not also open the place.
  const guardUntil = useRef(0);
  const { height: screenH } = useWindowDimensions();
  const live = useRef({ ids, onDrop, screenH });
  live.current = { ids, onDrop, screenH };
  useEffect(() => () => stopAuto(), []);
  // Safety nets so a drag can never stay stuck (rows folded, page frozen) if the finger's lift is lost:
  // leaving the app, a new touch anywhere on the screen, or no movement for a while ends it.
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = () => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => apiRef.current.cancel(), 8000);
  };
  useEffect(() => {
    const sub = AppState?.addEventListener?.("change", (s) => s !== "active" && apiRef.current.cancel());
    return () => {
      sub?.remove();
      if (idle.current) clearTimeout(idle.current);
    };
  }, []);

  function target() {
    const s = g.current,
      list = live.current.ids;
    const me = boxes.current[s.id];
    if (!me) return s.from;
    const center = me.y + me.h / 2 + s.base + s.dy + scrollY.current - s.startScroll;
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
    dy.setValue(s.base + s.dy + scrollY.current - s.startScroll);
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
    const TOP = 160,
      BOTTOM = 150;
    const dir = s.moveY < TOP ? -1 : s.moveY > h - BOTTOM ? 1 : 0;
    // Faster the deeper the finger goes into the edge, so a 19-stop day is quick to cross.
    speed.current = dir < 0 ? 5 + Math.min(1, (TOP - s.moveY) / TOP) * 16 : dir > 0 ? 5 + Math.min(1, (s.moveY - (h - BOTTOM)) / BOTTOM) * 16 : 0;
    direction.current = dir;
    if (!dir) return stopAuto();
    if (timer.current) return;
    timer.current = setInterval(() => {
      const bottom = Math.max(0, ...Object.values(boxes.current).map((b) => b.y + b.h));
      const next = Math.min(
        Math.max(0, scrollY.current + direction.current * speed.current),
        Math.max(scrollY.current, bottom + 240 - live.current.screenH),
      );
      if (next === scrollY.current) return;
      scrollY.current = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      track();
    }, 16);
  }
  const api = {
    start(id: string, fingerY: number, owns: boolean) {
      const from = live.current.ids.indexOf(id);
      if (from < 0 || gliding.current) return;
      g.current = {
        id,
        from,
        to: from,
        startScroll: scrollY.current,
        dy: 0,
        raw: 0,
        grantDy: 0,
        moveY: fingerY,
        base: 0,
        granted: owns,
        folded: false,
      };
      anchor.current = { id, top: fingerY, center: true };
      setReserve(live.current.ids.reduce((sum, k) => sum + (boxes.current[k]?.h || 0), 0));
      startedAt.current = Date.now();
      poke();
      dy.setValue(0);
      guardUntil.current = Date.now() + 60_000;
      editHaptic();
      setDrag({ id, to: from });
    },
    move(d: number, moveY: number) {
      if (!g.current.id) return;
      // The first move after the fold re-anchor starts its own count.
      poke();
      g.current.raw = d;
      g.current.dy = d - g.current.grantDy;
      g.current.moveY = moveY;
      track();
      autoScroll();
    },
    /** A row was laid out again: if it is the anchored one, scroll (and offset) to keep it in place. */
    laidOut(id: string) {
      const a = anchor.current;
      if (!a || a.id !== id) return;
      // Scrolling the page before this row owns the touch hands the touch to the page
      // (the list claims it on scroll and won't give it back): wait for the first move.
      if (g.current.id === id && !g.current.granted) {
        g.current.folded = true;
        return;
      }
      if (!Number.isFinite(a.top)) return void (anchor.current = null);
      anchor.current = null;
      const view = views.current[id];
      view?.measureInWindow((_x, top, _w, h) => {
        if (!Number.isFinite(top)) return;
        const want = a.center ? a.top - h / 2 : a.top;
        const before = scrollY.current;
        const next = Math.max(0, before + (top - want));
        scroll.current?.scrollTo({ y: next, animated: false });
        scrollY.current = next;
        const s = g.current;
        if (s.id === id) {
          // Near the top of the page scrolling can't bring the row all the way under the finger;
          // then the row stays where it folded and simply follows the finger from there (moving it
          // to the finger would land it over other stops and reorder by itself).
          s.base = 0;
          s.startScroll = next;
          s.dy = 0;
          s.grantDy = s.raw;
          track();
        }
      });
    },
    /** The row took the touch (first move after the hold). */
    granted(id: string) {
      const s = g.current;
      if (s.id !== id) return;
      s.granted = true;
      if (s.folded) {
        s.folded = false;
        apiRef.current.laidOut(id);
      }
    },
    /** Stop a drag without moving anything. */
    cancel() {
      if (!g.current.id) return;
      g.current.to = g.current.from;
      apiRef.current.end();
    },
    end() {
      if (idle.current) clearTimeout(idle.current);
      stopAuto();
      const { id, from, to, moveY } = g.current;
      // Rows open up again after the drop: keep the dropped stop where the finger left it.
      if (id) anchor.current = { id, top: Math.max(120, moveY - 40), center: false };
      g.current.id = "";
      guardUntil.current = Date.now() + 400;
      dy.setValue(0);
      setDrag(null);
      setReserve(0);
      if (id && to !== from) live.current.onDrop(id, to);
    },
  };
  const apiRef = useRef(api);
  const startedAt = useRef(0);
  apiRef.current = api;
  const shiftOf = (id: string) => {
    if (!drag) return glide?.[id] || 0;
    if (id === drag.id) return 0;
    const list = ids,
      from = list.indexOf(drag.id),
      i = list.indexOf(id),
      h = boxes.current[drag.id]?.h || 0;
    if (from < drag.to && i > from && i <= drag.to) return -h;
    if (from > drag.to && i >= drag.to && i < from) return h;
    return 0;
  };
  /**
   * Slides the rows to where they will be in this order, then runs `save`, which must put them there
   * for real. Only transforms move, like the rows making room in a drag; nothing is folded or unmounted.
   */
  async function glideTo(order: string[], save: () => void) {
    const spots = order.map((id) => boxes.current[id]).filter(Boolean);
    if (gliding.current || g.current.id || !spots.length) return save();
    const shifts: Record<string, number> = {};
    let y = Math.min(...spots.map((b) => b.y));
    for (const id of order) {
      const b = boxes.current[id];
      if (!b) continue;
      if (Math.abs(y - b.y) > 1) shifts[id] = y - b.y;
      y += b.h;
    }
    gliding.current = true;
    setGlide(shifts);
    await new Promise((done) => setTimeout(done, GLIDE_MS + 20));
    gliding.current = false;
    save();
    setGlide(null);
  }
  return {
    glideTo,
    active: drag?.id || "",
    /** Turn the page's scrolling off while a row is dragged or swiped. */
    scrollLocked: !!drag || swiping,
    /** Height of a blank spacer to put under the list while dragging. */
    reserve: drag ? reserve : 0,
    setSwiping,
    pressBlocked: () => Date.now() < guardUntil.current,
    /** Put on the screen's outer view (onTouchStart): a new touch while a drag is still on means the
     * lift of the dragging finger was lost; end that drag where it started. */
    rescue: () => {
      if (g.current.id && Date.now() - startedAt.current > 150) apiRef.current.cancel();
    },
    rowProps: (id: string) => ({
      id,
      views,
      dragging: drag?.id === id,
      shift: shiftOf(id),
      slow: !!glide,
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
  slow = false,
  dy,
  api,
  boxes,
  views,
  label,
  onDelete,
  onErase,
  onSwiping,
  children,
}: {
  id: string;
  dragging: boolean;
  shift: number;
  /** Sliding to a new order by itself, not making room for a finger. */
  slow?: boolean;
  dy: Animated.Value;
  api: React.MutableRefObject<{
    start: (id: string, fingerY: number, owns: boolean) => void;
    move: (dy: number, moveY: number) => void;
    end: () => void;
    laidOut: (id: string) => void;
    granted: (id: string) => void;
  }>;
  boxes: React.MutableRefObject<Record<string, Box>>;
  views: React.MutableRefObject<Record<string, View | null>>;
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
  // Layout effect: the reset must land in the same frame as the new order, or the rows jump once.
  useLayoutEffect(() => {
    if (shift) Animated.timing(offset, { toValue: shift, duration: slow ? GLIDE_MS : 140, useNativeDriver: true }).start();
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
  // Whether this row already owns the touch (it took it on touch start because nothing inside wanted it).
  const owns = useRef(false);
  const pan = useRef(
    PanResponder.create({
      // Only after the hold has started a drag: take every move, before the list or the swipe.
      onMoveShouldSetPanResponderCapture: () => holding.current,
      onStartShouldSetPanResponderCapture: () => false,
      // Take a touch nobody inside wants (text, empty space) right away, so a hold that folds the
      // rows (and may remove the touched text) still reaches this row.
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        owns.current = true;
        api.current.granted(id);
      },
      onPanResponderMove: (_e, gs) => api.current.move(gs.dy, gs.moveY),
      onPanResponderRelease: () => {
        owns.current = false;
        finish();
      },
      onPanResponderTerminate: () => {
        owns.current = false;
        finish();
      },
      // Before the hold the list may scroll or a swipe may start; once dragging, keep the touch.
      onPanResponderTerminationRequest: () => !holding.current,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;
  return (
    <Animated.View
      {...pan.panHandlers}
      ref={(v: View | null) => {
        views.current[id] = v;
      }}
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        boxes.current[id] = { y, h: height };
        api.current.laidOut(id);
      }}
      onTouchStart={(e) => {
        const t = e.nativeEvent.touches?.[0] || e.nativeEvent;
        touch.current = { x: t.pageX, y: t.pageY };
        cancelHold();
        hold.current = setTimeout(() => {
          hold.current = null;
          holding.current = true;
          api.current.start(id, touch.current.y, owns.current);
        }, HOLD_MS);
      }}
      onTouchMove={(e) => {
        const t = e.nativeEvent.touches?.[0] || e.nativeEvent;
        if (
          hold.current &&
          (Math.abs(t.pageX - touch.current.x) > SLOP ||
            Math.abs(t.pageY - touch.current.y) > SLOP)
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
  slow = false,
  boxes,
  children,
}: {
  id: string;
  shift: number;
  slow?: boolean;
  boxes: React.MutableRefObject<Record<string, Box>>;
  children: React.ReactNode;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  // Layout effect: the reset must land in the same frame as the new order, or the rows jump once.
  useLayoutEffect(() => {
    if (shift) Animated.timing(offset, { toValue: shift, duration: slow ? GLIDE_MS : 140, useNativeDriver: true }).start();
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

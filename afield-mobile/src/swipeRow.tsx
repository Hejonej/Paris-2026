// Mail-style row: drag left to reveal "빼기"; drag far enough (or tap the revealed button) to remove.
// Plain PanResponder + Animated so it works in Expo Go and on the web without extra native modules.
import React, { useEffect, useRef } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";
import { ui } from "./theme";

const REVEAL = 88;

export function SwipeRow({
  children,
  onRemove,
  label = "빼기",
  accessibilityLabel,
  onSwiping,
  editing = false,
  color = ui.danger,
  extraLabel,
  onExtra,
  extraColor = ui.danger,
}: {
  children: React.ReactNode;
  onRemove: () => void;
  label?: string;
  accessibilityLabel: string;
  // Lets the list stop scrolling while a row is being dragged, so iOS doesn't steal the gesture.
  onSwiping?: (active: boolean) => void;
  // Edit mode (after a long press): the row wiggles and shows a "−" button instead of swiping.
  editing?: boolean;
  // Background of the revealed action (red for removing, blue for "send back").
  color?: string;
  // Optional second button left of the main one (e.g. 삭제 next to 가고 싶은 곳으로). A full swipe
  // still does the main action.
  extraLabel?: string;
  onExtra?: () => void;
  extraColor?: string;
}) {
  const reveal = extraLabel ? REVEAL * 2 : REVEAL;
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const wiggle = useRef(new Animated.Value(0)).current;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  useEffect(() => {
    if (!editing) {
      wiggle.stopAnimation();
      wiggle.setValue(0);
      return;
    }
    x.setValue(0);
    open.current = false;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(wiggle, { toValue: 1, duration: 110, useNativeDriver: true }),
        Animated.timing(wiggle, { toValue: -1, duration: 220, useNativeDriver: true }),
        Animated.timing(wiggle, { toValue: 0, duration: 110, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [editing]);
  // Latest callbacks: the pan responder is created once and must not call a stale closure.
  const latest = useRef({ onRemove, onSwiping, onExtra, reveal });
  latest.current = { onRemove, onSwiping, onExtra, reveal };
  const width = useRef(360);
  const settle = (to: number, done?: () => void) =>
    Animated.timing(x, { toValue: to, duration: 160, useNativeDriver: true }).start(() => done?.());
  const remove = () =>
    settle(-width.current, () => {
      latest.current.onRemove();
      x.setValue(0);
      open.current = false;
    });
  const extra = () =>
    settle(-width.current, () => {
      latest.current.onExtra?.();
      x.setValue(0);
      open.current = false;
    });
  const horizontal = (g: { dx: number; dy: number }) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2;
  const end = () => latest.current.onSwiping?.(false);
  const pan = useRef(
    PanResponder.create({
      // Claim clearly horizontal drags before the pressable row or the list does; vertical stays with the list.
      onMoveShouldSetPanResponderCapture: (_e, g) => !editingRef.current && horizontal(g),
      onMoveShouldSetPanResponder: (_e, g) => !editingRef.current && horizontal(g),
      // While the button is showing, a tap on the row closes it instead of opening the place.
      onStartShouldSetPanResponderCapture: () => open.current,
      onPanResponderGrant: () => latest.current.onSwiping?.(true),
      // Once a row is being swiped, keep it: don't hand the gesture to the scrolling list mid-drag.
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderMove: (_e, g) => x.setValue(Math.min(0, g.dx + (open.current ? -latest.current.reveal : 0))),
      onPanResponderRelease: (_e, g) => {
        end();
        if (open.current && Math.abs(g.dx) < 6) {
          open.current = false;
          return settle(0);
        }
        const R = latest.current.reveal;
        const at = g.dx + (open.current ? -R : 0);
        // A long drag, or a fast flick past the buttons, does the main action; a short or slow one just reveals.
        if (at < -Math.max(width.current * 0.6, R + 40) || (at < -R && g.vx < -1.2)) return remove();
        open.current = at < -R / 2 || (at < -16 && g.vx < -0.4);
        settle(open.current ? -R : 0);
      },
      onPanResponderTerminate: () => {
        end();
        settle(open.current ? -latest.current.reveal : 0);
      },
    }),
  ).current;
  return (
    <View
      onLayout={(e) => (width.current = e.nativeEvent.layout.width || width.current)}
      accessibilityActions={[{ name: "remove", label: `${accessibilityLabel} ${label}` }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === "remove" && onRemove()}
      style={{ overflow: "hidden" }}
    >
      <View style={{ position: "absolute", top: 0, bottom: 0, right: 0, left: 0, backgroundColor: color, flexDirection: "row", justifyContent: "flex-end" }}>
        {!!extraLabel && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${accessibilityLabel} ${extraLabel}`}
            onPress={extra}
            style={{ width: REVEAL, height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: extraColor }}
          >
            <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{extraLabel}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel} ${label}`}
          onPress={remove}
          style={{ width: REVEAL, height: "100%", alignItems: "center", justifyContent: "center" }}
        >
          <Text numberOfLines={2} style={{ color: "#fff", fontSize: label.length > 4 ? 13 : 15, lineHeight: label.length > 4 ? 17 : 20, fontWeight: "700", textAlign: "center", paddingHorizontal: 6 }}>{label}</Text>
        </Pressable>
      </View>
      <Animated.View
        {...pan.panHandlers}
        style={{
          transform: [
            { translateX: x },
            { rotate: wiggle.interpolate({ inputRange: [-1, 1], outputRange: ["-0.6deg", "0.6deg"] }) },
          ],
          backgroundColor: ui.bg,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {editing && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${accessibilityLabel} ${label}`}
            onPress={remove}
            hitSlop={8}
            style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: ui.danger, alignItems: "center", justifyContent: "center", marginRight: 10 }}
          >
            <Text style={{ color: "#fff", fontSize: 20, lineHeight: 22, fontWeight: "700" }}>−</Text>
          </Pressable>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      </Animated.View>
    </View>
  );
}

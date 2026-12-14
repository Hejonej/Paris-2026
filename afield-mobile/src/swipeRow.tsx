// Mail-style row: drag left to reveal "빼기"; drag far enough (or tap the revealed button) to remove.
// Plain PanResponder + Animated so it works in Expo Go and on the web without extra native modules.
import React, { useRef } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";
import { ui } from "./theme";

const REVEAL = 88;

export function SwipeRow({
  children,
  onRemove,
  label = "빼기",
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onRemove: () => void;
  label?: string;
  accessibilityLabel: string;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const width = useRef(360);
  const settle = (to: number, done?: () => void) =>
    Animated.timing(x, { toValue: to, duration: 160, useNativeDriver: true }).start(() => done?.());
  const remove = () =>
    settle(-width.current, () => {
      onRemove();
      x.setValue(0);
      open.current = false;
    });
  const pan = useRef(
    PanResponder.create({
      // Only clearly horizontal drags; vertical scrolling stays with the list.
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_e, g) => x.setValue(Math.min(0, g.dx + (open.current ? -REVEAL : 0))),
      onPanResponderRelease: (_e, g) => {
        const at = g.dx + (open.current ? -REVEAL : 0);
        if (at < -width.current * 0.55) return remove();
        open.current = at < -REVEAL / 2;
        settle(open.current ? -REVEAL : 0);
      },
      onPanResponderTerminate: () => settle(open.current ? -REVEAL : 0),
    }),
  ).current;
  return (
    <View
      onLayout={(e) => (width.current = e.nativeEvent.layout.width || width.current)}
      accessibilityActions={[{ name: "remove", label: `${accessibilityLabel} ${label}` }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === "remove" && onRemove()}
      style={{ overflow: "hidden" }}
    >
      <View style={{ position: "absolute", top: 0, bottom: 0, right: 0, left: 0, backgroundColor: ui.danger, alignItems: "flex-end", justifyContent: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel} ${label}`}
          onPress={remove}
          style={{ width: REVEAL, height: "100%", alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{label}</Text>
        </Pressable>
      </View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: ui.bg }}>
        {children}
      </Animated.View>
    </View>
  );
}

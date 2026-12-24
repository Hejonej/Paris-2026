import { imageSource } from "./images";
import React, { useEffect, useId, useRef } from "react";
import {
  ScrollView,
  InputAccessoryView,
  Keyboard,
  Platform,
  useWindowDimensions,
  Text,
  View,
  Pressable,
  StyleSheet,
  Image,
  TextInput,
  TextInputProps,
} from "react-native";
import { SearchVisibility, type SearchAnchor } from "./searchDropdown";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, ui } from "./theme";
export function Page({
  children,
  resetKey,
  stickyHeaderIndices,
  scrollEnabled = true,
  scrollRef,
  offsetRef,
  footer,
  onTitleGone,
}: {
  children: React.ReactNode;
  stickyHeaderIndices?: number[];
  resetKey?: string;
  /** Off while a row is dragged or swiped. */
  scrollEnabled?: boolean;
  /** For screens that scroll the page themselves (drag auto-scroll). */
  scrollRef?: React.MutableRefObject<ScrollView | null>;
  offsetRef?: React.MutableRefObject<number>;
  /** Stays at the bottom of the screen while the page scrolls (the screen's main button). */
  footer?: React.ReactNode;
  /** Told when the big title at the top scrolls out of (true) or back into (false) view. */
  onTitleGone?: (gone: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const ownScroll = useRef<ScrollView>(null);
  const ownOffset = useRef(0);
  const scroll = scrollRef || ownScroll;
  const offset = offsetRef || ownOffset;
  const { height: viewportHeight } = useWindowDimensions();
  const keyboardTop = useRef(viewportHeight);
  const search = useRef<{ anchor: SearchAnchor; height: number } | null>(null);
  function reveal() {
    const active = search.current;
    active?.anchor.current?.measureInWindow?.((_x, y, _w, height) => {
      const overlap = y + height + active.height + 12 - keyboardTop.current;
      if (overlap > 0 && Number.isFinite(overlap))
        scroll.current?.scrollTo({
          y: offset.current + overlap,
          animated: true,
        });
    });
  }
  useEffect(() => {
    const show = Keyboard?.addListener("keyboardDidShow", (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      reveal();
    });
    const hide = Keyboard?.addListener("keyboardDidHide", () => {
      keyboardTop.current = viewportHeight;
    });
    return () => {
      show?.remove();
      hide?.remove();
    };
  }, [viewportHeight]);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [resetKey]);
  return (
    <SearchVisibility.Provider
      value={(anchor, height) => {
        if (!height) {
          if (search.current?.anchor === anchor) search.current = null;
          return;
        }
        search.current = { anchor, height };
        reveal();
      }}
    >
      <ScrollView
        ref={scroll}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
          onTitleGone?.(offset.current > 44);
        }}
        scrollEventThrottle={16}
        scrollEnabled={scrollEnabled}
        stickyHeaderIndices={stickyHeaderIndices}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: ui.bg, flex: 1 }}
        contentContainerStyle={{ padding: 20, paddingBottom: footer ? 32 : 112 }}
      >
        {children}
      </ScrollView>
      {!!footer && (
        <View
          style={{
            backgroundColor: ui.bg,
            borderTopWidth: 1,
            borderColor: ui.line,
            paddingHorizontal: 20,
            paddingTop: 10,
            paddingBottom: Math.max(insets.bottom, 12),
          }}
        >
          {footer}
        </View>
      )}
    </SearchVisibility.Provider>
  );
}
export function H({ children }: { children: React.ReactNode }) {
  return <Text style={s.h}>{children}</Text>;
}
export function P({ children }: { children: React.ReactNode }) {
  return <Text style={s.p}>{children}</Text>;
}
export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}
export function Card({ children }: { children: React.ReactNode }) {
  return <View style={s.card}>{children}</View>;
}
export function Action({
  title,
  onPress,
  secondary = false,
  disabled = false,
  tone,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  tone?: "primary" | "secondary" | "link";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        (secondary || tone === "secondary") && {
          backgroundColor: ui.surface,
          borderWidth: 1,
          borderColor: ui.line,
        },
        tone === "primary" && { backgroundColor: ui.ink },
        tone === "link" && {
          backgroundColor: "transparent",
          alignItems: "flex-start",
          paddingHorizontal: 0,
        },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      <Text
        style={{
          color:
            tone === "link"
              ? ui.blue
              : secondary || tone === "secondary"
                ? ui.ink
                : "white",
          fontWeight: "600",
          fontSize: 17,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Photo({ uri, height = 160 }: { uri: string; height?: number }) {
  return (
    <Image
      source={imageSource(uri)}
      accessibilityLabel="여행 분위기 참고 이미지"
      style={{
        height,
        minHeight: height,
        flexShrink: 0,
        resizeMode: "cover",
        width: "100%",
        borderRadius: 8,
        backgroundColor: ui.line,
        marginBottom: 14,
      }}
    />
  );
}
/**
 * Text box. The keyboard can always be put away: one line has 완료 on the keyboard itself; a box
 * with several lines (where return makes a new line) gets a 완료 bar above the iPhone keyboard.
 */
export function Field({ doneBar, ...props }: TextInputProps & { doneBar?: boolean }) {
  const barId = `done-${useId()}`;
  const bar =
    Platform.OS === "ios" && (doneBar ?? (!!props.multiline && props.submitBehavior !== "blurAndSubmit"));
  return (
    <>
      <TextInput
        placeholderTextColor={ui.muted}
        returnKeyType={props.multiline ? undefined : "done"}
        inputAccessoryViewID={bar ? barId : undefined}
        {...props}
        style={[s.field, props.style]}
      />
      {bar && (
        <InputAccessoryView nativeID={barId} backgroundColor={ui.subtle}>
          <View style={{ alignItems: "flex-end", borderTopWidth: 1, borderColor: ui.line }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="자판 닫기"
              onPress={() => Keyboard.dismiss()}
              style={{ minHeight: 44, paddingHorizontal: 20, justifyContent: "center" }}
            >
              <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>완료</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}
    </>
  );
}
export const s = StyleSheet.create({
  h: {
    fontSize: 28,
    fontWeight: "700",
    color: ui.ink,
    letterSpacing: -0.7,
    marginBottom: 12,
  },
  p: { color: ui.muted, fontSize: 16, lineHeight: 23, marginBottom: 12 },
  label: {
    color: ui.accent,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 0,
    marginBottom: 8,
  },
  card: {
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: ui.surface,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: ui.hair,
    gap: 6,
  },
  button: {
    backgroundColor: ui.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: radius.control,
    minHeight: 48,
    marginTop: 6,
  },
  field: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: ui.line,
    borderRadius: radius.control,
    padding: 12,
    backgroundColor: ui.surface,
    fontSize: 16,
    color: ui.ink,
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: "700", color: ui.ink },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: ui.line,
    minHeight: 46,
  },
});

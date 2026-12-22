import React, { useEffect, useState } from "react";
import {
  Keyboard,
  useWindowDimensions,
  Modal,
  View,
  Text,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ui } from "./theme";
export function Sheet({
  visible,
  title,
  onClose,
  children,
  fill = false,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Chat-style sheet: fixed height above the keyboard, children manage their own scrolling. */
  fill?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight(fill && visible);
  const fillHeight = Math.min(
    windowHeight * 0.88,
    windowHeight - keyboard - insets.top - 12,
  );
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, justifyContent: "flex-end" }}
        behavior={Platform.OS === "ios" && !fill ? "padding" : undefined}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title} 닫기`}
          onPress={onClose}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "#00000055",
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            ...(fill
              ? { height: fillHeight, marginBottom: keyboard }
              : { maxHeight: "88%" as const }),
            backgroundColor: ui.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingBottom: fill && keyboard ? 8 : Math.max(insets.bottom, 16),
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 20,
              paddingTop: 12,
              paddingBottom: 8,
              borderBottomWidth: 1,
              borderColor: ui.line,
            }}
          >
            <Text
              style={{
                flex: 1,
                fontSize: 19,
                fontWeight: "700",
                color: ui.ink,
              }}
            >
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title} 닫기`}
              onPress={onClose}
              style={{
                minWidth: 44,
                minHeight: 44,
                justifyContent: "center",
                alignItems: "flex-end",
              }}
            >
              <Text style={{ fontSize: 16, color: ui.blue }}>닫기</Text>
            </Pressable>
          </View>
          {fill ? (
            <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 12 }}>
              {children}
            </View>
          ) : (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ padding: 20, paddingBottom: 32 }}
          >
            {children}
          </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
/** Keyboard height on iOS (the Android modal window resizes by itself). */
function useKeyboardHeight(active: boolean) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!active || Platform.OS !== "ios") {
      setHeight(0);
      return;
    }
    const show = Keyboard.addListener("keyboardWillShow", (e) =>
      setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener("keyboardWillHide", () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [active]);
  return height;
}
export function StatusLine({
  label,
  verified = false,
}: {
  label: string;
  verified?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 6,
      }}
    >
      <View
        style={{
          width: 4,
          height: 4,
          borderRadius: 2,
          backgroundColor: verified ? ui.blue : ui.muted,
        }}
      />
      <Text
        style={{
          fontSize: 16,
          lineHeight: 22,
          color: verified ? ui.blue : ui.muted,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

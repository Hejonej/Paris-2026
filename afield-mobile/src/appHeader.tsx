import React from "react";
import { View, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DetailBack } from "./back";
import { ui } from "./theme";
export function AppHeader({
  title,
  back = true,
  backContent,
  large = false,
}: {
  title: string;
  back?: boolean;
  backContent?: React.ReactNode;
  /** 일정 · 가고 싶은 곳 · 기록: the name is the page title, clearly bigger than the way back beside it. */
  large?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: ui.bg,
        borderBottomWidth: 1,
        borderColor: ui.line,
      }}
    >
      <View
        style={{
          minHeight: 56,
          paddingVertical: 4,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {back && (
          <View style={{ maxWidth: "44%", flexShrink: 1 }}>
            {backContent || <DetailBack />}
          </View>
        )}
        <Text
          accessibilityRole="header"
          numberOfLines={large ? 1 : 2}
          adjustsFontSizeToFit={large}
          minimumFontScale={0.7}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: large ? 24 : 17,
            letterSpacing: large ? -0.4 : 0,
            fontWeight: "700",
            color: ui.ink,
            textAlign: back ? "left" : "center",
            paddingHorizontal: 16,
            paddingVertical: 8,
          }}
        >
          {title}
        </Text>
      </View>
    </View>
  );
}

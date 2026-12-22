import React from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ui } from "./theme";

/** The one checkbox mark: an empty box, or a black box with a tick. */
export function Tick({ on, size = 26 }: { on: boolean; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        borderWidth: 2,
        borderColor: on ? ui.ink : "#8A8A8A",
        backgroundColor: on ? ui.ink : ui.surface,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {on && <Ionicons name="checkmark" size={size - 8} color={ui.lemon} />}
    </View>
  );
}

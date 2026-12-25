import React from "react";
import { Pressable, Text } from "react-native";
import { useGlobalSearchParams, useRouter } from "expo-router";
import { routeValue } from "./route";
import { Ionicons } from "@expo/vector-icons";
import { ui } from "./theme";
/** `bare`: only a thin chevron, for screens that carry their own big title. */
export function DetailBack({ bare = false }: { bare?: boolean } = {}) {
  const router = useRouter();
  const params = useGlobalSearchParams<{
    tripId?: string | string[];
    returnTo?: string | string[];
    date?: string | string[];
  }>();
  const tripId = routeValue(params.tripId);
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      accessibilityLabel="뒤로"
      onPress={() => {
        if (router.canGoBack()) router.back();
        else if (tripId && routeValue(params.returnTo) === "plan")
          router.replace({
            pathname: "/trip/[tripId]/plan",
            params: { tripId },
          });
        else if (tripId && routeValue(params.returnTo) === "itinerary")
          router.replace({
            pathname: "/trip/[tripId]/itinerary",
            params: { tripId, date: routeValue(params.date) },
          });
        else if (tripId)
          router.replace({ pathname: "/trip/[tripId]", params: { tripId } });
        else router.replace("/chapters");
      }}
      style={{
        minHeight: 48,
        minWidth: bare ? 48 : 80,
        justifyContent: "center",
        paddingHorizontal: bare ? 12 : 16,
      }}
    >
      {bare ? (
        <Ionicons name="chevron-back" size={26} color={ui.ink} />
      ) : (
        <Text style={{ fontSize: 18, fontWeight: "600", color: ui.accent }}>
          ‹ 뒤로
        </Text>
      )}
    </Pressable>
  );
}

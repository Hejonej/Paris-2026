import React from "react";
import {
  Tabs,
  useLocalSearchParams,
  useRouter,
  usePathname,
} from "expo-router";
import { AppHeader } from "../../../../appHeader";
import { Pressable, Text, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ui } from "../../../../theme";
import { useTrips } from "../../../../store";
import { Redirect } from "expo-router";
export default function TripTabs() {
  const { tripId, returnTo, date } = useLocalSearchParams<{
    tripId: string;
    returnTo?: string;
    date?: string;
  }>();
  const router = useRouter();
  const pathname = usePathname();
  const returningPlan = returnTo === "plan" && pathname.endsWith("/candidates");
  const returning =
    returnTo === "itinerary" && pathname.endsWith("/candidates");
  // Other tabs step back to the trip's home; only home leaves the trip (to 여행 목록).
  const onHome = !/\/(itinerary|candidates|journal)$/.test(pathname);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { trips } = useTrips();
  const trip = trips.find((t) => t.id === tripId);
  const icon =
    (name: React.ComponentProps<typeof Ionicons>["name"]) =>
    ({ color, size }: { color: string; size: number }) => (
      <Ionicons name={name} color={color} size={size} />
    );
  if (!trip) return <Redirect href="/chapters" />;
  return (
    <Tabs
      screenOptions={{
        freezeOnBlur: false,
        header: ({ options }) => (
          <AppHeader
            // Home shows the trip name big on its photo already.
            large={options.title !== "홈"}
            title={
              typeof options.headerTitle === "string"
                ? options.headerTitle
                : options.title || "Afield"
            }
            backContent={options.headerLeft?.({
              tintColor: ui.ink,
              canGoBack: true,
            })}
          />
        ),
        headerLeft: () => (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            accessibilityLabel={
              returningPlan
                ? "AI 계획으로 돌아가기"
                : returning
                  ? "일정으로 돌아가기"
                  : onHome
                    ? "여행 목록으로"
                    : "여행 홈으로"
            }
            onPress={() =>
              returningPlan
                ? router.dismissTo({
                    pathname: "/trip/[tripId]/plan",
                    params: { tripId },
                  })
                : returning
                  ? router.navigate({
                      pathname: "/trip/[tripId]/itinerary",
                      params: { tripId, date, returnTo: "" },
                    })
                  : onHome
                    ? router.dismissTo("/chapters")
                    : router.navigate({ pathname: "/trip/[tripId]", params: { tripId } })
            }
            style={{
              paddingHorizontal: 16,
              minHeight: 48,
              justifyContent: "center",
            }}
          >
            <Text style={{ color: ui.accent, fontSize: 18, fontWeight: "400" }}>
              {returningPlan
                ? "‹ AI 계획"
                : returning
                  ? "‹ 일정"
                  : onHome
                    ? "‹ 여행 목록"
                    : "‹ 홈"}
            </Text>
          </Pressable>
        ),
        headerStyle: { backgroundColor: ui.bg },
        headerTitleAlign: "center",
        // Tab bar keeps iOS proportions (icon first, small label); the
        // 16pt minimum is for reading text, not tab labels.
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 13,
          fontWeight: "400",
        },
        tabBarIconStyle: { width: 24, height: 24 },
        tabBarItemStyle: { minHeight: 44 },
        headerTitleStyle: { fontWeight: "700" },
        tabBarActiveTintColor: ui.ink,
        tabBarInactiveTintColor: ui.faint,
        // Quiet on purpose; 일정 has its own bar docked right above, which already draws the edge.
        tabBarStyle: {
          backgroundColor: ui.bg,
          borderTopColor: pathname.endsWith("/itinerary") ? "transparent" : ui.hair,
          elevation: 0,
          height: 60 + Math.max(0, (fontScale - 1) * 16) + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "홈",
          headerTitle: trip.name,
          tabBarIcon: icon("home-outline"),
        }}
      />
      <Tabs.Screen
        name="itinerary"
        // Draws its own header: the city in the middle, map and menu on the right.
        options={{ title: "일정", headerShown: false, tabBarIcon: icon("calendar-outline") }}
      />
      <Tabs.Screen
        name="candidates"
        options={{
          title: "가고 싶은 곳",
          tabBarIcon: icon("bookmark-outline"),
        }}
      />
      <Tabs.Screen
        name="journal"
        options={{ title: "기록", tabBarIcon: icon("book-outline") }}
      />
    </Tabs>
  );
}

import { TestGate } from "../testGate"; // Must stay first: the web build prepares the browser here.
import { AppHeader } from "../appHeader";
import React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Platform, View, Text } from "react-native";
import { ui } from "../theme";
import { TripProvider, useTrips } from "../store";
import { InboxProvider } from "../inboxStore";
import { ShareIntentBridge } from "../shareIntentBridge";
import { ClipboardPrompt } from "../clipboardPrompt";
import { TripShareSync } from "../tripShareUI";
function Shell() {
  const { ready, loadFailed, error } = useTrips();
  if (!ready)
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator accessibilityLabel="여행 불러오는 중" />
      </View>
    );
  if (loadFailed)
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Text accessibilityRole="alert">{error}</Text>
      </View>
    );
  return (
    <>
      <StatusBar style="dark" />
      <ShareIntentBridge />
      <TripShareSync />
      {!!error && (
        <Text
          accessibilityRole="alert"
          style={{ padding: 16, paddingTop: 52, backgroundColor: "#F3F3F3" }}
        >
          {error}
        </Text>
      )}
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: ui.bg },
          headerTintColor: ui.ink,
          header: ({ options, route }) => (
            <AppHeader
              title={options.title ?? "Afield"}
              sheet={Platform.OS === "ios" && options.presentation === "modal"}
              back={route.name !== "chapters"}
              backContent={options.headerLeft?.({
                tintColor: ui.ink,
                canGoBack: true,
              })}
            />
          ),
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: ui.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="chapters" options={{ headerShown: false }} />
        <Stack.Screen name="manage-trips" options={{ title: "여행 관리" }} />
        <Stack.Screen
          name="new-trip"
          options={{ headerShown: false, presentation: "modal" }}
        />
        <Stack.Screen name="inbox/index" options={{ title: "보관함" }} />
        <Stack.Screen name="inbox/[itemId]" options={{ title: "장소 확인" }} />
        <Stack.Screen name="share" options={{ title: "Afield에 저장" }} />
        <Stack.Screen name="backup" options={{ title: "백업·옮기기" }} />
        <Stack.Screen name="places" options={{ title: "" }} />
        <Stack.Screen
          name="trip/[tripId]/(tabs)"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="trip/[tripId]/plan"
          options={{ title: "" }}
        />
        <Stack.Screen
          name="trip/[tripId]/replan"
          options={{ title: "남은 일정 다시 계획" }}
        />
        <Stack.Screen
          name="trip/[tripId]/day-map"
          options={{ title: "하루 동선" }}
        />
        <Stack.Screen
          name="trip/[tripId]/footprints"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="trip/[tripId]/edit-itinerary"
          options={{ title: "일정 편집" }}
        />
        <Stack.Screen
          name="trip/[tripId]/edit"
          options={{ title: "여행 정보", presentation: "modal" }}
        />
        <Stack.Screen
          name="trip/[tripId]/entry/[entryId]"
          options={{ title: "일정 장소", presentation: "modal" }}
        />
        <Stack.Screen
          name="trip/[tripId]/instagram"
          options={{ title: "Instagram 가져오기" }}
        />
        <Stack.Screen
          name="trip/[tripId]/capture"
          options={{ title: "캡처에서 장소 찾기" }}
        />
        <Stack.Screen
          name="trip/[tripId]/inspiration/[postId]"
          options={{ title: "저장한 게시물" }}
        />
        <Stack.Screen
          name="trip/[tripId]/duplicates"
          options={{ title: "겹치는 장소 정리" }}
        />
        <Stack.Screen
          name="trip/[tripId]/recommend"
          options={{ title: "장소 발견" }}
        />
        <Stack.Screen
          name="trip/[tripId]/place/[placeId]"
          options={{ title: "장소", presentation: "modal" }}
        />
      </Stack>
      <ClipboardPrompt />
    </>
  );
}
export default function Root() {
  return (
    <TestGate>
      <TripProvider>
        <InboxProvider>
          <Shell />
        </InboxProvider>
      </TripProvider>
    </TestGate>
  );
}

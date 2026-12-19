import { ImportGuide } from "../importGuide";
import { CitySearch, TripDates } from "../tripFields";
import React, { useState } from "react";
import { useRouter } from "expo-router";
import { KeyboardAvoidingView, Platform, Text } from "react-native";
import { Page, H, P, Label, Field, Action } from "../ui";
import { validateTripDetails } from "../tripEditing";
import { useTrips } from "../store";
export default function NewTrip() {
  const router = useRouter();
  const { create } = useTrips();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function submit() {
    if (busy) return;
    const validation = validateTripDetails({ name, city, country, start, end });
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    const id = create(name.trim(), city.trim(), start, end, country);
    // With dates, go straight to flights, stays and city segments (skippable).
    if (start)
      router.replace({
        pathname: "/trip/[tripId]/plan",
        params: { tripId: id, setup: "1" },
      });
    else
      router.replace({
        pathname: "/trip/[tripId]",
        params: { tripId: id },
      });
  }
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Page>
        <Label>새 여행</Label>
        <H>언제, 어디로 떠날까요?</H>
        <P>
          여행 날짜를 먼저 고르면 다음 화면에서 항공편과 숙소를 바로 입력할 수 있어요.
          날짜가 미정이면 비워 두어도 좋아요.
        </P>
        <Label>여행 날짜</Label>
        <TripDates start={start} end={end} onStart={setStart} onEnd={setEnd} />
        <CitySearch
          value={city}
          country={country}
          onChange={(city, country) => {
            setCity(city);
            setCountry(country);
          }}
        />
        <P>여러 도시를 여행하면 첫 도시를 고르세요. 다음 화면에서 도시를 더 추가할 수 있어요.</P>
        <Field
          accessibilityLabel="여행 이름"
          placeholder="여행 이름 · 가을의 파리"
          value={name}
          onChangeText={setName}
          maxLength={60}
        />
        {!!error && (
          <Text
            accessibilityRole="alert"
            style={{ color: "#A23C2B", marginBottom: 12 }}
          >
            {error}
          </Text>
        )}
        <Action title={start ? "다음 · 항공편과 숙소" : "여행 만들기"} disabled={busy} onPress={() => submit()} />

        <ImportGuide />
      </Page>
    </KeyboardAvoidingView>
  );
}

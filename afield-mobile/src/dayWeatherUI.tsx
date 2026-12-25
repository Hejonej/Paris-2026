import React, { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { dayWeather, weatherKind, type DayWeather } from "./dayWeather";
import { Sheet } from "./sheet";
import { ui } from "./theme";

/** "☀ 26° / 16°" beside the date. Shows nothing until there is a real forecast for that day. */
export function WeatherPill({ city, country, date, name }: { city: string; country: string; date: string; name: string }) {
  const [found, setFound] = useState<{ key: string; weather?: DayWeather }>();
  const [open, setOpen] = useState(false);
  const key = `${city}|${country}|${date}`;
  useEffect(() => {
    let live = true;
    dayWeather(city, country, date)
      .then((weather) => live && setFound({ key, weather }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  const weather = found?.key === key ? found.weather : undefined;
  if (!weather) return null;
  const [icon, label] = weatherKind(weather.code);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name} 날씨 ${label}, 최고 ${weather.max}도, 최저 ${weather.min}도`}
        onPress={() => setOpen(true)}
        hitSlop={6}
        style={styles.pill}
      >
        <Ionicons name={icon} size={18} color={icon === "sunny" || icon === "partly-sunny" ? "#F5B82E" : ui.muted} />
        <Text style={styles.text}>
          {weather.max}° <Text style={{ color: ui.muted }}>/ {weather.min}°</Text>
        </Text>
      </Pressable>
      <Sheet visible={open} title={`${name} 날씨`} onClose={() => setOpen(false)}>
        <Text style={styles.line}>
          {label} · 최고 {weather.max}° · 최저 {weather.min}°
        </Text>
        {weather.rain !== undefined && <Text style={styles.line}>비 올 확률 {weather.rain}%</Text>}
        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL("https://open-meteo.com/").catch(() => undefined)}
          style={{ minHeight: 44, justifyContent: "center", marginTop: 8 }}
        >
          <Text style={styles.source}>Weather data by Open-Meteo.com ↗</Text>
        </Pressable>
      </Sheet>
    </>
  );
}
const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  text: { fontSize: 16, lineHeight: 22, color: ui.ink, fontVariant: ["tabular-nums"] },
  line: { fontSize: 17, lineHeight: 26, color: ui.ink },
  source: { fontSize: 16, color: ui.muted },
});

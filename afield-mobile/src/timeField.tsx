// Picking a time of day without typing: tap the time, then turn the phone's own wheel (the one in
// the iPhone alarm) or tap a common time. Several times side by side share one wheel underneath.
// The native picker ships with Expo Go, so this needs no separate build.
import React, { useState } from "react";
import { Keyboard, Platform, Pressable, Text, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Label } from "./ui";
import { formatMinutes } from "./duration";
import { ui } from "./theme";

const VALID = /^([01]\d|2[0-3]):[0-5]\d$/;
export const COMMON_TIMES = ["09:00", "12:00", "15:00", "18:00"];

export function timeToDate(time: string, fallback = "10:00") {
  const [h, m] = (VALID.test(time) ? time : fallback).split(":").map(Number);
  const d = new Date(2026, 0, 15);
  d.setHours(h, m, 0, 0);
  return d;
}
export function dateToTime(d: Date) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
/** 5-minute steps, unless the time already sits between them (a 21:43 train must not be rounded). */
export function wheelStep(time: string, step: 1 | 5 = 5): 1 | 5 {
  return VALID.test(time) && Number(time.slice(3)) % step ? 1 : step;
}

export type TimeItem = {
  label: string;
  value: string;
  onChange: (time: string) => void;
  /** Times offered as one-tap buttons. */
  quick?: string[];
  /** Lets the time stay empty; this is what empty is called (e.g. "빈 시간에 자동"). */
  emptyLabel?: string;
};

export function TimeFields({ items, step = 5 }: { items: TimeItem[]; step?: 1 | 5 }) {
  const [open, setOpen] = useState(-1);
  const [interval, setInterval] = useState<1 | 5>(step);
  const active = items[open];
  // A single field keeps its common times in view; side by side they appear with the wheel.
  const shown = active || (items.length === 1 ? items[0] : undefined);

  function toggle(index: number) {
    Keyboard?.dismiss();
    const item = items[index];
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        mode: "time",
        display: "spinner",
        is24Hour: true,
        value: timeToDate(item.value),
        onChange: (event, date) => {
          if (event.type === "set" && date) item.onChange(dateToTime(date));
        },
      });
      return;
    }
    if (open === index) return setOpen(-1);
    setInterval(wheelStep(item.value, step));
    // The wheel always points at some time, so an empty field takes that time when it opens.
    if (!VALID.test(item.value)) item.onChange(dateToTime(timeToDate(item.value)));
    setOpen(index);
  }

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {items.map((item, index) => (
          <View key={item.label} style={{ flex: 1, minWidth: 0 }}>
            <Label>{item.label}</Label>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.label} ${item.value || item.emptyLabel || "선택 안 함"}, 바꾸기`}
              accessibilityState={{ expanded: open === index }}
              onPress={() => toggle(index)}
              style={{
                minHeight: 52,
                justifyContent: "center",
                paddingHorizontal: 14,
                borderWidth: open === index ? 2 : 1,
                borderColor: open === index ? ui.ink : ui.line,
                borderRadius: 12,
                backgroundColor: ui.surface,
              }}
            >
              <Text style={{ fontSize: 18, fontWeight: "600", color: item.value ? ui.ink : ui.muted }}>
                {item.value || item.emptyLabel || "시각 선택"}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
      {!!(shown?.quick?.length || shown?.emptyLabel) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {[...(shown.emptyLabel ? [""] : []), ...(shown.quick || [])].map((time) => {
            return (
              <Chip
                key={time || "empty"}
                label={`${shown.label} ${time || shown.emptyLabel}`}
                text={time || shown.emptyLabel || ""}
                selected={shown.value === time}
                onPress={() => {
                  shown.onChange(time);
                  if (!time) setOpen(-1);
                }}
              />
            );
          })}
        </View>
      )}
      {!!active && (
        <View style={{ marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }}>
          <DateTimePicker
            key={open}
            accessibilityLabel={`${active.label} 휠`}
            mode="time"
            display="spinner"
            // 24-hour wheel, same as every time shown in the app.
            locale="en_GB"
            themeVariant="light"
            minuteInterval={interval}
            value={timeToDate(active.value)}
            onChange={(_event, date) => {
              if (date) active.onChange(dateToTime(date));
            }}
            style={{ height: 180, alignSelf: "stretch" }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${active.label} 고르기 끝`}
            onPress={() => setOpen(-1)}
            style={{ minHeight: 48, alignItems: "center", justifyContent: "center", borderTopWidth: 1, borderColor: ui.line }}
          >
            <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>완료</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** A length of time without a keyboard: tap a common one, or step by 15 minutes. */
export function MinutesField({
  label,
  value,
  onChange,
  quick,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (minutes: number) => void;
  quick: number[];
  min: number;
  max: number;
}) {
  const now = Number.isFinite(value) ? value : min;
  const less = Math.max(min, Math.ceil(now / 15) * 15 - 15);
  const more = Math.min(max, Math.floor(now / 15) * 15 + 15);
  const step = (sign: string, to: number, spoken: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${spoken}`}
      accessibilityState={{ disabled: to === now }}
      disabled={to === now}
      onPress={() => onChange(to)}
      style={{ width: 56, minHeight: 52, alignItems: "center", justifyContent: "center", opacity: to === now ? 0.3 : 1 }}
    >
      <Text style={{ fontSize: 24, fontWeight: "600", color: ui.ink }}>{sign}</Text>
    </Pressable>
  );
  return (
    <View style={{ marginBottom: 16 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: ui.line, borderRadius: 12, backgroundColor: ui.surface }}>
        {step("−", less, "줄이기")}
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: "center", fontSize: 18, fontWeight: "600", color: ui.ink }}>
          {formatMinutes(now)}
        </Text>
        {step("+", more, "늘리기")}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        {quick.map((m) => (
          <Chip key={m} label={`${label} ${formatMinutes(m)}`} text={formatMinutes(m)} selected={m === value} onPress={() => onChange(m)} />
        ))}
      </View>
    </View>
  );
}

function Chip({ label, text, selected, onPress }: { label: string; text: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 11,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? ui.ink : ui.line,
        backgroundColor: selected ? ui.lemon : ui.surface,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: selected ? "700" : "500", color: ui.ink }}>{text}</Text>
    </Pressable>
  );
}

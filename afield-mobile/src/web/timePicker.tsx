// 웹 테스트 버전의 시각 고르기: 브라우저(아이폰은 휠)의 시각 칸.
import React from "react";
export const DateTimePickerAndroid = { open() {} };
export default function DateTimePicker({ value, onChange, accessibilityLabel }: { value: Date; onChange: (e: object, d?: Date) => void; accessibilityLabel?: string }) {
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <input
      type="time"
      aria-label={accessibilityLabel}
      value={`${two(value.getHours())}:${two(value.getMinutes())}`}
      onChange={(e) => {
        const [h, m] = e.target.value.split(":").map(Number);
        if (!Number.isFinite(h) || !Number.isFinite(m)) return;
        const d = new Date(value);
        d.setHours(h, m, 0, 0);
        onChange({ type: "set" }, d);
      }}
      style={{ display: "block", margin: "16px auto", padding: 12, fontSize: 22, border: "none", background: "transparent" }}
    />
  );
}

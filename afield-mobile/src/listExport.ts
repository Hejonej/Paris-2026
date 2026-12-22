// 가고 싶은 곳 list as plain text: one line per place, grouped by kind, for pasting into a chat.
export type ListRow = {
  name: string;
  kind: string;
  city?: string;
  address?: string;
  unconfirmed?: boolean;
  must?: boolean;
  times?: number; // posts recommending it, 2 or more
  dates?: string[]; // days it is already scheduled
  note?: string;
};

const MAX_NOTE = 150;
const oneLine = (v = "") => v.replace(/\s+/g, " ").trim();

export function listText(title: string, rows: ListRow[]) {
  const groups = new Map<string, ListRow[]>();
  for (const r of rows) groups.set(r.kind, [...(groups.get(r.kind) || []), r]);
  let n = 0;
  const sections = [...groups].map(([kind, list]) =>
    [
      `[${kind} ${list.length}]`,
      ...list.map((r) => {
        const chars = [...oneLine(r.note)];
        const note = chars.length > MAX_NOTE ? chars.slice(0, MAX_NOTE).join("") + "…" : chars.join("");
        return (
          `${++n}. ` +
          [
            oneLine(r.name),
            r.must && "꼭 가기",
            r.times && `추천 ${r.times}번`,
            r.city,
            oneLine(r.address),
            r.unconfirmed && "주소 미확인",
            r.dates?.length && `일정 ${r.dates.join(", ")}`,
            note && `메모: ${note}`,
          ]
            .filter(Boolean)
            .join(" | ")
        );
      }),
    ].join("\n"),
  );
  return [title, ...sections].join("\n\n");
}

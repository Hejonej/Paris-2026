// End-to-end check of the deployed link Worker with a made-up trip, removed again at the end.
const base = process.argv[2];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const trip = (name) => JSON.stringify({ v: 1, name, start: "2030-01-01", end: "2030-01-02", cities: [], days: [{ date: "2030-01-01", items: [{ when: "아침", name: "점검용 <b>장소</b>", map: "Test Place" }] }] });
const must = (ok, what) => {
  console.log(ok ? "ok" : "FAILED", what);
  if (!ok) throw Error(what);
};
let health;
// A new workers.dev address can take a moment to answer.
for (let i = 0; i < 12; i++) {
  health = await fetch(base + "/health").then((r) => r.json()).catch(() => undefined);
  if (health?.storage) break;
  await wait(5000);
}
must(health?.storage, "health and storage");
const made = await fetch(base + "/trips", { method: "POST", body: trip("점검 여행") });
must(made.status === 201, "create");
const { id, editKey } = await made.json();
const one = `${base}/trips/${id}`;
try {
  const page = await fetch(`${base}/t/${id}`);
  const body = await page.text();
  must(page.status === 200 && body.includes("점검 여행") && !body.includes("<b>장소"), "open, text escaped");
  must((await fetch(one, { method: "PUT", headers: { "X-Edit-Key": "wrong" }, body: trip("x") })).status === 403, "wrong key refused");
  must((await fetch(one, { method: "PUT", headers: { "X-Edit-Key": editKey }, body: trip("바뀐 여행") })).status === 200, "change");
} finally {
  must((await fetch(one, { method: "DELETE", headers: { "X-Edit-Key": editKey } })).status === 200, "remove");
}

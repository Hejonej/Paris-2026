// Publishes the current app as a free EAS Update that Expo Go opens without this Mac.
//   npm run publish:go            (first time: asks you to log in / create the Expo project)
// Nothing here touches data on the phone. Data saved in Expo Go while running from this Mac
// lives in a separate space, so export a backup in the app BEFORE the first publish.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const eas = (args, opts = {}) =>
  spawnSync("npx", ["--yes", "eas-cli@latest", ...args], {
    cwd: root,
    stdio: opts.capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    env: { ...process.env, AFIELD_ENABLE_DEV_ROUTES: "" },
  });
const appJson = () => JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8")).expo;

const who = eas(["whoami"], { capture: true });
if (who.status !== 0) {
  console.log("\nExpo 계정 로그인이 필요해요. 아래 명령을 실행해 로그인한 뒤 다시 npm run publish:go 해 주세요.");
  console.log("  npx eas-cli@latest login   (계정이 없으면 https://expo.dev/signup 에서 무료로 만들기)\n");
  process.exit(1);
}
const owner = who.stdout.trim().split("\n")[0].trim();
console.log(`Expo 계정: ${owner}`);

if (!appJson().extra?.eas?.projectId) {
  console.log("\n처음 한 번: Expo 프로젝트를 만들고 app.json에 프로젝트 ID를 적어요.");
  const init = eas(["update:configure", "--platform", "all"]);
  if (init.status !== 0 || !appJson().extra?.eas?.projectId) {
    console.log("\n프로젝트 설정에 실패했어요. 위 메시지를 Claude에게 보여 주세요.");
    process.exit(1);
  }
}
const exp = appJson();
// Expo Go only loads updates whose runtime version names its SDK.
if (exp.runtimeVersion !== "exposdk:54.0.0") {
  const raw = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
  raw.expo.runtimeVersion = "exposdk:54.0.0";
  fs.writeFileSync(path.join(root, "app.json"), JSON.stringify(raw, null, 2) + "\n");
}
const message = process.argv.slice(2).join(" ") || `Afield ${new Date().toISOString().slice(0, 16)}`;
const pub = eas(["update", "--channel", "go", "--message", message, "--non-interactive"]);
if (pub.status !== 0) {
  console.log("\n게시에 실패했어요. 위 메시지를 Claude에게 보여 주세요.");
  process.exit(1);
}
const id = appJson().extra.eas.projectId;
const link = `exp://u.expo.dev/${id}?runtime-version=exposdk%3A54.0.0&channel-name=go`;
console.log("\n게시 완료. 아이폰 Expo Go에서 같은 Expo 계정으로 로그인한 뒤 이 링크를 여세요:");
console.log("  " + link);
console.log("또는 https://expo.dev 의 이 프로젝트 → Updates → 최신 항목의 QR을 카메라로 찍으세요.\n");

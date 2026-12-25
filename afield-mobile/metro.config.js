const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const { middleware } = require("./scripts/maps-bridge.cjs");
const previous = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (metro, server) => {
  const inner = previous ? previous(metro, server) : metro;
  const bridge = middleware(
    process.env.AFIELD_ENABLE_DEV_ROUTES === "1" ? undefined : "",
  );
  return (req, res, next) => bridge(req, res, () => inner(req, res, next));
};
// Private development credentials must never be served or watched by Metro.
config.resolver.blockList = [
  ...(Array.isArray(config.resolver.blockList)
    ? config.resolver.blockList
    : config.resolver.blockList
      ? [config.resolver.blockList]
      : []),
  /\.afield-.*\.local\.json$/,
];
// 지인 테스트용 웹 버전(TEST_WEB.md): 웹에 없는 기기 기능만 src/web의 대체 파일로 바꿈. 아이폰·안드로이드는 그대로.
const path = require("node:path");
const webOnly = {
  "react-native-maps": "maps.tsx",
  "expo-file-system": "files.ts",
  "expo-file-system/legacy": "files.ts",
  "expo-video-thumbnails": "videoFrames.ts",
  "@react-native-async-storage/async-storage": "storage.ts",
  "@react-native-community/datetimepicker": "timePicker.tsx",
};
// 앱 코드(src)에서 부를 때만. 대체 파일이 원래 꾸러미를 다시 부르기 때문.
const srcOnly = { "react-native-web/dist/exports/Image": "image.js", "expo-image-manipulator": "imageManipulator.ts" };
const src = path.join(__dirname, "src") + path.sep;
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const file =
    platform === "web" &&
    ((Object.hasOwn(webOnly, name) && webOnly[name]) ||
      (Object.hasOwn(srcOnly, name) && context.originModulePath.startsWith(src) && !context.originModulePath.startsWith(path.join(src, "web") + path.sep) && srcOnly[name]));
  return file
    ? { type: "sourceFile", filePath: path.join(__dirname, "src/web", file) }
    : (resolve || context.resolveRequest)(context, name, platform);
};
module.exports = config;

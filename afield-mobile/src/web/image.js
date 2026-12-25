// 웹 테스트 버전: 사진(Image)이 이 브라우저에 저장한 파일도 열 수 있게 함.
import React from "react";
import Original from "react-native-web/dist/exports/Image";
import { webUri } from "./files";
export default Object.assign(
  React.forwardRef(function Image({ source, ...props }, ref) {
    const open = source && typeof source === "object" && typeof source.uri === "string" ? { ...source, uri: webUri(source.uri) } : source;
    return React.createElement(Original, { ...props, source: open, ref });
  }),
  { getSize: Original.getSize, prefetch: Original.prefetch },
);

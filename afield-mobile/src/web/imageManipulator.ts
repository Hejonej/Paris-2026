// 웹 테스트 버전: 이 브라우저에 저장한 사진도 줄일 수 있게 주소만 바꿔 넘김.
import { ImageManipulator as original } from "expo-image-manipulator";
import { webUri } from "./files";
export { SaveFormat } from "expo-image-manipulator";
export const ImageManipulator = { manipulate: (uri: string) => original.manipulate(webUri(uri)) };

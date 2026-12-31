import { Linking, Platform } from "react-native";
import { amapAppUrl } from "./chinaMaps";

/** Opens a map link. For a place in China that is the 고덕지도 app, or its web page when the app is not installed. */
export function openMap(url: string): Promise<unknown> {
  const app = Platform.OS === "ios" ? amapAppUrl(url) : undefined;
  return app ? Linking.openURL(app).catch(() => Linking.openURL(url)) : Linking.openURL(url);
}

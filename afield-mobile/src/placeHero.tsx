import React, { useEffect, useState } from "react";
import { Image, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { imageSource } from "./images";
import type { ChapterId } from "./placeBook";
import { KIND_ICON } from "./placeRow";
import { ui } from "./theme";

/**
 * Top of the place screen, edge to edge: the photo, or a low band with the 종류 icon when there is
 * no photo or it does not load. Goes first inside Page (it cancels the page's own padding).
 */
export function PlaceHero({ name, image, kind = "etc" }: { name: string; image?: string; kind?: ChapterId }) {
  const { width } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  const bleed = { marginHorizontal: -20, marginTop: -20, marginBottom: 18, backgroundColor: ui.subtle };
  if (image && !failed)
    return (
      <View style={bleed}>
        <Image
          source={imageSource(image)}
          accessibilityLabel={`${name} 사진`}
          onError={() => setFailed(true)}
          style={{ width: "100%", height: Math.round(Math.min(320, width * 0.7)), resizeMode: "cover" }}
        />
      </View>
    );
  return (
    <View style={[bleed, { height: 112, alignItems: "center", justifyContent: "center" }]}>
      <Ionicons name={KIND_ICON[kind]} size={40} color={ui.muted} />
    </View>
  );
}

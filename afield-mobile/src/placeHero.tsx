import React, { useEffect, useState } from "react";
import { Image, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { imageSource } from "./images";
import type { ChapterId } from "./placeBook";
import { PhotoCredit, useLargePhoto, usePlacePhoto } from "./placePhotoUI";
import type { PhotoTarget } from "./placePhotos";
import { KIND_ICON } from "./placeRow";
import { ui } from "./theme";

/**
 * Top of the place screen, edge to edge: the place's own picture, else its Google photo, else a low
 * band with the 종류 icon. The page never waits for a photo: the small one from the list stands in
 * until the big one is here. Goes first inside Page (it cancels the page's own padding).
 */
export function PlaceHero({
  name,
  image,
  photo,
  kind = "etc",
}: {
  name: string;
  image?: string;
  photo?: PhotoTarget;
  kind?: ChapterId;
}) {
  const { width } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  const own = image && !failed ? image : "";
  const target = own ? undefined : photo;
  const small = usePlacePhoto(target);
  const large = useLargePhoto(target);
  const google = large || small;
  const bleed = { marginHorizontal: -20, marginTop: -20, backgroundColor: ui.subtle };
  if (!own && !google)
    return (
      <View style={[bleed, { marginBottom: 18, height: 112, alignItems: "center", justifyContent: "center" }]}>
        <Ionicons name={KIND_ICON[kind]} size={40} color={ui.muted} />
      </View>
    );
  return (
    <View style={{ marginBottom: google ? 12 : 18 }}>
      <View style={bleed}>
        <Image
          key={own || google!.uri}
          source={own ? imageSource(own) : { uri: google!.uri }}
          accessibilityLabel={`${name} 사진`}
          onError={own ? () => setFailed(true) : google!.failed}
          style={{ width: "100%", height: Math.round(Math.min(320, width * 0.7)), resizeMode: "cover" }}
        />
      </View>
      {!!google && <PhotoCredit credits={google.credits} />}
    </View>
  );
}

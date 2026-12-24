import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image, Linking, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PLACE_PHOTOS_KEY, createPlacePhotos } from "./placePhotos";
import type { PhotoSize, PhotoTarget, PlacePhoto } from "./placePhotos";
import { radius, ui } from "./theme";

const PHOTOS_URL = "https://afield-claude-ai.luckyjungheywon.workers.dev/photos";
const photos = createPlacePhotos({
  ask: async (body, signal) => {
    const r = await fetch(PHOTOS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!r.ok) throw Error("photos " + r.status);
    return r.json();
  },
  read: () => AsyncStorage.getItem(PLACE_PHOTOS_KEY),
  write: (raw) => AsyncStorage.setItem(PLACE_PHOTOS_KEY, raw),
});

/** The photo if it has arrived. This never asks for one: lists use usePhotoList, a page PlacePhotoLarge. */
export function usePlacePhoto(target?: PhotoTarget, size: PhotoSize = "thumb") {
  const photo = useSyncExternalStore(photos.subscribe, () => (target ? photos.get(target, size) : undefined));
  return target && photo ? { ...photo, failed: () => photos.failed(target, size) } : undefined;
}

/** Spread on a FlatList: asks for photos of rows that stay on screen, not of rows flicked past. */
export function usePhotoList<T>(targetOf: (item: T) => PhotoTarget | undefined) {
  const latest = useRef(targetOf);
  latest.current = targetOf;
  // FlatList does not allow these two to change between renders.
  return useRef({
    viewabilityConfig: { itemVisiblePercentThreshold: 50, minimumViewTime: 350 },
    onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: T }[] }) =>
      void photos.show(viewableItems.map((v) => latest.current(v.item)).filter((t): t is PhotoTarget => !!t)),
  }).current;
}

/** Google asks for its name near its photos. Shown only once there are some. */
export function PhotoSource() {
  const any = useSyncExternalStore(photos.subscribe, photos.any);
  return any ? <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginVertical: 4 }}>사진 Google Maps</Text> : null;
}

/** Asks for the big photo of a place page and gives it once it is here. */
export function useLargePhoto(target?: PhotoTarget) {
  const query = target?.query;
  useEffect(() => {
    if (target) void photos.open(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  return usePlacePhoto(target, "large");
}

/** "사진 · author · Google Maps": Google requires it with a big photo; an author's name opens their page. */
export function PhotoCredit({ credits }: { credits: PlacePhoto["credits"] }) {
  return (
    <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 6 }}>
      {"사진 "}
      {credits.map((c, i) => (
        <Text key={i} onPress={c.uri ? () => void Linking.openURL(c.uri).catch(() => undefined) : undefined}>
          {c.name + " · "}
        </Text>
      ))}
      Google Maps
    </Text>
  );
}

/**
 * One big photo with the credit Google requires, for a place page. Renders nothing until the photo
 * is here (and nothing at all without one), so the page never waits for it.
 */
export function PlacePhotoLarge({ target, height = 240 }: { target?: PhotoTarget; height?: number }) {
  const photo = useLargePhoto(target);
  if (!photo) return null;
  return (
    <View>
      <Image
        source={{ uri: photo.uri }}
        onError={photo.failed}
        accessibilityLabel="장소 사진"
        style={{ width: "100%", height, borderRadius: 12, backgroundColor: ui.subtle }}
      />
      <PhotoCredit credits={photo.credits} />
    </View>
  );
}

/**
 * The photo on the 다음 card. Its space is held while the photo is on the way, so 완료 does not move
 * under the finger when it arrives; with no photo (or none left this month) the space goes away.
 */
export function NextPhoto({ target, label }: { target?: PhotoTarget; label: string }) {
  const photo = usePlacePhoto(target, "large");
  const [asking, setAsking] = useState(!!target);
  const query = target?.query;
  useEffect(() => {
    if (!target) return setAsking(false);
    let here = true;
    setAsking(true);
    void photos.open(target).finally(() => here && setAsking(false));
    return () => {
      here = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  if (!photo && !asking) return null;
  return (
    <View style={{ height: 156, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, backgroundColor: ui.subtle, overflow: "hidden" }}>
      {!!photo && (
        <Image source={{ uri: photo.uri }} onError={photo.failed} accessibilityLabel={label} style={{ width: "100%", height: 156 }} />
      )}
    </View>
  );
}

/** The credit for NextPhoto, at the foot of the same card so the buttons stay close to the name. */
export function NextPhotoCredit({ target }: { target?: PhotoTarget }) {
  const photo = usePlacePhoto(target, "large");
  return photo ? <PhotoCredit credits={photo.credits} /> : null;
}

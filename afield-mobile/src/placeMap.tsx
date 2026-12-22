import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { loadMemory, regionFor, rememberGeo } from "./footprints";
import { locatePlaces } from "./liveRoutes";
import type { LatLng } from "./dayGroups";
import { ui } from "./theme";

/**
 * A small still map of one address; a tap opens it in Google Maps. The phone's own map draws it.
 * Coordinates are looked up once per address and kept on the phone (shared with 발자취).
 * Nothing is shown while the position is unknown.
 */
export function PlaceMap({ name, query, onPress }: { name: string; query: string; onPress: () => void }) {
  const [found, setFound] = useState<{ query: string; point: LatLng }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    (async () => {
      let point = (await loadMemory()).geo[query];
      if (!point && !controller.signal.aborted) {
        const located = await locatePlaces([query], controller.signal);
        await rememberGeo(located);
        point = located.get(query)!;
      }
      if (point && !controller.signal.aborted) setFound({ query, point });
    })().catch(() => {}); // No connection: the address and the Google Maps link are still there.
    return () => controller.abort();
  }, [query]);
  const point = found?.query === query ? found.point : undefined;
  const region = point && regionFor([point]);
  if (!point || !region) return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${name} 위치 지도. 누르면 구글 지도에서 열려요`}
      onPress={onPress}
      style={{ marginTop: 14, height: 160, borderRadius: 14, overflow: "hidden", backgroundColor: ui.subtle }}
    >
      <View pointerEvents="none" style={{ flex: 1 }}>
        <MapView
          key={`${point.lat},${point.lng}`}
          style={{ flex: 1 }}
          initialRegion={region}
          liteMode
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
        >
          <Marker coordinate={{ latitude: point.lat, longitude: point.lng }} />
        </MapView>
      </View>
    </Pressable>
  );
}

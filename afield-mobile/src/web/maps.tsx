// 웹 테스트 버전의 지도 (metro.config.js가 웹에서만 react-native-maps 대신 이 파일을 씀).
// 앱이 실제로 쓰는 부분만 같은 이름으로 흉내 냄. 지도 그림은 OpenStreetMap.
import React, { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { View } from "react-native";
import L from "leaflet";

type Point = { latitude: number; longitude: number };
type Region = Point & { latitudeDelta: number; longitudeDelta: number };
const MapContext = createContext<L.Map | null>(null);
const bounds = (r: Region) =>
  L.latLngBounds(
    [r.latitude - r.latitudeDelta / 2, r.longitude - r.longitudeDelta / 2],
    [r.latitude + r.latitudeDelta / 2, r.longitude + r.longitudeDelta / 2],
  );

const MapView = forwardRef(function MapView(props: any, ref) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const still = props.scrollEnabled === false;
    const m = L.map(box.current!, {
      zoomControl: false, zoomSnap: 0, dragging: !still, touchZoom: props.zoomEnabled !== false,
      scrollWheelZoom: !still, doubleClickZoom: !still, keyboard: !still, boxZoom: !still,
    });
    m.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
    m.fitBounds(bounds(props.initialRegion), { animate: false });
    m.on("moveend", () => {
      const c = m.getCenter(), b = m.getBounds();
      latest.current.onRegionChangeComplete?.({
        latitude: c.lat, longitude: c.lng,
        latitudeDelta: b.getNorth() - b.getSouth(), longitudeDelta: b.getEast() - b.getWest(),
      });
    });
    m.on("click", () => latest.current.onPress?.());
    const resized = new ResizeObserver(() => m.invalidateSize({ animate: false }));
    resized.observe(box.current!);
    setMap(m);
    latest.current.onMapReady?.();
    return () => { resized.disconnect(); m.remove(); };
  }, []);
  useImperativeHandle(ref, () => ({
    animateToRegion: (r: Region, ms = 350) => map?.fitBounds(bounds(r), { animate: true, duration: ms / 1000 }),
    pointForCoordinate: async (c: Point) => {
      const p = map!.latLngToContainerPoint([c.latitude, c.longitude]);
      return { x: p.x, y: p.y };
    },
  }), [map]);
  return (
    <View style={props.style}>
      <div ref={box} style={{ position: "absolute", inset: 0, zIndex: 0, background: "#F2F2F0" }} />
      <MapContext.Provider value={map}>{map && props.children}</MapContext.Provider>
    </View>
  );
});
export default MapView;

export function Marker({ coordinate, children, onPress, zIndex = 0, accessibilityLabel, anchor }: any) {
  const map = useContext(MapContext);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const press = useRef(onPress);
  press.current = onPress;
  const custom = !!children;
  const marker = useRef<L.Marker | null>(null);
  useEffect(() => {
    if (!map) return;
    const at = custom ? `translate(-${(anchor?.x ?? 0.5) * 100}%, -${(anchor?.y ?? 1) * 100}%)` : "translate(-50%, -100%)";
    const icon = L.divIcon({
      className: "afield-pin", iconSize: [0, 0],
      html: `<div style="position:absolute;width:max-content;transform:${at}">${custom ? "" : '<svg width="28" height="36" viewBox="0 0 28 36"><path d="M14 35C14 35 26 22 26 13A12 12 0 0 0 2 13C2 22 14 35 14 35Z" fill="#E5484D" stroke="#fff" stroke-width="2"/><circle cx="14" cy="13" r="4.5" fill="#fff"/></svg>'}</div>`,
    });
    const m = L.marker([coordinate.latitude, coordinate.longitude], { icon, title: accessibilityLabel }).addTo(map);
    m.on("click", () => press.current?.());
    marker.current = m;
    if (custom) setHost(m.getElement()!.firstElementChild as HTMLElement);
    return () => { marker.current = null; m.remove(); };
  }, [map]);
  useEffect(() => { marker.current?.setLatLng([coordinate.latitude, coordinate.longitude]); }, [coordinate.latitude, coordinate.longitude, map]);
  useEffect(() => { marker.current?.setZIndexOffset(zIndex * 1000); }, [zIndex, map]);
  return host ? createPortal(children, host) : null;
}

export function Polyline({ coordinates, strokeColor, strokeWidth }: any) {
  const map = useContext(MapContext);
  const key = JSON.stringify(coordinates);
  useEffect(() => {
    if (!map) return;
    const line = L.polyline(coordinates.map((c: Point) => [c.latitude, c.longitude]), { color: strokeColor, weight: strokeWidth, interactive: false }).addTo(map);
    return () => void line.remove();
  }, [map, key, strokeColor, strokeWidth]);
  return null;
}

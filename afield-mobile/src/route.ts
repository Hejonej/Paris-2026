import { useGlobalSearchParams, useLocalSearchParams } from "expo-router";
export function routeValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) || "";
}
export function useTripParams() {
  const params = useLocalSearchParams<{
    writeRecord?: string | string[];
    tab?: string | string[];
    manualEdited?: string | string[];
    addToDay?: string | string[];
    returnTo?: string | string[];
    tripId?: string | string[];
    placeId?: string | string[];
    entryId?: string | string[];
    postId?: string | string[];
    planApplied?: string | string[];
    postFilter?: string | string[];
    startPost?: string | string[];
    section?: string | string[];
    addedPlace?: string | string[];
    updatedEntry?: string | string[];
    date?: string | string[];
    setup?: string | string[];
    focus?: string | string[];
    review?: string | string[];
    notice?: string | string[];
    tighter?: string | string[];
    cantGo?: string | string[];
    movedNote?: string | string[];
  }>();
  // A tab opened from the tab bar does not receive the parent [tripId] segment as a local param,
  // so screens inside (tabs) would see an empty tripId ("여행을 찾을 수 없어요"). Fall back to the
  // URL's tripId, which is always present under /trip/[tripId].
  const global = useGlobalSearchParams<{ tripId?: string | string[] }>();
  return {
    writeRecord: routeValue(params.writeRecord),
    tab: routeValue(params.tab),
    manualEdited: routeValue(params.manualEdited),
    addToDay: routeValue(params.addToDay),
    returnTo: routeValue(params.returnTo),
    addedPlace: routeValue(params.addedPlace),
    updatedEntry: routeValue(params.updatedEntry),
    tripId: routeValue(params.tripId) || routeValue(global.tripId),
    entryId: routeValue(params.entryId),
    postId: routeValue(params.postId),
    planApplied: routeValue(params.planApplied),
    postFilter: routeValue(params.postFilter),
    startPost: routeValue(params.startPost),
    section: routeValue(params.section),
    placeId: routeValue(params.placeId),
    date: routeValue(params.date),
    setup: routeValue(params.setup),
    focus: routeValue(params.focus),
    review: routeValue(params.review),
    notice: routeValue(params.notice),
    tighter: routeValue(params.tighter),
    cantGo: routeValue(params.cantGo),
    movedNote: routeValue(params.movedNote),
  };
}

import React from "react";
import { Redirect } from "expo-router";
import { useTrips } from "../store";
import { localToday } from "../planner";
// Opening the app during a trip goes straight to that trip's day; otherwise the trip list.
export default function Index() {
  const { trips, ready } = useTrips();
  if (!ready) return null;
  const today = localToday();
  const now = trips.find((t) => t.start && t.end && t.start <= today && today <= t.end && t.days.some((d) => d.date === today));
  if (now)
    return (
      <Redirect
        href={{ pathname: "/trip/[tripId]/itinerary", params: { tripId: now.id, date: today } }}
      />
    );
  return <Redirect href="/chapters" />;
}

import { Redirect, useLocalSearchParams } from "expo-router";
import React from "react";
import { cleanSearchParams } from "@/src/lib/params";

/**
 * Comparing watchlists grew into Watch together. Old links (/compare and
 * /compare?with=…) open it with the same people.
 */
export default function CompareRedirect() {
  const params = cleanSearchParams(useLocalSearchParams<{ with?: string }>());
  return <Redirect href={params.with ? { pathname: "/together", params: { with: params.with } } : "/together"} />;
}

/**
 * The credit TMDB's API terms ask of apps that use it: TMDB's logo, less
 * prominent than eyelevel's own, and its notice. The logo is TMDB's own file
 * ("alt short", https://www.themoviedb.org/about/logos-attribution), unchanged,
 * rendered to a PNG three times the height it's shown at. Profile's Credits
 * card shows both; each film page repeats the notice.
 */
import React from "react";
import { Image, Linking, Platform, Pressable } from "react-native";

const TMDB_URL = "https://www.themoviedb.org";
/** The logo's own proportions (its SVG's viewBox), so it's never stretched. */
const LOGO_RATIO = 273.42 / 35.52;

/** TMDB's required notice, in the words of its API terms. */
export const TMDB_NOTICE = `This ${Platform.OS === "web" ? "website" : "app"} uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.`;

/** TMDB's logo, linking to TMDB (a new tab on the web): a 44 px target round the logo, which keeps its size. */
export function TmdbLogoLink({ height = 14 }: { height?: number }) {
  const web = Platform.OS === "web";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="TMDB"
      testID="tmdb-logo"
      {...(web ? ({ href: TMDB_URL, hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } } as object) : null)}
      onPress={web ? undefined : () => void Linking.openURL(TMDB_URL)}
      // The box is the touch target (the web ignores hitSlop).
      style={{ alignSelf: "flex-start", minWidth: 44, minHeight: 44, justifyContent: "center" }}
    >
      <Image source={require("@/assets/images/tmdb.png")} style={{ height, width: height * LOGO_RATIO }} resizeMode="contain" />
    </Pressable>
  );
}

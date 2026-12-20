/**
 * The app's icons: Material Icons, cut down to the ones the code uses (about
 * 140 of 2,234; scripts/build-fonts.js). Import this, not
 * @expo/vector-icons/MaterialIcons, which brings the whole 357 KB font.
 *
 * A new icon name is a type error until `npm run fonts` adds it to the font.
 */
import createIconSet from "@expo/vector-icons/createIconSet";
import iconFont, { ICON_FONT_FAMILY } from "./iconFont";
import glyphMap from "./iconGlyphs.json";

const MaterialIcons = createIconSet(glyphMap, ICON_FONT_FAMILY, iconFont);

export default MaterialIcons;

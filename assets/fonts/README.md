# Fonts

Made by `npm run fonts` (scripts/build-fonts.js). Don't edit by hand.

| File | What it is | Source and licence |
|---|---|---|
| `eyelevel-icons.ttf`, `eyelevel-icons.woff2` | Material Icons, cut down to the icons the code uses (listed in `src/components/ui/iconGlyphs.json`). The apps use the TTF, the website the WOFF2. | Material Icons by Google, from `@expo/vector-icons`. Apache License 2.0. |
| `InstrumentSerif_400Regular.woff2`, `InstrumentSerif_400Regular_Italic.woff2` | Instrument Serif, converted to WOFF2 for the website (same font data). | `@expo-google-fonts/instrument-serif`. SIL Open Font License 1.1: `InstrumentSerif-OFL.txt`. |
| `InstrumentSans_400Regular.woff2`, `InstrumentSans_600SemiBold.woff2` | Instrument Sans, as above. | `@expo-google-fonts/instrument-sans`. SIL Open Font License 1.1: `InstrumentSans-OFL.txt`. |
| `CourierPrime_400Regular.woff2` | Courier Prime, as above. | `@expo-google-fonts/courier-prime`. SIL Open Font License 1.1: `CourierPrime-OFL.txt`. |

The apps load the text fonts' TTFs straight from the `@expo-google-fonts` packages.

**Using a new icon:** TypeScript rejects an icon name that isn't in the font. Run `npm run fonts` and commit the changed files. If the name is built at run time, so the script can't find it in the code, add it to `EXTRA_ICONS` in the script first.

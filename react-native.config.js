/**
 * Native modules left out of the Android (and iOS) builds.
 *
 * Reanimated, Worklets and Gesture Handler came with the Expo template.
 * Nothing in the app uses them: expo-router needs them only for its
 * JavaScript stack and drawer, which eyelevel doesn't use. They stay
 * installed because react-native-drawer-layout (an expo-router dependency)
 * lists them as peers, so they are switched off here instead. That keeps
 * about 3.5 MB of native code out of the APK.
 *
 * To use any of them, delete its entry here and add it to package.json.
 */
const off = { platforms: { android: null, ios: null } };

module.exports = {
  dependencies: {
    "react-native-reanimated": off,
    "react-native-worklets": off,
    "react-native-gesture-handler": off,
  },
};

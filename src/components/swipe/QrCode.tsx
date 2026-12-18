/**
 * A QR code drawn with plain views (no SVG or canvas needed, on the web or in
 * the apps). Each row's dark modules are merged into runs, so a round's link
 * (33 × 33 modules) is a few hundred views, not a thousand. Always dark on
 * white, with the quiet zone scanners need, in either theme.
 */
import createQr from "qrcode-generator";
import React, { useMemo } from "react";
import { View } from "react-native";

export function QrCode({ value, size, label, testID }: { value: string; size: number; label: string; testID?: string }) {
  const rows = useMemo(() => {
    const qr = createQr(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const runs: { row: number; start: number; length: number }[][] = [];
    for (let r = 0; r < count; r++) {
      const row: { row: number; start: number; length: number }[] = [];
      let start = -1;
      for (let c = 0; c <= count; c++) {
        const dark = c < count && qr.isDark(r, c);
        if (dark && start === -1) start = c;
        if (!dark && start !== -1) {
          row.push({ row: r, start, length: c - start });
          start = -1;
        }
      }
      runs.push(row);
    }
    return { count, runs };
  }, [value]);

  // Four modules of white all round: the quiet zone.
  const cell = size / (rows.count + 8);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID={testID}
      style={{ width: size, height: size, backgroundColor: "#FFFFFF", padding: cell * 4, borderRadius: 12 }}
    >
      {rows.runs.map((row, r) => (
        <View key={r} style={{ height: cell, flexDirection: "row" }}>
          {row.map((run, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                left: run.start * cell,
                width: run.length * cell + 0.5,
                height: cell + 0.5,
                backgroundColor: "#111111",
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

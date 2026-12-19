import { cellSize, encodeGeohash, geohashNeighborhood, isNearbyCell } from "@/src/lib/geohash";

describe("encodeGeohash", () => {
  it("names the cell a point is in, like every geohash library", () => {
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe("u4pruydqqvj");
    expect(encodeGeohash(57.64911, 10.40744)).toBe("u4pruyd");
    expect(encodeGeohash(37.7749, -122.4194)).toBe("9q8yyk8");
    expect(encodeGeohash(-33.8688, 151.2093)).toBe("r3gx2f7");
    expect(encodeGeohash(0, 0)).toBe("s000000");
  });

  it("gives valid seven-character cell names", () => {
    for (const [lat, lon] of [
      [42.3398, -71.0892],
      [-89.9, 179.99],
      [89.99, -179.99],
      [35.6762, 139.6503],
    ]) {
      expect(isNearbyCell(encodeGeohash(lat, lon))).toBe(true);
    }
    expect(isNearbyCell("u4pruyda")).toBe(false);
    expect(isNearbyCell("u4pruya")).toBe(false); // no "a" in geohashes
    expect(isNearbyCell(null)).toBe(false);
  });
});

describe("cellSize", () => {
  it("is about 150 m tall for seven characters", () => {
    const { lat, lon } = cellSize();
    expect(lat * 111_320).toBeGreaterThan(140);
    expect(lat * 111_320).toBeLessThan(160);
    expect(lon * 111_320).toBeGreaterThan(140);
    expect(lon * 111_320).toBeLessThan(160);
  });
});

describe("geohashNeighborhood", () => {
  it("is the point's own cell first, then the eight round it", () => {
    const cells = geohashNeighborhood(42.3398, -71.0892);
    expect(cells).toHaveLength(9);
    expect(new Set(cells).size).toBe(9);
    expect(cells[0]).toBe(encodeGeohash(42.3398, -71.0892));
    for (const cell of cells) expect(isNearbyCell(cell)).toBe(true);
  });

  it("lets two people a few metres apart, either side of a cell's edge, see each other", () => {
    const { lat } = cellSize();
    // A cell edge: the boundary between two latitude bands.
    const edge = Math.ceil(42.3398 / lat) * lat;
    const north = { lat: edge + 0.00002, lon: -71.0892 };
    const south = { lat: edge - 0.00002, lon: -71.0892 };
    expect(encodeGeohash(north.lat, north.lon)).not.toBe(encodeGeohash(south.lat, south.lon));
    expect(geohashNeighborhood(north.lat, north.lon)).toContain(encodeGeohash(south.lat, south.lon));
    expect(geohashNeighborhood(south.lat, south.lon)).toContain(encodeGeohash(north.lat, north.lon));
  });

  it("doesn't reach people a kilometre away", () => {
    const here = geohashNeighborhood(42.3398, -71.0892);
    expect(here).not.toContain(encodeGeohash(42.3488, -71.0892)); // 1 km north
    expect(here).not.toContain(encodeGeohash(42.3398, -71.0770)); // 1 km east
  });

  it("works across the date line and at the poles", () => {
    const east = geohashNeighborhood(10, 179.9999);
    expect(east).toHaveLength(9);
    expect(east).toContain(encodeGeohash(10, -179.9999));
    const pole = geohashNeighborhood(89.9999, 0);
    expect(pole.length).toBeGreaterThanOrEqual(6);
    for (const cell of pole) expect(isNearbyCell(cell)).toBe(true);
  });
});

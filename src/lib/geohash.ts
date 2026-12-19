/**
 * Geohashes: the map cut into cells, each named by a short string. People
 * nearby (Friends) uses cells of seven characters, about 150 m tall and
 * between about 150 m (at the equator) and 75 m (far north or south) wide:
 * where you are is shared only as which cell you're in.
 */

const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

/** People nearby's cells: seven characters. */
export const NEARBY_PRECISION = 7;

/** A valid seven-character cell name (the rules check the same). */
export const isNearbyCell = (value: unknown): value is string => typeof value === "string" && /^[0-9b-hjkmnp-z]{7}$/.test(value);

/** The cell a point is in. */
export function encodeGeohash(latitude: number, longitude: number, precision = NEARBY_PRECISION): string {
  let lat: [number, number] = [-90, 90];
  let lon: [number, number] = [-180, 180];
  let hash = "";
  let bits = 0;
  let value = 0;
  let even = true;
  while (hash.length < precision) {
    const range = even ? lon : lat;
    const point = even ? longitude : latitude;
    const middle = (range[0] + range[1]) / 2;
    value <<= 1;
    if (point >= middle) {
      value |= 1;
      range[0] = middle;
    } else {
      range[1] = middle;
    }
    if (even) lon = range;
    else lat = range;
    even = !even;
    if (++bits === 5) {
      hash += BASE32[value];
      bits = 0;
      value = 0;
    }
  }
  return hash;
}

/** How tall and wide a cell is, in degrees. */
export function cellSize(precision = NEARBY_PRECISION) {
  const total = precision * 5;
  const lonBits = Math.ceil(total / 2);
  const latBits = Math.floor(total / 2);
  return { lat: 180 / 2 ** latBits, lon: 360 / 2 ** lonBits };
}

const wrapLongitude = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
const clampLatitude = (lat: number) => Math.max(-90, Math.min(90 - 1e-9, lat));

/**
 * The cell a point is in and the eight round it (fewer at a pole), the one
 * it's in first. Two people see each other when one's cell is among the
 * other's nine: always within one cell's size, never beyond two.
 */
export function geohashNeighborhood(latitude: number, longitude: number, precision = NEARBY_PRECISION): string[] {
  const size = cellSize(precision);
  const cells: string[] = [];
  for (const dLat of [0, 1, -1]) {
    for (const dLon of [0, 1, -1]) {
      const cell = encodeGeohash(clampLatitude(latitude + dLat * size.lat), wrapLongitude(longitude + dLon * size.lon), precision);
      if (!cells.includes(cell)) cells.push(cell);
    }
  }
  return cells;
}

/**
 * The real moon over Kilchberg: how full it is and where it stands. Mean orbits with the largest disturbances (after Meeus): the time of a full
 * moon comes out to within a few minutes, its place to within a few tenths of a degree.
 */
const RAD = Math.PI / 180, LAT = 47.32 * RAD, LON = 8.55;
const s = (deg) => Math.sin(deg * RAD), turn = (deg) => ((deg % 360) + 360) % 360;

/** `day`: days since 1970, universal time, with a fraction. { elong: degrees from the sun, 0 new, 180 full; alt, az: degrees over the horizon, from north over east } */
export function moonAt(day) {
  const n = day - 10957.5, T = n / 36525;
  const D = 297.8502 + 445267.1114 * T, M = 357.5291 + 35999.0503 * T, A = 134.9634 + 477198.8675 * T, F = 93.2721 + 483202.0175 * T;
  const lon = 218.3164 + 481267.8812 * T + 6.2888 * s(A) + 1.274 * s(2 * D - A) + 0.6583 * s(2 * D) + 0.2136 * s(2 * A) - 0.1851 * s(M) - 0.1143 * s(2 * F)
    + 0.0588 * s(2 * D - 2 * A) + 0.0571 * s(2 * D - M - A) + 0.0533 * s(2 * D + A) + 0.0458 * s(2 * D - M) - 0.0409 * s(M - A) - 0.0347 * s(D) - 0.0304 * s(M + A);
  const lat = (5.1281 * s(F) + 0.2806 * s(A + F) + 0.2777 * s(A - F) + 0.1732 * s(2 * D - F)) * RAD, sun = 280.4665 + 36000.7698 * T + 1.9146 * s(M) + 0.02 * s(2 * M);
  const e = 23.439 * RAD, l = lon * RAD, x = Math.cos(lat) * Math.cos(l), y = Math.cos(e) * Math.cos(lat) * Math.sin(l) - Math.sin(e) * Math.sin(lat), z = Math.sin(e) * Math.cos(lat) * Math.sin(l) + Math.cos(e) * Math.sin(lat);
  const h = turn(280.4606 + 360.9856474 * n + LON) * RAD - Math.atan2(y, x), d = Math.asin(z);
  const up = Math.sin(LAT) * Math.sin(d) + Math.cos(LAT) * Math.cos(d) * Math.cos(h);
  return { elong: turn(lon - sun), alt: Math.asin(up) / RAD, az: turn(Math.atan2(-Math.sin(h) * Math.cos(d), (Math.sin(d) - Math.sin(LAT) * up) / Math.cos(LAT)) / RAD) };
}

/** Days from the nearest full moon (before it: less than 0) in the middle of the night that begins on day `n`. */
export const fromFull = (n) => (moonAt(n + 0.958).elong - 180) / 12.19;

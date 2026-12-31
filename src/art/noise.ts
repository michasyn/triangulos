/**
 * Deterministic fast hashing and smooth 2D spatial noise utilities.
 * Designed to stay completely crisp and unbiased at arbitrary integer
 * grid coordinates and infinite fractal depth levels.
 */

function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hash2(x: number, y: number, seed: number): number {
  let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  return mix32(h) / 4294967296;
}

export function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    (seed | 0) ^
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 2147483647);
  return mix32(h) / 4294967296;
}

export function hash4(
  x: number,
  y: number,
  z: number,
  w: number,
  seed: number
): number {
  let h =
    (seed | 0) ^
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 1274126177) ^
    Math.imul(w | 0, 1597334677);
  return mix32(h) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function valueNoise2D(
  x: number,
  y: number,
  levelSalt: number,
  seed: number
): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = fade(xf);
  const v = fade(yf);

  const n00 = hash3(xi, yi, levelSalt, seed);
  const n10 = hash3(xi + 1, yi, levelSalt, seed);
  const n01 = hash3(xi, yi + 1, levelSalt, seed);
  const n11 = hash3(xi + 1, yi + 1, levelSalt, seed);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

export function fbm2D(
  x: number,
  y: number,
  levelSalt: number,
  seed: number
): number {
  const n1 = valueNoise2D(x, y, levelSalt, seed);
  const n2 = valueNoise2D(x * 2.07 + 13.7, y * 2.07 - 9.3, levelSalt + 31, seed);
  return n1 * 0.68 + n2 * 0.32;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

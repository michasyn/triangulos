import { fbm2D } from './noise';

export interface BiomeStyle {
  id: string;
  /** Primary bold brush web color */
  primaryStroke: string;
  /** Optional halo / under-painting glaze stroke (e.g., pale turquoise under crimson) */
  underStroke: string | null;
  /** Secondary interwoven web color (e.g., emerald green, charcoal ink, lime) */
  secondaryStroke: string;
  /** Accent overlay ribbon color (e.g., metallic silver, white thread, lavender) */
  accentRibbon: string;
  /** Highlight edge on metallic/opaque ribbons */
  accentHighlight: string | null;
  /** Soft translucent watercolor wash beneath triangle clusters */
  washColor: string;
  /** Secondary complementary wash */
  washAltColor: string;
  /** Optional rich filled triangle patch color (e.g., deep crimson mosaic) */
  patchFill: string | null;
  /** Fine thread line color drawn over filled patches */
  patchThread: string | null;
  /** Hairline micro-web ink color (for deep emerging strata & fine overlays) */
  hairlineColor: string;
  /** Vertex pigment dot color */
  dotColor: string;
  /** Relative stroke weight multiplier */
  weightScale: number;
  /** Probability [0..1] of rendering filled watercolor/crimson patches */
  patchChance: number;
  /** Density of primary bold strokes vs delicate passages */
  density: number;
}

/**
 * Six curatorial mixed-media biomes distilled directly from the user's
 * reference videos and detail photograph.
 */
export const ARTWORK_BIOMES: BiomeStyle[] = [
  // 0: Bold Crimson & Emerald Interwoven Webs (Video 1 iconic signature)
  {
    id: 'crimsonEmerald',
    primaryStroke: '#C61C24',
    underStroke: 'rgba(72, 194, 210, 0.34)',
    secondaryStroke: '#0E8A4A',
    accentRibbon: '#D9262E',
    accentHighlight: null,
    washColor: 'rgba(222, 118, 126, 0.14)',
    washAltColor: 'rgba(84, 196, 152, 0.12)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#8C242B',
    dotColor: '#B5171F',
    weightScale: 1.05,
    patchChance: 0.0,
    density: 0.92,
  },
  // 1: Metallic Silver Gouache Ribbons over Crimson, Turquoise & Ink (Photo & Video 2)
  {
    id: 'silverCrimson',
    primaryStroke: '#C92026',
    underStroke: 'rgba(92, 206, 222, 0.52)',
    secondaryStroke: '#252227',
    accentRibbon: '#A7ADB4',
    accentHighlight: 'rgba(238, 241, 245, 0.65)',
    washColor: 'rgba(130, 204, 216, 0.14)',
    washAltColor: 'rgba(226, 190, 84, 0.13)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#3A373E',
    dotColor: '#2B282E',
    weightScale: 1.18,
    patchChance: 0.0,
    density: 0.88,
  },
  // 2: Deep Crimson Mosaic Patches with Crisp White Negative-Space Threads (Video 1 0:15-0:26)
  {
    id: 'crimsonWhiteThreads',
    primaryStroke: '#BE1927',
    underStroke: 'rgba(232, 92, 108, 0.28)',
    secondaryStroke: '#14884E',
    accentRibbon: '#FAF8F4',
    accentHighlight: null,
    washColor: 'rgba(214, 64, 82, 0.22)',
    washAltColor: 'rgba(236, 148, 158, 0.16)',
    patchFill: 'rgba(176, 24, 42, 0.84)',
    patchThread: '#FAF8F4',
    hairlineColor: '#8F2934',
    dotColor: '#A81826',
    weightScale: 0.96,
    patchChance: 0.56,
    density: 0.86,
  },
  // 3: Golden Ochre, Fresh Lime & Cobalt Blue over Warm Amber Wash (Video 1 & Video 2)
  {
    id: 'ochreCobalt',
    primaryStroke: '#DFA718',
    underStroke: 'rgba(240, 202, 72, 0.28)',
    secondaryStroke: '#1867B0',
    accentRibbon: '#54C04A',
    accentHighlight: 'rgba(252, 248, 236, 0.48)',
    washColor: 'rgba(206, 152, 56, 0.22)',
    washAltColor: 'rgba(66, 186, 202, 0.16)',
    patchFill: 'rgba(196, 148, 54, 0.24)',
    patchThread: 'rgba(250, 248, 242, 0.72)',
    hairlineColor: '#7A6428',
    dotColor: '#C98F10',
    weightScale: 0.92,
    patchChance: 0.28,
    density: 0.84,
  },
  // 4: Hot Magenta, Deep Plum & Opaque Lavender Cutout Ribbons (Video 1 finale & Video 2)
  {
    id: 'magentaLavender',
    primaryStroke: '#E63E8A',
    underStroke: 'rgba(242, 134, 186, 0.28)',
    secondaryStroke: '#66407A',
    accentRibbon: '#C1ACC9',
    accentHighlight: 'rgba(248, 244, 250, 0.62)',
    washColor: 'rgba(232, 118, 166, 0.16)',
    washAltColor: 'rgba(228, 182, 58, 0.17)',
    patchFill: 'rgba(190, 168, 200, 0.34)',
    patchThread: 'rgba(252, 250, 246, 0.85)',
    hairlineColor: '#5B3A69',
    dotColor: '#B82D6E',
    weightScale: 1.04,
    patchChance: 0.22,
    density: 0.86,
  },
  // 5: Delicate Hairline Ink & Blush Watercolor Breathing Space (Video 1 0:28-0:44)
  {
    id: 'delicateInkWash',
    primaryStroke: '#B82E38',
    underStroke: null,
    secondaryStroke: '#5AC454',
    accentRibbon: '#DDA81E',
    accentHighlight: null,
    washColor: 'rgba(224, 130, 142, 0.17)',
    washAltColor: 'rgba(104, 198, 176, 0.14)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#6D2C33',
    dotColor: '#9E1E28',
    weightScale: 0.56,
    patchChance: 0.0,
    density: 0.58,
  },
];

/**
 * Selects a spatially coherent artistic biome for a given cell and fractal level,
 * so regions naturally flow across rich painterly moods as you pan and zoom.
 */
export function sampleBiome(
  wx: number,
  wy: number,
  level: number,
  seed: number
): BiomeStyle {
  // Low-frequency spatial field creates large organic compositional zones
  const fieldA = fbm2D(wx * 0.14 + level * 1.73, wy * 0.14 - level * 1.19, level * 7 + 3, seed);
  const fieldB = fbm2D(wx * 0.09 - level * 2.11, wy * 0.09 + level * 0.87, level * 7 + 19, seed + 97);

  // Rotate biome preference smoothly across depth levels so every zoom layer unveils fresh palettes
  const levelShift = ((level % ARTWORK_BIOMES.length) + ARTWORK_BIOMES.length) % ARTWORK_BIOMES.length;
  const combined = (fieldA * 0.65 + fieldB * 0.35) * ARTWORK_BIOMES.length + levelShift * 0.85;
  const idx = Math.floor(combined) % ARTWORK_BIOMES.length;
  return ARTWORK_BIOMES[idx];
}

export interface BackgroundAtmosphere {
  /** Primary center painted paper/pigment tone */
  centerRgb: [number, number, number];
  /** Slightly deeper or warmer outer corner wash tone */
  edgeRgb: [number, number, number];
  /** 0 = bright archival paper, 1 = deep dark ground */
  darkness: number;
  /** CSS rgb string for center */
  centerCss: string;
  /** CSS rgb string for edge */
  edgeCss: string;
}

interface BackgroundStop {
  center: [number, number, number];
  edge: [number, number, number];
}

/**
 * Curated sequence of hand-painted paper & pigment grounds cycling smoothly
 * between luminous archival paper, warm parchment, and rich darker gallery tones
 * (oxblood crimson, midnight indigo, forest charcoal, twilight plum).
 */
const BACKGROUND_STOPS: BackgroundStop[] = [
  // 0: Warm Archival Paper (Light)
  { center: [246, 243, 236], edge: [232, 225, 212] },
  // 1: Warm Antique Ochre Parchment (Mid-Warm)
  { center: [206, 178, 134], edge: [176, 142, 94] },
  // 2: Deep Oxblood Crimson Wash (Dark Rich Red — echoes Video 1 red patches)
  { center: [66, 20, 29], edge: [42, 11, 18] },
  // 3: Soft Dusty Rose & Blush Paper (Light-Mid)
  { center: [236, 214, 212], edge: [216, 186, 188] },
  // 4: Midnight Prussian Indigo (Deep Dark Blue)
  { center: [22, 37, 56], edge: [13, 23, 38] },
  // 5: Pale Celadon & Turquoise Mist (Light-Cool)
  { center: [212, 226, 221], edge: [186, 206, 202] },
  // 6: Deep Forest Charcoal Ink (Dark Pine-Slate)
  { center: [26, 40, 35], edge: [15, 25, 22] },
  // 7: Moody Twilight Plum (Dark Violet)
  { center: [48, 32, 58], edge: [30, 19, 39] },
];

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function smootherstep(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Smoothly blends background color worlds based on continuous zoom depth
 * and subtle spatial position, with zero abrupt jumps.
 */
export function sampleBackgroundAtmosphere(
  continuousDepth: number,
  spatialPhase: number,
  seed: number
): BackgroundAtmosphere {
  const seedShift = (Math.abs(seed) % 1000) * 0.008;
  // Transition smoothly every ~1.35 zoom levels so zooming reveals dramatic atmospheric shifts
  const pos = continuousDepth * 0.72 + spatialPhase * 0.25 + seedShift;
  const count = BACKGROUND_STOPS.length;
  const wrapped = ((pos % count) + count) % count;

  const idxA = Math.floor(wrapped) % count;
  const idxB = (idxA + 1) % count;
  const frac = smootherstep(wrapped - Math.floor(wrapped));

  const a = BACKGROUND_STOPS[idxA];
  const b = BACKGROUND_STOPS[idxB];

  const centerRgb: [number, number, number] = [
    lerpChannel(a.center[0], b.center[0], frac),
    lerpChannel(a.center[1], b.center[1], frac),
    lerpChannel(a.center[2], b.center[2], frac),
  ];
  const edgeRgb: [number, number, number] = [
    lerpChannel(a.edge[0], b.edge[0], frac),
    lerpChannel(a.edge[1], b.edge[1], frac),
    lerpChannel(a.edge[2], b.edge[2], frac),
  ];

  // Perceived luminance in [0..1]
  const lum = (0.299 * centerRgb[0] + 0.587 * centerRgb[1] + 0.114 * centerRgb[2]) / 255;
  const darkness = Math.max(0, Math.min(1, 1 - lum));

  return {
    centerRgb,
    edgeRgb,
    darkness,
    centerCss: `rgb(${centerRgb[0]}, ${centerRgb[1]}, ${centerRgb[2]})`,
    edgeCss: `rgb(${edgeRgb[0]}, ${edgeRgb[1]}, ${edgeRgb[2]})`,
  };
}


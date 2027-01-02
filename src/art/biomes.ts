import { fbm2D } from './noise';

export type StrokeTier = 'fine' | 'normal' | 'bold' | 'monumental';
export type FlockStyle = 'stream' | 'mixed' | 'scatter';

export interface BiomeStyle {
  id: string;
  /** Primary bold brush web color */
  primaryStroke: string;
  /** Optional halo / under-painting glaze stroke (e.g., pale turquoise, neon lime, lemon) */
  underStroke: string | null;
  /** Secondary interwoven web color (e.g., emerald green, charcoal ink, cobalt) */
  secondaryStroke: string;
  /** Accent overlay ribbon / thread color */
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
  /** Structural stroke weight class */
  strokeTier: StrokeTier;
  /** Relative stroke weight multiplier */
  weightScale: number;
  /** Probability [0..1] of rendering filled watercolor/crimson patches */
  patchChance: number;
  /** Density of primary bold strokes vs delicate airy passages */
  density: number;
  /** Band half-width in ribbonField for cut-paper strips (0 = none, 0.14 = sweeping cutouts) */
  cutPaperBandWidth: number;
  /** True renders monumental wide flat-cut paper girders */
  cutPaperWide: boolean;
  /** Curated cut-paper colors belonging to this world */
  cutPaperColors: string[];
  /** Band half-width in ribbonField for brushed metallic silver ribbons */
  silverBandWidth: number;
  /** Probability [0..1] of overlaying crisp chalk-white fibrous thread edges */
  whiteThreadChance: number;
  /** Chalk/thread color for negative-space overlays */
  whiteThreadColor: string;
  /** Band half-width in flockField for detached mini-triangle rivers */
  flockBandWidth: number;
  /** Style of mini-triangles: flowing mosaic stream, mixed, or loose scatter */
  flockStyle: FlockStyle;
  /** Subtle watercolor undertone ribbon beneath flowing mosaic streams */
  streamWashColor: string | null;
  /** Number of detached triangles spawned per scatter flock cell */
  flockCount: number;
  /** World-specific colors for detached mini-triangles & mosaic streams */
  flockColors: string[];
  /** Bold cutout stroke for opaque white/painted detached triangles */
  flockBold: boolean;
  /** Band half-width in flockField for dense micro-lace subdivision islands */
  microLaceBandWidth: number;
  /** Probability [0..1] of internal star-hub spokes inside cells */
  hubRate: number;
  /** Preferred indices into AnalogStampSet.washes (0..9) */
  preferredWashes: number[];
  /** Minimum washField threshold to place a wet-on-wet watercolor/ink bloom */
  washThreshold: number;
  /** Probability roll per qualifying cell to place a wash stamp */
  washRollChance: number;
  /** Overall intensity multiplier for wash stamps in this world */
  washIntensity: number;
}

/**
 * Sixteen curatorial mixed-media worlds:
 * - 6 foundational worlds (0..5) preserved from the original Triangulos series
 * - 10 newly distilled worlds (6..15) capturing the full material, structural, and
 *   chromatic range of the 13 newly added analog reference photographs.
 */
export const ARTWORK_BIOMES: BiomeStyle[] = [
  // 0: Bold Crimson & Emerald Interwoven Webs (classic signature)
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
    strokeTier: 'normal',
    weightScale: 1.05,
    patchChance: 0.0,
    density: 0.92,
    cutPaperBandWidth: 0.045,
    cutPaperWide: false,
    cutPaperColors: ['#F1EFEA', '#EAE5DB'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.0,
    whiteThreadColor: '#FAF7F0',
    flockBandWidth: 0.058,
    flockStyle: 'stream',
    streamWashColor: 'rgba(116, 150, 206, 0.22)',
    flockCount: 4,
    flockColors: ['#1F2D8A', '#263B9E', '#A81D2B'],
    flockBold: false,
    microLaceBandWidth: 0.042,
    hubRate: 0.34,
    preferredWashes: [0, 5],
    washThreshold: 0.6,
    washRollChance: 0.28,
    washIntensity: 0.85,
  },
  // 1: Metallic Silver Gouache Ribbons over Crimson, Turquoise & Ink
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
    strokeTier: 'bold',
    weightScale: 1.18,
    patchChance: 0.0,
    density: 0.88,
    cutPaperBandWidth: 0.04,
    cutPaperWide: false,
    cutPaperColors: ['#E6E8EC', '#F2F0EB'],
    silverBandWidth: 0.095,
    whiteThreadChance: 0.0,
    whiteThreadColor: '#F6F4EF',
    flockBandWidth: 0.035,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 4,
    flockColors: ['#26242B', '#A81D2B'],
    flockBold: false,
    microLaceBandWidth: 0.04,
    hubRate: 0.3,
    preferredWashes: [5, 1, 4],
    washThreshold: 0.6,
    washRollChance: 0.26,
    washIntensity: 0.85,
  },
  // 2: Deep Crimson Mosaic Patches with Crisp White Negative-Space Threads
  {
    id: 'crimsonWhiteThreads',
    primaryStroke: '#BE1927',
    underStroke: 'rgba(232, 92, 108, 0.28)',
    secondaryStroke: '#14884E',
    accentRibbon: '#FAF8F4',
    accentHighlight: null,
    washColor: 'rgba(214, 64, 82, 0.22)',
    washAltColor: 'rgba(236, 148, 158, 0.16)',
    patchFill: 'rgba(176, 24, 42, 0.82)',
    patchThread: '#FAF8F4',
    hairlineColor: '#8F2934',
    dotColor: '#A81826',
    strokeTier: 'normal',
    weightScale: 0.96,
    patchChance: 0.54,
    density: 0.86,
    cutPaperBandWidth: 0.055,
    cutPaperWide: false,
    cutPaperColors: ['#FAF8F4', '#EFECE6'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.28,
    whiteThreadColor: '#FAF8F4',
    flockBandWidth: 0.035,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 4,
    flockColors: ['#F0EDE6', '#A81D2B'],
    flockBold: true,
    microLaceBandWidth: 0.045,
    hubRate: 0.34,
    preferredWashes: [0, 3],
    washThreshold: 0.56,
    washRollChance: 0.32,
    washIntensity: 0.95,
  },
  // 3: Golden Ochre, Fresh Lime & Cobalt Blue over Warm Amber Wash
  {
    id: 'ochreCobalt',
    primaryStroke: '#DFA718',
    underStroke: 'rgba(240, 202, 72, 0.32)',
    secondaryStroke: '#1867B0',
    accentRibbon: '#54C04A',
    accentHighlight: 'rgba(252, 248, 236, 0.48)',
    washColor: 'rgba(206, 152, 56, 0.22)',
    washAltColor: 'rgba(66, 186, 202, 0.16)',
    patchFill: 'rgba(196, 148, 54, 0.24)',
    patchThread: 'rgba(250, 248, 242, 0.72)',
    hairlineColor: '#7A6428',
    dotColor: '#C98F10',
    strokeTier: 'normal',
    weightScale: 0.92,
    patchChance: 0.26,
    density: 0.84,
    cutPaperBandWidth: 0.045,
    cutPaperWide: false,
    cutPaperColors: ['#F3EFE5', '#E8DEC8'],
    silverBandWidth: 0.03,
    whiteThreadChance: 0.16,
    whiteThreadColor: '#FAF7EE',
    flockBandWidth: 0.072,
    flockStyle: 'stream',
    streamWashColor: 'rgba(112, 160, 214, 0.24)',
    flockCount: 4,
    flockColors: ['#1E3A8A', '#1867B0', '#27439A'],
    flockBold: false,
    microLaceBandWidth: 0.04,
    hubRate: 0.32,
    preferredWashes: [1, 5, 6],
    washThreshold: 0.58,
    washRollChance: 0.3,
    washIntensity: 0.9,
  },
  // 4: Hot Magenta, Deep Plum & Opaque Lavender Cutout Ribbons
  {
    id: 'magentaLavender',
    primaryStroke: '#E63E8A',
    underStroke: 'rgba(242, 134, 186, 0.28)',
    secondaryStroke: '#66407A',
    accentRibbon: '#C1ACC9',
    accentHighlight: 'rgba(248, 244, 250, 0.62)',
    washColor: 'rgba(232, 118, 166, 0.16)',
    washAltColor: 'rgba(228, 182, 58, 0.17)',
    patchFill: 'rgba(190, 168, 200, 0.32)',
    patchThread: 'rgba(252, 250, 246, 0.85)',
    hairlineColor: '#5B3A69',
    dotColor: '#B82D6E',
    strokeTier: 'normal',
    weightScale: 1.04,
    patchChance: 0.22,
    density: 0.86,
    cutPaperBandWidth: 0.08,
    cutPaperWide: true,
    cutPaperColors: ['#C8B5D3', '#DDD0E4', '#F1EFEA'],
    silverBandWidth: 0.025,
    whiteThreadChance: 0.12,
    whiteThreadColor: '#FAF8F5',
    flockBandWidth: 0.045,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 4,
    flockColors: ['#66407A', '#F3F0EB'],
    flockBold: false,
    microLaceBandWidth: 0.045,
    hubRate: 0.32,
    preferredWashes: [3, 1],
    washThreshold: 0.58,
    washRollChance: 0.28,
    washIntensity: 0.88,
  },
  // 5: Delicate Hairline Ink & Blush Watercolor Breathing Space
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
    strokeTier: 'fine',
    weightScale: 0.56,
    patchChance: 0.0,
    density: 0.58,
    cutPaperBandWidth: 0.02,
    cutPaperWide: false,
    cutPaperColors: ['#F4F2ED'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.0,
    whiteThreadColor: '#FAF8F4',
    flockBandWidth: 0.066,
    flockStyle: 'mixed',
    streamWashColor: 'rgba(128, 156, 204, 0.2)',
    flockCount: 3,
    flockColors: ['#263486', '#9E1E28', '#3B4252'],
    flockBold: false,
    microLaceBandWidth: 0.065,
    hubRate: 0.26,
    preferredWashes: [3, 5, 0],
    washThreshold: 0.56,
    washRollChance: 0.32,
    washIntensity: 0.9,
  },

  // --- 10 NEW WORLDS DISTILLED FROM THE 13 UPLOADED REFERENCE ARTWORKS ---

  // 6: Neon Lime, Warm Yellow, Coral-Red Spokes & Vibrant Emerald Column (Photos 1 & 5)
  {
    id: 'limeCoralEmerald',
    primaryStroke: '#D64148',
    underStroke: 'rgba(154, 224, 72, 0.58)',
    secondaryStroke: '#069C5D',
    accentRibbon: '#F2C94C',
    accentHighlight: null,
    washColor: 'rgba(158, 226, 86, 0.18)',
    washAltColor: 'rgba(240, 138, 146, 0.16)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#24948C',
    dotColor: '#D6323B',
    strokeTier: 'normal',
    weightScale: 0.92,
    patchChance: 0.0,
    density: 0.9,
    cutPaperBandWidth: 0.025,
    cutPaperWide: false,
    cutPaperColors: ['#F4F5EF'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.22,
    whiteThreadColor: '#FAFBF7',
    flockBandWidth: 0.032,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 4,
    flockColors: ['#069C5D', '#D64148'],
    flockBold: false,
    microLaceBandWidth: 0.072,
    hubRate: 0.44,
    preferredWashes: [6, 5, 3],
    washThreshold: 0.54,
    washRollChance: 0.34,
    washIntensity: 0.92,
  },
  // 7: Antique Golden Ochre Tissue, Charcoal & Salmon with Chalk-White Thread Webs (Photo 2)
  {
    id: 'ochreChalkThread',
    primaryStroke: '#4A4652',
    underStroke: 'rgba(232, 114, 110, 0.44)',
    secondaryStroke: '#D96462',
    accentRibbon: '#FAF7F0',
    accentHighlight: 'rgba(255, 253, 248, 0.85)',
    washColor: 'rgba(208, 162, 74, 0.26)',
    washAltColor: 'rgba(186, 112, 92, 0.18)',
    patchFill: 'rgba(204, 160, 72, 0.22)',
    patchThread: '#FBF8F1',
    hairlineColor: '#5B4C3E',
    dotColor: '#48434E',
    strokeTier: 'bold',
    weightScale: 1.12,
    patchChance: 0.28,
    density: 0.86,
    cutPaperBandWidth: 0.035,
    cutPaperWide: false,
    cutPaperColors: ['#F4F0E6'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.72,
    whiteThreadColor: '#FBF8F2',
    flockBandWidth: 0.02,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 3,
    flockColors: ['#FBF8F2'],
    flockBold: false,
    microLaceBandWidth: 0.04,
    hubRate: 0.32,
    preferredWashes: [1, 7, 4],
    washThreshold: 0.52,
    washRollChance: 0.38,
    washIntensity: 0.96,
  },
  // 8: Luminous Cyan, Lemon-Yellow, Forest-Green Arcs & Vermilion Truss (Photo 3)
  {
    id: 'cyanLemonVermilion',
    primaryStroke: '#DE1E2B',
    underStroke: 'rgba(54, 194, 224, 0.56)',
    secondaryStroke: '#0B8F56',
    accentRibbon: '#F5CD28',
    accentHighlight: null,
    washColor: 'rgba(64, 196, 224, 0.16)',
    washAltColor: 'rgba(246, 212, 54, 0.18)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#8B798E',
    dotColor: '#D61C28',
    strokeTier: 'bold',
    weightScale: 1.14,
    patchChance: 0.0,
    density: 0.88,
    cutPaperBandWidth: 0.02,
    cutPaperWide: false,
    cutPaperColors: ['#F5F4F0'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.08,
    whiteThreadColor: '#FAF9F5',
    flockBandWidth: 0.062,
    flockStyle: 'mixed',
    streamWashColor: 'rgba(98, 180, 212, 0.22)',
    flockCount: 3,
    flockColors: ['#1E3A8A', '#0B8F56', '#2198C4'],
    flockBold: false,
    microLaceBandWidth: 0.048,
    hubRate: 0.36,
    preferredWashes: [5, 6, 3],
    washThreshold: 0.56,
    washRollChance: 0.32,
    washIntensity: 0.88,
  },
  // 9: Monumental Bold Crimson Brush Girders over Emerald & Neon-Lime Ribbons (Photo 4)
  {
    id: 'monumentalCrimsonGirders',
    primaryStroke: '#D81922',
    underStroke: 'rgba(142, 228, 88, 0.58)',
    secondaryStroke: '#0B9452',
    accentRibbon: '#E8242C',
    accentHighlight: null,
    washColor: 'rgba(144, 222, 92, 0.12)',
    washAltColor: 'rgba(220, 48, 56, 0.1)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#8A2228',
    dotColor: '#C41620',
    strokeTier: 'monumental',
    weightScale: 1.58,
    patchChance: 0.0,
    density: 0.94,
    cutPaperBandWidth: 0.0,
    cutPaperWide: false,
    cutPaperColors: ['#F3F2EE'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.0,
    whiteThreadColor: '#FAF8F4',
    flockBandWidth: 0.0,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 0,
    flockColors: [],
    flockBold: false,
    microLaceBandWidth: 0.022,
    hubRate: 0.22,
    preferredWashes: [6, 5],
    washThreshold: 0.68,
    washRollChance: 0.18,
    washIntensity: 0.7,
  },
  // 10: Monumental Matte Pastel-Lavender Cut-Paper Grid over Fine Graphite Webs (Photo 6)
  {
    id: 'lavenderCutoutGraphite',
    primaryStroke: '#5E5B64',
    underStroke: null,
    secondaryStroke: '#7B7982',
    accentRibbon: '#C9B1D6',
    accentHighlight: 'rgba(246, 240, 250, 0.68)',
    washColor: 'rgba(196, 178, 210, 0.14)',
    washAltColor: 'rgba(164, 174, 180, 0.12)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#54525A',
    dotColor: '#4C4A52',
    strokeTier: 'fine',
    weightScale: 0.64,
    patchChance: 0.0,
    density: 0.74,
    cutPaperBandWidth: 0.145,
    cutPaperWide: true,
    cutPaperColors: ['#C9B1D6', '#D4C0DF', '#BFA5CE'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.06,
    whiteThreadColor: '#F5F2F8',
    flockBandWidth: 0.056,
    flockStyle: 'mixed',
    streamWashColor: 'rgba(148, 162, 206, 0.2)',
    flockCount: 3,
    flockColors: ['#2A3682', '#5E5B64'],
    flockBold: false,
    microLaceBandWidth: 0.088,
    hubRate: 0.36,
    preferredWashes: [3, 4],
    washThreshold: 0.64,
    washRollChance: 0.22,
    washIntensity: 0.76,
  },
  // 11: Wet Crimson Capillary Ink Bloom on Sheer Vellum with White Cutouts (Photo 7)
  {
    id: 'crimsonBloomVellum',
    primaryStroke: '#A82632',
    underStroke: 'rgba(232, 120, 128, 0.24)',
    secondaryStroke: '#46444C',
    accentRibbon: '#F6F5F2',
    accentHighlight: null,
    washColor: 'rgba(218, 36, 48, 0.28)',
    washAltColor: 'rgba(222, 124, 146, 0.2)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#8E2832',
    dotColor: '#9E1E28',
    strokeTier: 'fine',
    weightScale: 0.6,
    patchChance: 0.0,
    density: 0.64,
    cutPaperBandWidth: 0.11,
    cutPaperWide: true,
    cutPaperColors: ['#F6F5F2', '#ECEAE5'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.18,
    whiteThreadColor: '#FAF9F6',
    flockBandWidth: 0.088,
    flockStyle: 'mixed',
    streamWashColor: 'rgba(174, 138, 174, 0.22)',
    flockCount: 5,
    flockColors: ['#243086', '#9E2632', '#3A3840'],
    flockBold: false,
    microLaceBandWidth: 0.082,
    hubRate: 0.28,
    preferredWashes: [9, 0, 3],
    washThreshold: 0.44,
    washRollChance: 0.52,
    washIntensity: 1.15,
  },
  // 12: Atmospheric Blue-Mist & Coral Wash with Sweeping Indigo Triangle Rivers (Photos 8 & 9)
  {
    id: 'indigoFlockMist',
    primaryStroke: '#B84232',
    underStroke: 'rgba(136, 174, 212, 0.34)',
    secondaryStroke: '#283688',
    accentRibbon: '#B8CBE0',
    accentHighlight: null,
    washColor: 'rgba(116, 152, 198, 0.22)',
    washAltColor: 'rgba(232, 124, 118, 0.22)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#565962',
    dotColor: '#B83C2E',
    strokeTier: 'fine',
    weightScale: 0.66,
    patchChance: 0.0,
    density: 0.62,
    cutPaperBandWidth: 0.088,
    cutPaperWide: true,
    cutPaperColors: ['#C2D2E4', '#EEF0F2', '#D4DFEC'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.12,
    whiteThreadColor: '#F6F7FA',
    flockBandWidth: 0.138,
    flockStyle: 'stream',
    streamWashColor: 'rgba(116, 152, 208, 0.26)',
    flockCount: 6,
    flockColors: ['#1F2B86', '#263496', '#2F3F9E'],
    flockBold: false,
    microLaceBandWidth: 0.095,
    hubRate: 0.24,
    preferredWashes: [2, 7, 4],
    washThreshold: 0.48,
    washRollChance: 0.44,
    washIntensity: 1.05,
  },
  // 13: Translucent Lilac-Rose & Royal Cobalt Watercolor Webs with White Triangle Flocks (Photo 10)
  {
    id: 'lilacCobaltWhiteFlocks',
    primaryStroke: '#9B4874',
    underStroke: 'rgba(218, 128, 162, 0.44)',
    secondaryStroke: '#2058B8',
    accentRibbon: '#F8F6F2',
    accentHighlight: null,
    washColor: 'rgba(198, 134, 174, 0.2)',
    washAltColor: 'rgba(84, 134, 212, 0.16)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#6D3E6C',
    dotColor: '#7C2F5C',
    strokeTier: 'normal',
    weightScale: 1.02,
    patchChance: 0.0,
    density: 0.82,
    cutPaperBandWidth: 0.032,
    cutPaperWide: false,
    cutPaperColors: ['#F8F6F2', '#EDE6F0'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.16,
    whiteThreadColor: '#FAF8F5',
    flockBandWidth: 0.145,
    flockStyle: 'scatter',
    streamWashColor: null,
    flockCount: 6,
    flockColors: ['#F8F6F1', '#EFECE8'],
    flockBold: true,
    microLaceBandWidth: 0.04,
    hubRate: 0.3,
    preferredWashes: [3, 2],
    washThreshold: 0.54,
    washRollChance: 0.34,
    washIntensity: 0.92,
  },
  // 14: Architectural Coral-Peach & Salmon Cut-Paper Girders with White Threads & Cobalt (Photo 11)
  {
    id: 'coralPeachGirders',
    primaryStroke: '#DF4844',
    underStroke: 'rgba(234, 146, 132, 0.48)',
    secondaryStroke: '#4674C6',
    accentRibbon: '#E89B8B',
    accentHighlight: 'rgba(252, 238, 232, 0.55)',
    washColor: 'rgba(234, 152, 138, 0.18)',
    washAltColor: 'rgba(114, 148, 206, 0.14)',
    patchFill: null,
    patchThread: null,
    hairlineColor: '#8A5A58',
    dotColor: '#D63834',
    strokeTier: 'normal',
    weightScale: 0.88,
    patchChance: 0.0,
    density: 0.78,
    cutPaperBandWidth: 0.125,
    cutPaperWide: true,
    cutPaperColors: ['#E89B8B', '#DC8278', '#F2E7E2'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.64,
    whiteThreadColor: '#FCF9F6',
    flockBandWidth: 0.064,
    flockStyle: 'stream',
    streamWashColor: 'rgba(124, 158, 212, 0.22)',
    flockCount: 3,
    flockColors: ['#233B92', '#4674C6', '#334E9E'],
    flockBold: false,
    microLaceBandWidth: 0.045,
    hubRate: 0.42,
    preferredWashes: [7, 4],
    washThreshold: 0.56,
    washRollChance: 0.32,
    washIntensity: 0.88,
  },
  // 15: Earthy Umber & Espresso Palimpsest with Stark Matte-White Cutouts & Scarlet Net (Photos 12 & 13)
  {
    id: 'umberWhitePalimpsest',
    primaryStroke: '#4E3126',
    underStroke: 'rgba(104, 72, 58, 0.46)',
    secondaryStroke: '#D61D2A',
    accentRibbon: '#F6F4EF',
    accentHighlight: 'rgba(255, 254, 250, 0.8)',
    washColor: 'rgba(84, 52, 42, 0.28)',
    washAltColor: 'rgba(132, 98, 84, 0.2)',
    patchFill: 'rgba(72, 44, 34, 0.36)',
    patchThread: '#F6F4EF',
    hairlineColor: '#3B261E',
    dotColor: '#C81B26',
    strokeTier: 'bold',
    weightScale: 1.08,
    patchChance: 0.24,
    density: 0.92,
    cutPaperBandWidth: 0.145,
    cutPaperWide: true,
    cutPaperColors: ['#F6F4EF', '#EAE6DF', '#FBF9F5'],
    silverBandWidth: 0.0,
    whiteThreadChance: 0.48,
    whiteThreadColor: '#F8F6F1',
    flockBandWidth: 0.066,
    flockStyle: 'stream',
    streamWashColor: 'rgba(104, 140, 198, 0.22)',
    flockCount: 4,
    flockColors: ['#243892', '#3656A8', '#D61D2A'],
    flockBold: false,
    microLaceBandWidth: 0.055,
    hubRate: 0.38,
    preferredWashes: [8, 4, 0],
    washThreshold: 0.48,
    washRollChance: 0.46,
    washIntensity: 1.08,
  },
];

/**
 * Selects a spatially coherent artistic world for a given cell and fractal level.
 * Tuned so zooming every ~1–2 levels AND panning across the canvas distinctly reveals
 * fresh triangle architectures and color palettes while forming cohesive regional worlds.
 */
export function sampleBiome(
  wx: number,
  wy: number,
  level: number,
  seed: number
): BiomeStyle {
  const count = ARTWORK_BIOMES.length;
  // Two low-frequency spatial fields shape broad organic world zones (~7–10 cells across)
  const fieldA = fbm2D(wx * 0.11 + level * 2.31, wy * 0.11 - level * 1.67, level * 7 + 3, seed);
  const fieldB = fbm2D(wx * 0.07 - level * 1.89, wy * 0.07 + level * 1.13, level * 7 + 19, seed + 97);

  // Use a golden-ratio / prime-stride level shift so adjacent zoom depths (every 1–2 levels)
  // consistently introduce clearly distinct worlds instead of repeating neighbors
  const seedOffset = (Math.abs(seed) % count);
  const levelAnchor = (((level * 5 + seedOffset) % count) + count) % count;

  // Regional spatial modulation spans ~3.6 worlds across wide panning so drifting reveals new worlds
  const spatialSpan = (fieldA * 0.65 + fieldB * 0.35 - 0.5) * 4.2;
  const rawIdx = Math.floor(levelAnchor + spatialSpan);
  const idx = ((rawIdx % count) + count) % count;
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
 * 14 balanced hand-painted paper & pigment grounds:
 * 9 luminous archival / translucent tissue tones (distilled from the 13 photos)
 * interleaved with 5 rich dark contrast rooms (espresso umber, oxblood, indigo, forest, plum).
 */
const BACKGROUND_STOPS: BackgroundStop[] = [
  // 0: Warm Archival Paper (Light)
  { center: [246, 243, 236], edge: [232, 225, 212] },
  // 1: Cool Pale Mint & Vellum White (Light — Photo 1)
  { center: [237, 244, 238], edge: [215, 229, 220] },
  // 2: Warm Golden-Ochre Tissue Parchment (Mid-Light Warm — Photo 2)
  { center: [223, 198, 152], edge: [194, 162, 112] },
  // 3: Deep Espresso & Raw Umber Paper (Dark Earth Contrast — Photos 12 & 13)
  { center: [62, 43, 36], edge: [38, 25, 21] },
  // 4: Crinkled Pure White Tracing Paper (Bright — Photos 3, 4, 6)
  { center: [244, 243, 240], edge: [226, 224, 220] },
  // 5: Soft Rose-Blush & Vellum Mist (Light-Warm — Photos 5 & 7)
  { center: [242, 224, 222], edge: [222, 194, 196] },
  // 6: Deep Oxblood Crimson Wash (Dark Rich Red)
  { center: [66, 20, 29], edge: [42, 11, 18] },
  // 7: Pale Silver-Grey Translucent Vellum (Light-Cool — Photo 9)
  { center: [222, 224, 227], edge: [198, 201, 206] },
  // 8: Soft Sky-Blue & Powder Mist (Light-Cool — Photo 8)
  { center: [220, 230, 240], edge: [194, 210, 226] },
  // 9: Midnight Prussian Indigo (Dark Contrast Blue)
  { center: [22, 37, 56], edge: [13, 23, 38] },
  // 10: Translucent Lilac-Pearl Paper (Light-Pastel — Photo 10)
  { center: [232, 223, 236], edge: [208, 196, 216] },
  // 11: Warm Coral-Cream Parchment (Light-Warm — Photo 11)
  { center: [240, 226, 216], edge: [218, 196, 186] },
  // 12: Deep Forest Charcoal Ink (Dark Pine-Slate)
  { center: [26, 40, 35], edge: [15, 25, 22] },
  // 13: Moody Twilight Plum (Dark Violet)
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
 * AND true 2D spatial panning drift (in any direction), transitioning cleanly
 * every ~1.3–1.6 zoom levels or across sustained panning with zero abrupt jumps.
 */
export function sampleBackgroundAtmosphere(
  continuousDepth: number,
  panDriftX: number,
  panDriftY: number,
  seed: number
): BackgroundAtmosphere {
  const seedShift = (Math.abs(seed) % 1000) * 0.013;
  // True 2D organic wave so panning left/right/up/down or diagonally always unfolds new worlds
  const spatialNoise =
    (fbm2D(panDriftX * 0.35 + 4.1, panDriftY * 0.35 - 2.7, 3, seed + 503) - 0.5) * 4.4;
  const spatialLinear = panDriftX * 0.42 + panDriftY * 0.36;

  // Noticeable atmospheric evolution every ~1.35 zoom levels & across wide pans
  const pos = continuousDepth * 0.74 + spatialLinear + spatialNoise + seedShift;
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

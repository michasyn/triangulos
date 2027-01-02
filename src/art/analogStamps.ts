import { hash2 } from './noise';

export interface AnalogStampSet {
  /** Wet-on-wet watercolor & ink-bleed pigment clouds (pre-baked for <0.05ms drawImage) */
  washes: HTMLCanvasElement[];
}

interface WashSpec {
  coreRgb: [number, number, number];
  edgeRgb: [number, number, number];
  hasDendrites: boolean;
  dendriteStrength?: number;
  coreAlpha?: number;
  salt: number;
}

/**
 * 10 organic hand-painted watercolor, capillary ink-bloom, & dry-brush wash stamps
 * distilled from the full Triangulos reference series.
 */
const WASH_SPECS: WashSpec[] = [
  // 0: Wet-on-wet Crimson Ink Bloom with capillary bleeding edge
  { coreRgb: [204, 34, 52], edgeRgb: [228, 92, 108], hasDendrites: true, dendriteStrength: 1.0, salt: 11 },
  // 1: Warm Antique Ochre & Sienna Tissue Cloud
  { coreRgb: [198, 142, 48], edgeRgb: [162, 106, 44], hasDendrites: false, salt: 23 },
  // 2: Smoky Prussian Blue & Powder-Blue Mist Stain
  { coreRgb: [62, 106, 158], edgeRgb: [108, 152, 192], hasDendrites: true, dendriteStrength: 0.8, salt: 37 },
  // 3: Soft Dusty Rose & Translucent Lavender Wash
  { coreRgb: [198, 122, 156], edgeRgb: [168, 134, 184], hasDendrites: false, salt: 53 },
  // 4: Raw Sepia & Graphite Ink Wash
  { coreRgb: [96, 82, 74], edgeRgb: [134, 124, 116], hasDendrites: false, salt: 71 },
  // 5: Pale Turquoise & Celadon Watercolor Mist
  { coreRgb: [64, 178, 180], edgeRgb: [98, 192, 160], hasDendrites: false, salt: 89 },
  // 6: Luminous Neon-Lime & Sunny Chartreuse Under-Wash
  { coreRgb: [148, 212, 62], edgeRgb: [224, 214, 74], hasDendrites: false, coreAlpha: 0.2, salt: 107 },
  // 7: Warm Coral-Peach & Salmon Translucent Tissue Stain
  { coreRgb: [228, 118, 106], edgeRgb: [238, 166, 146], hasDendrites: false, coreAlpha: 0.22, salt: 127 },
  // 8: Deep Espresso & Raw Umber Earthy Dry-Wash Cloud
  { coreRgb: [78, 48, 38], edgeRgb: [118, 86, 72], hasDendrites: false, coreAlpha: 0.28, salt: 149 },
  // 9: Intense Bleeding Scarlet Capillary Ink Bloom on Vellum
  { coreRgb: [212, 22, 34], edgeRgb: [234, 78, 92], hasDendrites: true, dendriteStrength: 1.45, coreAlpha: 0.32, salt: 173 },
];

function createOrganicWashStamp(spec: WashSpec, size: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const [cr, cg, cb] = spec.coreRgb;
  const [er, eg, eb] = spec.edgeRgb;
  const baseCoreAlpha = spec.coreAlpha ?? 0.24;

  // Build layered organic irregular pigment lobes (no sterile circular gradient!)
  for (let layer = 0; layer < 5; layer++) {
    const ox = (hash2(layer, 1, seed + spec.salt) - 0.5) * size * 0.24;
    const oy = (hash2(layer, 2, seed + spec.salt) - 0.5) * size * 0.24;
    const baseR = size * (0.2 + hash2(layer, 3, seed + spec.salt) * 0.16);
    const pts = 14;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const idx = i % pts;
      const angle = (idx / pts) * Math.PI * 2;
      const rVar =
        0.68 +
        hash2(idx, layer * 7 + 1, seed + spec.salt) * 0.52 +
        Math.sin(angle * 3 + layer) * 0.12;
      const px = cx + ox + Math.cos(angle) * baseR * rVar;
      const py = cy + oy + Math.sin(angle) * baseR * rVar;
      if (i === 0) {
        ctx.moveTo(px, py);
      } else {
        const prevIdx = (idx - 1 + pts) % pts;
        const prevAng = (prevIdx / pts) * Math.PI * 2;
        const midAng = (prevAng + angle) * 0.5;
        const midR =
          baseR *
          (0.75 + hash2(idx, layer * 7 + 9, seed + spec.salt) * 0.42);
        ctx.quadraticCurveTo(
          cx + ox + Math.cos(midAng) * midR,
          cy + oy + Math.sin(midAng) * midR,
          px,
          py
        );
      }
    }
    ctx.closePath();

    const grad = ctx.createRadialGradient(
      cx + ox,
      cy + oy,
      baseR * 0.08,
      cx + ox,
      cy + oy,
      baseR * 1.15
    );
    grad.addColorStop(
      0,
      `rgba(${cr}, ${cg}, ${cb}, ${layer === 0 ? baseCoreAlpha : baseCoreAlpha * 0.58})`
    );
    grad.addColorStop(0.68, `rgba(${er}, ${eg}, ${eb}, ${baseCoreAlpha * 0.52})`);
    // Subtle watercolor drying caulking ring near edge
    grad.addColorStop(0.86, `rgba(${cr}, ${cg}, ${cb}, ${baseCoreAlpha * 0.66})`);
    grad.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 0)`);

    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  // Feathery wet-ink capillary dendrites bleeding along paper fibers
  if (spec.hasDendrites) {
    const strength = spec.dendriteStrength ?? 1.0;
    const count = Math.round(28 * strength);
    ctx.save();
    ctx.lineCap = 'round';
    for (let d = 0; d < count; d++) {
      const ang =
        (d / count) * Math.PI * 2 +
        (hash2(d, 41, seed + spec.salt) - 0.5) * 0.25;
      const startR = size * (0.14 + hash2(d, 42, seed + spec.salt) * 0.12);
      const len = size * (0.08 + hash2(d, 43, seed + spec.salt) * 0.15 * strength);

      let x = cx + Math.cos(ang) * startR;
      let y = cy + Math.sin(ang) * startR;
      let curAng = ang;

      ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${Math.min(
        0.58,
        (0.24 + hash2(d, 44, seed + spec.salt) * 0.22) * strength
      )})`;
      ctx.lineWidth = (1.1 + hash2(d, 45, seed + spec.salt) * 1.6) * Math.min(1.25, strength);
      ctx.beginPath();
      ctx.moveTo(x, y);

      for (let seg = 1; seg <= 4; seg++) {
        curAng += (hash2(d * 5 + seg, 46, seed + spec.salt) - 0.5) * 0.68;
        const step = len * 0.26;
        x += Math.cos(curAng) * step;
        y += Math.sin(curAng) * step;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Tiny organic pigment spatters around the wash
  for (let s = 0; s < 22; s++) {
    const ang = hash2(s, 61, seed + spec.salt) * Math.PI * 2;
    const dist = size * (0.18 + hash2(s, 62, seed + spec.salt) * 0.28);
    const sx = cx + Math.cos(ang) * dist;
    const sy = cy + Math.sin(ang) * dist;
    const r = 0.7 + hash2(s, 63, seed + spec.salt) * 1.8;
    ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${0.14 + hash2(s, 64, seed + spec.salt) * 0.18})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

export function createAnalogStampSet(seed = 42): AnalogStampSet {
  const washes = WASH_SPECS.map((spec) => createOrganicWashStamp(spec, 224, seed));
  return { washes };
}

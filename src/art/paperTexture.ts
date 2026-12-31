import { hash2 } from './noise';

/**
 * Generates a seamless tileable physical paper & crinkled vellum overlay tile.
 * Captures cold-press paper tooth, delicate cellulose fibers, subtle pigment specks,
 * and realistic translucent paper-fold crease planes seen in the physical artwork.
 * Computed once at startup for zero per-frame CPU overhead.
 */
export function createPaperTextureTile(size = 512, seed = 42): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = hash2(x, y, seed);
      const n2 = hash2(x >> 1, y >> 1, seed + 17);
      const n3 = hash2(x >> 2, y >> 2, seed + 53);
      const n4 = hash2(x >> 4, y >> 4, seed + 89);

      // Multi-scale cold-press paper grain + subtle organic blotchiness
      const tooth =
        (n1 - 0.5) * 0.48 +
        (n2 - 0.5) * 0.28 +
        (n3 - 0.5) * 0.22 +
        (n4 - 0.5) * 0.18;
      const isFleck = n1 > 0.991;

      if (isFleck) {
        data[idx] = 44;
        data[idx + 1] = 36;
        data[idx + 2] = 30;
        data[idx + 3] = 34;
      } else if (tooth >= 0) {
        data[idx] = 255;
        data[idx + 1] = 252;
        data[idx + 2] = 244;
        data[idx + 3] = Math.min(28, Math.round(tooth * 38));
      } else {
        data[idx] = 30;
        data[idx + 1] = 25;
        data[idx + 2] = 20;
        data[idx + 3] = Math.min(30, Math.round(-tooth * 40));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.save();

  // Translucent crinkled tracing-paper / vellum fold facets (toroidally wrapped)
  for (let c = 0; c < 11; c++) {
    const sx = hash2(c, 11, seed + 203) * size;
    const sy = hash2(c, 12, seed + 203) * size;
    const ang = (hash2(c, 13, seed + 203) - 0.5) * Math.PI;
    const len = 130 + hash2(c, 14, seed + 203) * 230;
    const width = 14 + hash2(c, 15, seed + 203) * 24;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const nx = -Math.sin(ang) * width;
    const ny = Math.cos(ang) * width;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const px = sx + ox;
        const py = sy + oy;
        if (
          px + len < -40 ||
          px - len > size + 40 ||
          py + len < -40 ||
          py - len > size + 40
        ) {
          continue;
        }
        const grad = ctx.createLinearGradient(px - nx, py - ny, px + nx, py + ny);
        grad.addColorStop(0, 'rgba(20, 18, 16, 0)');
        grad.addColorStop(0.42, 'rgba(20, 18, 16, 0.065)');
        grad.addColorStop(0.5, 'rgba(255, 253, 248, 0.14)');
        grad.addColorStop(0.58, 'rgba(255, 253, 248, 0.05)');
        grad.addColorStop(1, 'rgba(255, 253, 248, 0)');

        ctx.strokeStyle = grad;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(
          px + dx * 0.5 + (hash2(c, 16, seed) - 0.5) * 18,
          py + dy * 0.5 + (hash2(c, 17, seed) - 0.5) * 18,
          px + dx,
          py + dy
        );
        ctx.stroke();
      }
    }
  }

  // Fine cotton & linen paper fibers
  for (let i = 0; i < 160; i++) {
    const x = hash2(i, 1, seed + 101) * size;
    const y = hash2(i, 2, seed + 101) * size;
    const angle = hash2(i, 3, seed + 101) * Math.PI * 2;
    const len = 5 + hash2(i, 4, seed + 101) * 15;
    const isLight = hash2(i, 5, seed + 101) > 0.5;

    ctx.strokeStyle = isLight
      ? 'rgba(255, 253, 246, 0.14)'
      : 'rgba(28, 22, 18, 0.08)';
    ctx.lineWidth = 0.55 + hash2(i, 6, seed + 101) * 0.55;

    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const px = x + ox;
        const py = y + oy;
        if (px + len < -20 || px - len > size + 20 || py + len < -20 || py - len > size + 20) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(
          px + dx * 0.5 + (hash2(i, 7, seed) - 0.5) * 4,
          py + dy * 0.5 + (hash2(i, 8, seed) - 0.5) * 4,
          px + dx,
          py + dy
        );
        ctx.stroke();
      }
    }
  }

  ctx.restore();
  return canvas;
}

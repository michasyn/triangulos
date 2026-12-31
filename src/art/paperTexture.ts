import { hash2 } from './noise';

/**
 * Generates a seamless tileable cold-press paper grain & vellum crease overlay
 * using alpha-blended dark tooth and pale fiber highlights, so the tactile paper
 * materiality looks authentic over ANY light or dark painted background hue.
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

      const tooth = (n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.2;
      const isFleck = n1 > 0.992;

      if (isFleck) {
        // Tiny dark mineral/cellulose speck
        data[idx] = 36;
        data[idx + 1] = 30;
        data[idx + 2] = 26;
        data[idx + 3] = 28;
      } else if (tooth >= 0) {
        // Subtle light paper ridge highlight
        data[idx] = 255;
        data[idx + 1] = 252;
        data[idx + 2] = 244;
        data[idx + 3] = Math.min(24, Math.round(tooth * 34));
      } else {
        // Subtle warm paper pore shadow
        data[idx] = 28;
        data[idx + 1] = 24;
        data[idx + 2] = 20;
        data[idx + 3] = Math.min(26, Math.round(-tooth * 36));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle translucent cotton fibers (wrapped for seamless tiling)
  ctx.save();
  for (let i = 0; i < 190; i++) {
    const x = hash2(i, 1, seed + 101) * size;
    const y = hash2(i, 2, seed + 101) * size;
    const angle = hash2(i, 3, seed + 101) * Math.PI * 2;
    const len = 6 + hash2(i, 4, seed + 101) * 18;
    const isLight = hash2(i, 5, seed + 101) > 0.5;

    ctx.strokeStyle = isLight
      ? 'rgba(255, 253, 246, 0.14)'
      : 'rgba(24, 20, 18, 0.085)';
    ctx.lineWidth = 0.6 + hash2(i, 6, seed + 101) * 0.6;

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

  // Delicate diagonal translucent vellum creases
  for (let c = 0; c < 6; c++) {
    const sx = hash2(c, 11, seed + 203) * size;
    const sy = hash2(c, 12, seed + 203) * size;
    const ang = (hash2(c, 13, seed + 203) - 0.5) * 1.4;
    const len = 120 + hash2(c, 14, seed + 203) * 180;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;

    const grad = ctx.createLinearGradient(
      sx,
      sy,
      sx - Math.sin(ang) * 14,
      sy + Math.cos(ang) * 14
    );
    grad.addColorStop(0, 'rgba(20, 18, 16, 0)');
    grad.addColorStop(0.45, 'rgba(20, 18, 16, 0.055)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.095)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.strokeStyle = grad;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  ctx.restore();
  return canvas;
}

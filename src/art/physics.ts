/**
 * Elastic spring-damper physics engine for irregular triangle mesh vertices.
 * Uses numeric packed coordinate keys per fractal level to eliminate GC overhead
 * and automatically prunes settled vertices for constant 60 FPS performance.
 */

export interface SpringNode {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
}

const COORD_OFFSET = 1048576; // 2^20
const COORD_STRIDE = 2097152; // 2^21

function packKey(hx: number, hy: number): number {
  return (hx + COORD_OFFSET) * COORD_STRIDE + (hy + COORD_OFFSET);
}

export class MeshPhysics {
  private levels = new Map<number, Map<number, SpringNode>>();

  // Underdamped harmonic spring constants for lush, expressive elastic stretch & rebound
  private readonly stiffness = 50;
  private readonly damping = 3.9;
  private readonly maxDisp = 0.96; // up to nearly a full cell of dramatic elastic stretch

  public clear(): void {
    this.levels.clear();
  }

  public isIdle(): boolean {
    return this.levels.size === 0;
  }

  public pruneDistantLevels(minLevel: number, maxLevel: number): void {
    for (const lvl of this.levels.keys()) {
      if (lvl < minLevel || lvl > maxLevel) {
        this.levels.delete(lvl);
      }
    }
  }

  public hasLevel(level: number): boolean {
    const levelMap = this.levels.get(level);
    return levelMap !== undefined && levelMap.size > 0;
  }

  public getLevelMap(level: number): Map<number, SpringNode> | undefined {
    const levelMap = this.levels.get(level);
    return levelMap && levelMap.size > 0 ? levelMap : undefined;
  }

  public getDisplacement(level: number, hx: number, hy: number): SpringNode | undefined {
    const levelMap = this.levels.get(level);
    if (!levelMap) return undefined;
    return levelMap.get(packKey(hx, hy));
  }

  public applyImpulse(
    level: number,
    hx: number,
    hy: number,
    ivx: number,
    ivy: number
  ): void {
    let levelMap = this.levels.get(level);
    if (!levelMap) {
      levelMap = new Map<number, SpringNode>();
      this.levels.set(level, levelMap);
    }

    const key = packKey(hx, hy);
    let node = levelMap.get(key);
    if (!node) {
      node = { dx: 0, dy: 0, vx: 0, vy: 0 };
      levelMap.set(key, node);
    }

    node.vx += ivx;
    node.vy += ivy;

    // Cap peak velocity while allowing vivid sweeping elastic deformation
    const maxVel = 15.0;
    const speedSq = node.vx * node.vx + node.vy * node.vy;
    if (speedSq > maxVel * maxVel) {
      const s = maxVel / Math.sqrt(speedSq);
      node.vx *= s;
      node.vy *= s;
    }
  }

  public step(dt: number, reducedMotion: boolean): void {
    const clampedDt = Math.min(dt, 0.033);
    const k = reducedMotion ? 110 : this.stiffness;
    const c = reducedMotion ? 16 : this.damping;

    for (const [lvl, levelMap] of this.levels.entries()) {
      for (const [key, node] of levelMap.entries()) {
        const ax = -k * node.dx - c * node.vx;
        const ay = -k * node.dy - c * node.vy;

        node.vx += ax * clampedDt;
        node.vy += ay * clampedDt;
        node.dx += node.vx * clampedDt;
        node.dy += node.vy * clampedDt;

        // Soft elastic stretch limit
        const distSq = node.dx * node.dx + node.dy * node.dy;
        if (distSq > this.maxDisp * this.maxDisp) {
          const s = this.maxDisp / Math.sqrt(distSq);
          node.dx *= s;
          node.dy *= s;
          node.vx *= 0.65;
          node.vy *= 0.65;
        }

        // Release settled nodes cleanly
        if (
          distSq < 1e-6 &&
          node.vx * node.vx + node.vy * node.vy < 1e-5
        ) {
          levelMap.delete(key);
        }
      }

      if (levelMap.size === 0) {
        this.levels.delete(lvl);
      }
    }
  }
}

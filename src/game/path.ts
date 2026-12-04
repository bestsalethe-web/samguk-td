import type { Pt } from '../types';

export class PathLine {
  readonly pts: Pt[];
  readonly cum: number[] = [0];
  readonly length: number;

  constructor(pts: Pt[]) {
    this.pts = pts;
    for (let i = 1; i < pts.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  pointAt(d: number): Pt {
    if (d <= 0) return { ...this.pts[0] };
    if (d >= this.length) return { ...this.pts[this.pts.length - 1] };
    let i = 1;
    while (this.cum[i] < d) i++;
    const t = (d - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1]);
    const a = this.pts[i - 1], b = this.pts[i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** 점에서 가장 가까운 경로 위 지점과 그 거리 */
  nearest(p: Pt): { pt: Pt; dist: number; d: number } {
    let best = { pt: this.pts[0], dist: Infinity, d: 0 };
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
      const q = { x: a.x + dx * t, y: a.y + dy * t };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best.dist) best = { pt: q, dist: d, d: this.cum[i - 1] + Math.hypot(dx, dy) * t };
    }
    return best;
  }
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const rand = (min: number, max: number) => min + Math.random() * (max - min);

// 사기 게이지(기획안 3-5): 웨이브(부대) 단위 공유 게이지 0~100
import Phaser from 'phaser';
import type { MoraleGrade, MoraleRules } from '../types';
import type { Enemy } from './entities';
import { FONT } from './entities';
import { tl } from '../i18n';

export type MoraleStage = 0 | 1 | 2 | 3; // 정상 · 동요 · 혼란 · 붕괴
export const STAGE_NAME = [tl('정상'), tl('동요'), tl('혼란'), tl('붕괴')] as const;
const STAGE_COLOR = [0x6fbf5a, 0xe0c04a, 0xe08a3a, 0xd9443a];
const STAGE_CSS = ['#9fe07a', '#ffd95a', '#ffaa55', '#ff6a5a'];

export class WaveMorale {
  readonly wave: number; // 0부터
  value: number;
  stage: MoraleStage = 0;
  collapsed = false;
  roarLoss = 0;
  min: number;
  confuseT = 0;
  routed = 0; // 도주한 유닛 수
  escaped = 0; // 도주 후 맵 밖 이탈
  routGold = 0; // 도주 적 처치·이탈 금 + 붕괴 보너스
  events: string[] = [];
  constructor(wave: number, start: number) {
    this.wave = wave;
    this.value = start;
    this.min = start;
  }
}

export interface MoraleCtx {
  scene: Phaser.Scene;
  rules: MoraleRules;
  enemies(): Enemy[];
  now(): number;
  gold(n: number): void;
  float(x: number, y: number, s: string, color: string): void;
}

export function gradeOf(e: Enemy): MoraleGrade {
  return e.def.morale ?? '하';
}

export class MoraleSystem {
  waves: WaveMorale[] = [];
  private ctx: MoraleCtx;
  private bars: { bg: Phaser.GameObjects.Rectangle; fill: Phaser.GameObjects.Rectangle; text: Phaser.GameObjects.Text; marks: Phaser.GameObjects.Rectangle[] }[] = [];

  constructor(ctx: MoraleCtx) {
    this.ctx = ctx;
  }

  get r() {
    return this.ctx.rules;
  }

  ensure(wave: number): WaveMorale {
    while (this.waves.length <= wave) this.waves.push(new WaveMorale(this.waves.length, this.r.start));
    return this.waves[wave];
  }

  stageOf(v: number): MoraleStage {
    if (v <= this.r.collapse) return 3;
    if (v <= this.r.confused) return 2;
    if (v <= this.r.shaken) return 1;
    return 0;
  }

  /** 사기 변화. 상승은 regenCap(70)까지만(이미 넘으면 변화 없음) */
  /** 사기 하락량 배율(장비 주전기 「호령의 기치」) */
  lossMult = 1;

  change(wave: number, delta: number, reason?: string) {
    const m = this.ensure(wave);
    if (delta < 0) delta *= this.lossMult;
    if (delta > 0) {
      if (m.value >= this.r.regenCap) return;
      m.value = Math.min(this.r.regenCap, m.value + delta);
    } else m.value = Math.max(0, m.value + delta);
    m.min = Math.min(m.min, m.value);
    if (reason) m.events.push(`${reason} ${delta > 0 ? '+' : ''}${Math.round(delta)}`);
    if (reason && Math.abs(delta) >= 5) this.pulse(wave, delta);
    this.updateStage(m);
  }

  /** 장비 일갈: 웨이브당 누적 상한 */
  roar(wave: number) {
    const m = this.ensure(wave);
    const left = this.r.roarWaveMax - m.roarLoss;
    if (left <= 0) return;
    const d = Math.min(this.r.roar, left);
    m.roarLoss += d;
    this.change(wave, -d, tl('일갈'));
  }

  onKill(e: Enemy) {
    const g = gradeOf(e);
    if (g === '지휘관') {
      if (!e.duelKilled) this.change(e.wave, -this.r.leaderKill, tl('{0} 처치', [e.def.name]));
    } else {
      const loss = this.r.killLoss[g] ?? 0;
      if (loss) this.change(e.wave, -loss);
    }
  }

  onLeak(e: Enemy) {
    this.change(e.wave, this.r.leak, tl('진지 도달'));
  }

  private updateStage(m: WaveMorale) {
    const st = this.stageOf(m.value);
    if (st === m.stage) return;
    const worse = st > m.stage;
    m.stage = st;
    if (worse) this.announce(m);
    if (st === 3 && !m.collapsed) {
      m.collapsed = true;
      m.routGold += this.r.collapseBonus;
      this.ctx.gold(this.r.collapseBonus);
    }
  }

  // ───────── 루프 ─────────
  tick(dt: number) {
    const live = new Map<number, Enemy[]>();
    for (const e of this.ctx.enemies()) {
      if (!e.alive || e.done) continue;
      if (!live.has(e.wave)) live.set(e.wave, []);
      live.get(e.wave)!.push(e);
    }
    for (const [wave, es] of live) {
      const m = this.ensure(wave);
      // 회복: 적장 합 + 군악대(북잡이) 합(최대 regenMaxPerSec)
      let lead = 0;
      let band = 0;
      for (const e of es) {
        if (e.fleeing || !e.def.moraleRegen) continue;
        if (gradeOf(e) === '지휘관') lead += e.def.moraleRegen;
        else band += e.def.moraleRegen;
      }
      const regen = lead + Math.min(this.r.regenMaxPerSec, band);
      if (regen > 0) this.change(wave, regen * dt);

      // 단계별 효과
      const st = m.stage;
      for (const e of es) {
        const g = gradeOf(e);
        e.moraleSpeed = 1;
        e.moraleAtk = 1;
        if (g === '면역' || g === '지휘관' || e.fleeing) continue;
        if (st >= 1) {
          e.moraleSpeed = 1 - this.r.shakenSpeed;
          e.moraleAtk = 1 - this.r.shakenAtk;
        }
        if (st === 3) {
          if (g === '상') e.moraleSpeed = 1 - this.r.collapseHighSpeed;
          if (!e.routRolled) {
            e.routRolled = true;
            const flee = g === '하' || (g === '중' && Math.random() < this.r.collapseMidFleeChance);
            if (flee) this.rout(e, m);
          }
        }
      }
      if (st === 2) {
        m.confuseT += dt;
        if (m.confuseT >= this.r.confuseEvery) {
          m.confuseT -= this.r.confuseEvery;
          for (const e of es) if (!e.fleeing && gradeOf(e) === '하' && Math.random() < this.r.confuseFleeChance) this.rout(e, m);
        }
      } else m.confuseT = 0;
    }
    this.drawBars(live);
  }

  private rout(e: Enemy, m: WaveMorale) {
    e.startFlee();
    m.routed++;
  }

  /** 도주 중 처치·이탈 금 배율 */
  goldFor(e: Enemy, escaped: boolean): number {
    if (!e.fleeing) return e.def.gold;
    const m = this.ensure(e.wave);
    const g = Math.round(e.def.gold * (escaped ? this.r.fleeGoldEscaped : this.r.fleeGoldKilled));
    m.routGold += g;
    if (escaped) m.escaped++;
    return g;
  }

  // ───────── 표시 ─────────
  /** 단계 하락 연출: 화면 중앙 큰 문구. 붕괴는 흔들림 + 붉은 섬광 + 도주 깃발 */
  private announce(m: WaveMorale) {
    const sc = this.ctx.scene;
    const st = m.stage;
    const big = st === 3;
    const msg = st === 3 ? tl('W{0} 황건군 붕괴! 궤주  +{1}금', [m.wave + 1, this.r.collapseBonus]) : st === 2 ? tl('W{0} 황건군 혼란', [m.wave + 1]) : tl('W{0} 황건군 동요', [m.wave + 1]);
    const t = sc.add
      .text(640, big ? 300 : 250, msg, {
        fontFamily: FONT,
        fontSize: big ? '56px' : '36px',
        color: STAGE_CSS[st],
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: big ? 10 : 7,
      })
      .setOrigin(0.5)
      .setDepth(150)
      .setScale(big ? 2.2 : 1.6)
      .setAlpha(0);
    sc.tweens.add({ targets: t, scale: 1, alpha: 1, duration: big ? 260 : 200, ease: 'Back.Out' });
    sc.tweens.add({ targets: t, alpha: 0, y: t.y - 30, delay: big ? 2200 : 1300, duration: 500, onComplete: () => t.destroy() });
    if (big) {
      sc.cameras.main.shake(450, 0.012);
      sc.cameras.main.flash(260, 200, 40, 30);
      // 붉은 띠
      const band = sc.add.rectangle(640, 300, 1280, 96, 0x000000, 0.55).setDepth(149).setAlpha(0);
      sc.tweens.add({ targets: band, alpha: 1, duration: 200, yoyo: true, hold: 2000, onComplete: () => band.destroy() });
    }
  }

  /** 큰 변화(±5 이상) 시 해당 바 번쩍임 */
  private pulse(wave: number, delta: number) {
    const idx = this.shown.indexOf(wave);
    const b = idx >= 0 ? this.bars[idx] : null;
    if (!b) return;
    const c = this.ctx.scene.add.rectangle(b.bg.x + b.bg.width / 2, b.bg.y, b.bg.width + 8, b.bg.height + 8, delta < 0 ? 0xffffff : 0xff4040, 0.6).setDepth(95);
    this.ctx.scene.tweens.add({ targets: c, alpha: 0, duration: 500, onComplete: () => c.destroy() });
    this.ctx.float(b.bg.x + b.bg.width / 2, b.bg.y + 28, `${delta > 0 ? '+' : ''}${Math.round(delta)}`, delta < 0 ? '#ffffff' : '#ff7070');
  }

  private shown: number[] = [];

  /** 상단 바 가운데(지도 밖): 적이 남은 웨이브별 사기 게이지(최대 3개) */
  private drawBars(live: Map<number, Enemy[]>) {
    const waves = [...live.keys()].sort((a, b) => a - b).slice(-3);
    this.shown = waves;
    const sc = this.ctx.scene;
    const AREA_X0 = 492;
    const AREA_W = 396;
    const GAP = 12;
    const n = Math.max(1, waves.length);
    const BW = Math.min(220, (AREA_W - GAP * (n - 1)) / n);
    const BH = 9;
    while (this.bars.length < waves.length) {
      const bg = sc.add.rectangle(0, 0, BW, BH, 0x0d0b09, 0.95).setOrigin(0, 0.5).setStrokeStyle(1, 0xc9a24f, 0.8).setDepth(92);
      const fill = sc.add.rectangle(0, 0, BW, BH - 3, 0x6fbf5a).setOrigin(0, 0.5).setDepth(93);
      const text = sc.add.text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#f3e9d2', fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(93);
      const marks = [this.r.shaken, this.r.confused, this.r.collapse].map(() => sc.add.rectangle(0, 0, 1.5, BH + 4, 0xf3e9d2, 0.55).setDepth(94));
      this.bars.push({ bg, fill, text, marks });
    }
    const x0 = AREA_X0 + (AREA_W - (BW * n + GAP * (n - 1))) / 2;
    this.bars.forEach((b, i) => {
      const w = waves[i];
      const vis = w != null;
      b.bg.setVisible(vis);
      b.fill.setVisible(vis);
      b.text.setVisible(vis);
      for (const mk of b.marks) mk.setVisible(vis);
      if (!vis) return;
      const m = this.ensure(w);
      const x = x0 + i * (BW + GAP);
      const y = 31;
      b.bg.setPosition(x, y).setSize(BW, BH);
      b.fill.setPosition(x + 1.5, y).setSize(Math.max(0, (BW - 3) * (m.value / 100)), BH - 3).setFillStyle(STAGE_COLOR[m.stage]);
      b.text.setPosition(x, 15).setText(tl('W{0} 황건 사기 {1} · {2}', [w + 1, Math.ceil(m.value), STAGE_NAME[m.stage]])).setColor(STAGE_CSS[m.stage]);
      [this.r.shaken, this.r.confused, this.r.collapse].forEach((v, k) => b.marks[k].setPosition(x + 1.5 + (BW - 3) * (v / 100), y));
    });
  }
}

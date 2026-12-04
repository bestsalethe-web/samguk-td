import Phaser from 'phaser';
import { sfx } from './audio';
import type { Pt, TowerFamily } from '../types';
import { FONT } from '../ui/theme';

// 타워 공격 연출. 단계(1~3)와 숙련(0~3)이 오를수록 투사체·발사·명중 이펙트가 커지고 화려해짐.
// 톤은 영웅 스킬 이펙트(skillFx.ts)와 맞춤: 먹·인주·금 + 계열 색 광원(가산 합성).
// 밸런스(피해·판정)와 무관한 순수 표시용. 실제 시간(ms) 트윈으로 재생.
const ADD = Phaser.BlendModes.ADD;
const DEPTH_FX = 33; // 투사체(30~31) 위, 영웅 스킬(36) 아래
const DEPTH_GROUND = 7;

export const FX_COLOR: Record<TowerFamily, { main: number; hi: number; deep: number }> = {
  archer: { main: 0xe8c872, hi: 0xfff1c4, deep: 0xb23a2e }, // 금·인주
  barracks: { main: 0x9fc8ff, hi: 0xffffff, deep: 0xc9a24f }, // 강철·금
  mage: { main: 0xb48cff, hi: 0xf3e9d2, deep: 0x3fbf7a }, // 자색·한지·옥
  siege: { main: 0xff9a3c, hi: 0xffe08a, deep: 0x5a3a22 }, // 화염·흙
};

/** 연출 강도: 1단계 1.0 → 3단계 3.0, 숙련 레벨당 +0.33 (최대 4.0) */
export function fxPower(tier: number, mastery: number): number {
  return tier + mastery / 3;
}

/** 단계별 연출 배율: 2단계부터 눈에 띄게 커짐 */
const BOOST = [1, 1, 1.35, 1.7];

type Fadeable = Phaser.GameObjects.GameObject & { alpha: number };

export class TowerFx {
  private emitters = new Map<string, Phaser.GameObjects.Particles.ParticleEmitter>();
  private lastShake = 0;

  constructor(private scene: Phaser.Scene) {
    this.makeTextures();
  }

  private makeTextures() {
    const tx = this.scene.textures;
    const mk = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
      if (tx.exists(key)) return;
      const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
      draw(g);
      g.generateTexture(key, w, h);
      g.destroy();
    };
    mk('tfx_glow', 64, 64, (g) => {
      for (let i = 16; i >= 1; i--) g.fillStyle(0xffffff, 0.06 + (16 - i) * 0.004).fillCircle(32, 32, i * 2);
    });
    mk('tfx_spark', 16, 16, (g) => {
      g.fillStyle(0xffffff, 1).fillTriangle(8, 0, 10, 8, 6, 8).fillTriangle(8, 16, 10, 8, 6, 8);
      g.fillTriangle(0, 8, 8, 6, 8, 10).fillTriangle(16, 8, 8, 6, 8, 10).fillCircle(8, 8, 2.5);
    });
    mk('tfx_dot', 8, 8, (g) => {
      g.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
    });
    mk('tfx_ink', 24, 24, (g) => {
      g.fillStyle(0xffffff, 1).fillCircle(12, 12, 7).fillCircle(7, 10, 4).fillCircle(17, 14, 4).fillCircle(13, 6, 3).fillCircle(10, 18, 3);
    });
    mk('tfx_rock', 10, 10, (g) => {
      g.fillStyle(0xffffff, 1).fillTriangle(1, 7, 4, 1, 9, 4).fillTriangle(1, 7, 9, 4, 7, 9);
    });
    mk('tfx_flame', 20, 20, (g) => {
      for (let i = 10; i >= 1; i--) g.fillStyle(0xffffff, 0.1 + (10 - i) * 0.09).fillCircle(10, 10, i);
    });
  }

  /** 공유 파티클 방출기(대량 발사에도 객체 수 고정) */
  private em(key: string, tex: string, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth = DEPTH_FX) {
    let e = this.emitters.get(key);
    if (!e) {
      e = this.scene.add.particles(0, 0, tex, { ...cfg, emitting: false }).setDepth(depth);
      this.emitters.set(key, e);
    }
    return e;
  }

  private emit(key: string, tex: string, p: Pt, n: number, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth = DEPTH_FX) {
    if (n <= 0) return;
    this.em(key, tex, cfg, depth).emitParticleAt(p.x, p.y, Math.round(n));
  }

  private fade(obj: Fadeable, ms: number, extra: object = {}) {
    this.scene.tweens.add({ targets: obj, alpha: 0, duration: ms, ease: 'Quad.easeIn', ...extra, onComplete: () => obj.destroy() });
  }

  /** 광원: 밝은 한지 바탕에서도 보이도록 일반 합성 색층 + 가산 광층 2겹 */
  private glow(p: Pt, color: number, size: number, ms: number, depth = DEPTH_FX, alpha = 1) {
    const base = this.scene.add.image(p.x, p.y, 'tfx_glow').setTint(color).setDepth(depth).setScale((size / 64) * 0.3).setAlpha(alpha * 0.55);
    this.fade(base, ms, { scale: (size / 64) * 0.8 });
    const im = this.scene.add.image(p.x, p.y, 'tfx_glow').setTint(color).setBlendMode(ADD).setDepth(depth).setScale((size / 64) * 0.35).setAlpha(alpha);
    this.fade(im, ms, { scale: size / 64 });
  }

  private ring(p: Pt, color: number, r: number, width: number, ms: number, depth = DEPTH_FX, fill = 0) {
    const g = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(depth);
    if (fill > 0) g.fillStyle(color, fill).fillCircle(0, 0, r);
    g.lineStyle(width, color, 1).strokeCircle(0, 0, r);
    g.setScale(0.25);
    this.fade(g, ms, { scale: 1 });
  }

  // ───────── 투사체 모양 ─────────
  /** 화살/노/부적 구슬 그래픽. 오른쪽(+x)을 향하도록 그림 */
  buildProjectile(family: TowerFamily, power: number, pierce: boolean): { parts: Phaser.GameObjects.GameObject[]; spin?: Phaser.GameObjects.Container } {
    const sc = this.scene;
    const tier = Math.min(3, Math.floor(power));
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (family === 'mage') {
      const col = FX_COLOR.mage;
      const glowSize = (26 + tier * 12 + (power - tier) * 12) * BOOST[tier];
      parts.push(sc.add.image(0, 0, 'tfx_glow').setTint(tier >= 3 ? 0x9a7bff : col.main).setBlendMode(ADD).setScale(glowSize / 64));
      if (tier >= 3) parts.push(sc.add.circle(0, 0, 9).setStrokeStyle(2, col.deep, 0.9));
      parts.push(sc.add.circle(0, 0, 3 + tier * 1.4, 0xf6efff).setStrokeStyle(2, col.main, 1));
      if (tier >= 2) {
        // 부적(한지 + 인주 획)이 구슬 주위를 돈다
        const spin = sc.add.container(0, 0);
        const n = tier >= 3 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          const tal = sc.add.container(Math.cos(a) * 13, Math.sin(a) * 13, [
            sc.add.rectangle(0, 0, 7, 11, 0xf3e9d2).setStrokeStyle(1, 0x1b1713, 0.6),
            sc.add.rectangle(0, -1, 2, 7, 0xb23a2e),
          ]);
          tal.setRotation(a);
          spin.add(tal);
        }
        parts.push(spin);
        return { parts, spin };
      }
      return { parts };
    }
    // 궁병: 빛 없이 실제 화살 모양(살대·촉·깃). 단계마다 길고 굵어지고, 3단계는 노(弩) 살(금 깃).
    // 관통 발만 인주색 꼬리 광채로 구분
    const col = FX_COLOR.archer;
    const len = [0, 22, 26, 30][tier];
    const shaft = [0, 0x7a5a36, 0x8a6a42, 0x5a3a22][tier];
    if (pierce) parts.push(sc.add.image(-len * 0.4, 0, 'tfx_glow').setTint(col.deep).setBlendMode(ADD).setScale(46 / 64, 18 / 64).setAlpha(0.9));
    const g = sc.add.graphics();
    const tail = -len * 0.6;
    const head = len * 0.4;
    // 먹 윤곽(밝은 바닥에서도 보이게) → 살대
    g.lineStyle(tier >= 2 ? 4.5 : 4, 0x1b1713, 0.55).lineBetween(tail, 0, head, 0);
    g.lineStyle(tier >= 2 ? 2.4 : 2, shaft, 1).lineBetween(tail, 0, head, 0);
    // 촉: 쇠 삼각(3단계 더 크고 흰 날)
    const tip = tier >= 3 ? 8 : tier >= 2 ? 7 : 6;
    g.fillStyle(0x1b1713, 0.7).fillTriangle(head + tip + 1, 0, head - 1, -tip * 0.55 - 1, head - 1, tip * 0.55 + 1);
    g.fillStyle(tier >= 3 ? 0xf6f2e6 : 0xc8c0b0, 1).fillTriangle(head + tip, 0, head, -tip * 0.55, head, tip * 0.55);
    // 깃: 1단 흰 깃, 2단 인주 깃, 3단 금 깃(2겹)
    const fl = [0, 0xe8e2c8, 0xb23a2e, 0xe8c872][tier];
    const fw = tier >= 3 ? 5 : 4;
    g.fillStyle(fl, 1).fillTriangle(tail + 7, 0, tail - 1, -fw, tail + 2, 0).fillTriangle(tail + 7, 0, tail - 1, fw, tail + 2, 0);
    if (tier >= 3) g.fillStyle(0xb23a2e, 1).fillTriangle(tail + 11, 0, tail + 4, -fw + 1, tail + 6, 0).fillTriangle(tail + 11, 0, tail + 4, fw - 1, tail + 6, 0);
    parts.push(g);
    return { parts };
  }

  /** 비행 중 꼬리(거리 기준 호출) */
  trail(family: TowerFamily, power: number, p: Pt, pierce: boolean) {
    const tier = Math.floor(power);
    const extra = power - tier; // 숙련분
    if (family === 'mage') {
      this.emit('mage_trail', 'tfx_dot', p, tier >= 3 ? 2 : 1, {
        lifespan: 260 + tier * 120,
        speed: { min: 4, max: 18 },
        scale: { start: 0.5 + tier * 0.25, end: 0 },
        alpha: { start: 0.85, end: 0 },
        tint: [0xb48cff, 0xf3e9d2, 0x3fbf7a],
        blendMode: ADD,
      });
      if (tier >= 3 && extra > 0) this.emit('mage_trail_gold', 'tfx_spark', p, 1, { lifespan: 380, speed: { min: 10, max: 30 }, scale: { start: 0.6, end: 0 }, tint: 0xe8c872, blendMode: ADD });
      return;
    }
    if (family === 'archer') {
      // 화살 꼬리: 빛 대신 옅은 바람 줄(일반 합성). 관통 발만 인주색 불티
      this.emit('arrow_trail', 'tfx_dot', p, 1, {
        lifespan: 110 + tier * 40,
        speed: 0,
        scale: { start: 0.22 + tier * 0.05, end: 0 },
        alpha: { start: 0.55, end: 0 },
        tint: 0xf3e9d2,
      }, 29);
      if (pierce) this.emit('arrow_trail_pierce', 'tfx_dot', p, 1, { lifespan: 260, speed: 0, scale: { start: 0.8, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xd4503f, 0xffe08a], blendMode: ADD });
      else if (extra > 0 && tier >= 3) this.emit('arrow_trail_gold', 'tfx_dot', p, 1, { lifespan: 200, speed: 0, scale: { start: 0.35, end: 0 }, alpha: { start: 0.7, end: 0 }, tint: 0xe8c872 }, 29);
      return;
    }
    if (family === 'siege') {
      if (tier >= 3) {
        this.emit('shell_fire', 'tfx_flame', p, 1 + Math.round(extra * 2), {
          lifespan: 380,
          speed: { min: 8, max: 30 },
          scale: { start: 0.9, end: 0.1 },
          alpha: { start: 0.9, end: 0 },
          tint: [0xffe08a, 0xff9a3c, 0xd4503f],
          blendMode: ADD,
        });
      }
      if (tier >= 2) this.emit('shell_dust', 'tfx_dot', p, 1, { lifespan: 420, speed: { min: 2, max: 10 }, scale: { start: 0.7, end: 0.2 }, alpha: { start: 0.45, end: 0 }, tint: 0x6b5a48 }, 30);
    }
  }

  // ───────── 발사 ─────────
  muzzle(family: TowerFamily, power: number, p: Pt, aimTo: Pt) {
    const tier = Math.floor(power);
    const extra = power - tier;
    const B = BOOST[tier] ?? 1;
    const col = FX_COLOR[family];
    const a = Math.atan2(aimTo.y - p.y, aimTo.x - p.x);
    const deg = (a * 180) / Math.PI;
    if (family === 'archer') sfx(this.scene, tier >= 3 ? 'arrow_shot_3' : 'arrow_shot', { vol: 0.85 + tier * 0.1 });
    else if (family === 'mage') sfx(this.scene, tier >= 3 ? 'mage_cast_3' : 'mage_cast', { vol: 0.85 + tier * 0.1 });
    else if (family === 'siege') sfx(this.scene, 'siege_launch', { vol: 0.85 + tier * 0.1 });
    if (family === 'archer') {
      // 활시위 튕김: 활 모양 호 + 시위가 앞으로 튕기는 선(빛 번짐 없음). 3단계는 노 발사 반동 먼지
      const g = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(DEPTH_FX).setRotation(a);
      const bw = 9 + tier * 2;
      g.lineStyle(4, 0x1b1713, 0.5).beginPath().arc(-4, 0, bw, -1.1, 1.1).strokePath();
      g.lineStyle(2.2, tier >= 3 ? 0xe8c872 : 0x8a6a42, 1).beginPath().arc(-4, 0, bw, -1.1, 1.1).strokePath();
      const sx = -4 + bw * Math.cos(1.1);
      const sy = bw * Math.sin(1.1);
      g.lineStyle(1.2, 0xf3e9d2, 0.95).lineBetween(sx, -sy, sx + 4, 0).lineBetween(sx + 4, 0, sx, sy);
      // 속도선
      g.lineStyle(1.5, 0xf3e9d2, 0.85);
      for (let i = 0; i < 1 + tier; i++) {
        const o = (i - tier / 2) * 4;
        g.lineBetween(bw - 2, o, bw + 8 + tier * 3, o);
      }
      this.fade(g, 140 + tier * 30);
      if (tier >= 3) {
        this.emit('archer_muzzle', 'tfx_dot', p, 3 + Math.round(extra * 3), {
          lifespan: 260,
          speed: { min: 20, max: 60 },
          angle: { min: deg + 150, max: deg + 210 },
          scale: { start: 0.6, end: 0.1 },
          alpha: { start: 0.5, end: 0 },
          tint: 0xc8b89a,
        });
      }
    } else if (family === 'mage') {
      this.glow(p, col.main, (30 + tier * 14) * B, 260 + tier * 70, DEPTH_FX, 0.85);
      if (tier >= 2) this.ring(p, tier >= 3 ? col.deep : col.main, (10 + tier * 5) * B, 2.5, 320);
      if (tier >= 3) {
        // 시전 법진: 건물 위에 회전하는 부적 원
        const g = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(DEPTH_FX).setBlendMode(ADD);
        const r = 20 + extra * 8;
        g.lineStyle(2, col.hi, 0.95).strokeCircle(0, 0, r);
        g.lineStyle(1.5, col.deep, 0.9).strokeCircle(0, 0, r * 0.62);
        for (let k = 0; k < 6; k++) {
          const t = (k / 6) * Math.PI * 2;
          g.fillStyle(0xe8c872, 1).fillRect(Math.cos(t) * r - 2, Math.sin(t) * r - 3, 4, 6);
        }
        g.setScale(0.4);
        this.fade(g, 460, { scale: 1.15, rotation: 1.2 });
        this.emit('mage_muzzle', 'tfx_spark', p, 3 + Math.round(extra * 4), { lifespan: 360, speed: { min: 30, max: 90 }, scale: { start: 0.5, end: 0 }, tint: [0xb48cff, 0xe8c872], blendMode: ADD });
      }
    } else if (family === 'siege') {
      this.emit('siege_puff', 'tfx_dot', p, 4 + tier * 3, {
        lifespan: 480,
        speed: { min: 20, max: 70 },
        angle: { min: 200, max: 340 },
        scale: { start: 1.1, end: 0.2 },
        alpha: { start: 0.55, end: 0 },
        tint: 0x8a7a64,
      });
      if (tier >= 2) this.glow(p, tier >= 3 ? col.main : 0xe8b070, tier >= 3 ? 80 + extra * 20 : 40, 280, DEPTH_FX, 0.85);
      if (tier >= 3) {
        this.emit('siege_muzzle_fire', 'tfx_flame', p, 5 + Math.round(extra * 5), {
          lifespan: 360,
          speed: { min: 40, max: 110 },
          angle: { min: deg - 35, max: deg + 35 },
          scale: { start: 1.0, end: 0.1 },
          alpha: { start: 0.95, end: 0 },
          tint: [0xffe08a, 0xff9a3c, 0xd4503f],
          blendMode: ADD,
        });
      }
    }
  }

  /** 건물 반동: 발사 순간 눌렸다(위아래로 찌그러짐) 튕겨 복귀. 단계가 높을수록 묵직하게 */
  recoil(img: Phaser.GameObjects.Image, baseY: number, power: number) {
    if (!img.visible) return;
    const tier = Math.floor(power);
    const sc = (img.getData('baseScale') as number | undefined) ?? img.scaleX;
    this.scene.tweens.killTweensOf(img);
    const squash = 0.025 + tier * 0.018 + (power - tier) * 0.012;
    img.y = baseY + 1.5 + power * 1.1;
    img.setScale(sc * (1 + squash * 0.6), sc * (1 - squash));
    this.scene.tweens.add({ targets: img, y: baseY, scaleX: sc, scaleY: sc, duration: 150 + tier * 30, ease: 'Back.easeOut' });
  }

  // ───────── 명중 ─────────
  hitArrow(power: number, p: Pt, pierce: boolean) {
    sfx(this.scene, 'arrow_hit');
    const tier = Math.floor(power);
    const col = FX_COLOR.archer;
    // 꽂힌 화살(잠시 남았다 사라짐) + 나무 부스러기. 빛은 관통 발에만
    const g = this.scene.add.graphics({ x: p.x + (Math.random() - 0.5) * 8, y: p.y - 6 + Math.random() * 6 }).setDepth(DEPTH_FX).setRotation(-0.9 + (Math.random() - 0.5) * 0.5);
    const L = 10 + tier * 2;
    g.lineStyle(3, 0x1b1713, 0.5).lineBetween(-L, 0, 0, 0);
    g.lineStyle(1.6, [0, 0x7a5a36, 0x8a6a42, 0x5a3a22][tier] ?? 0x7a5a36, 1).lineBetween(-L, 0, 0, 0);
    g.fillStyle([0, 0xe8e2c8, 0xb23a2e, 0xe8c872][tier] ?? 0xe8e2c8, 1).fillTriangle(-L + 5, 0, -L - 1, -3, -L + 1, 0).fillTriangle(-L + 5, 0, -L - 1, 3, -L + 1, 0);
    this.scene.tweens.add({ targets: g, alpha: 0, delay: 220 + tier * 60, duration: 220, onComplete: () => g.destroy() });
    this.emit('arrow_splinter', 'tfx_rock', p, 2 + tier, {
      lifespan: 260,
      speed: { min: 40, max: 80 + tier * 20 },
      angle: { min: 200, max: 340 },
      gravityY: 400,
      scale: { start: 0.45, end: 0.2 },
      tint: [0xc8b89a, 0x8a6a42],
    });
    if (pierce) {
      this.glow(p, col.deep, 60, 280);
      this.ring(p, 0xffe08a, 18, 3, 240);
    } else if (tier >= 3) this.ring(p, 0xf3e9d2, 10 + (power - tier) * 6, 2, 180);
  }

  hitMage(power: number, p: Pt) {
    sfx(this.scene, 'mage_hit');
    const tier = Math.floor(power);
    const extra = power - tier;
    const col = FX_COLOR.mage;
    this.glow(p, col.main, (30 + tier * 18 + extra * 20) * (BOOST[tier] ?? 1), 260 + tier * 60);
    this.ring(p, col.main, 12 + tier * 6, 2 + tier * 0.5, 280 + tier * 40, DEPTH_FX, 0.18);
    if (tier >= 2) {
      this.emit('mage_ink', 'tfx_ink', p, 3 + tier * 2, {
        lifespan: 420,
        speed: { min: 30, max: 80 },
        scale: { start: 0.45, end: 0.1 },
        alpha: { start: 0.8, end: 0 },
        tint: [0x2a1f3a, 0x5a3f8a],
      });
    }
    if (tier >= 3) {
      // 부적 진(陣): 이중 원 + 팔방 획이 돌며 사라짐
      const g = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(DEPTH_FX).setBlendMode(ADD);
      const r = 26 + extra * 10;
      g.lineStyle(2, col.deep, 1).strokeCircle(0, 0, r);
      g.lineStyle(1.5, col.hi, 0.9).strokeCircle(0, 0, r * 0.7);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        g.lineBetween(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7, Math.cos(a) * r, Math.sin(a) * r);
      }
      g.setScale(0.5);
      this.fade(g, 520, { scale: 1.1, rotation: 0.9 });
      this.emit('mage_hit_spark', 'tfx_spark', p, 6 + Math.round(extra * 6), {
        lifespan: 420,
        speed: { min: 50, max: 130 },
        scale: { start: 0.6, end: 0 },
        tint: [0xb48cff, 0xf3e9d2, 0xe8c872],
        blendMode: ADD,
      });
    }
  }

  hitSiege(power: number, p: Pt, radius: number) {
    sfx(this.scene, 'siege_boom', { vol: 0.8 + Math.floor(power) * 0.12 });
    const tier = Math.floor(power);
    const extra = power - tier;
    const col = FX_COLOR.siege;
    // 지면 그을음(오래 남음)
    const scorch = this.scene.add.ellipse(p.x, p.y + 2, radius * (0.5 + tier * 0.1), radius * (0.25 + tier * 0.05), 0x3a2a1c, 0.1 + tier * 0.05).setDepth(DEPTH_GROUND - 1);
    this.fade(scorch, 900 + tier * 500);
    // 충격파: 반경 원(판정 범위 그대로) + 단계별 겹 수
    const ringCol = [0, 0xc9a77a, 0xe8b070, col.main][tier];
    this.ring(p, ringCol, radius, 3, 380, DEPTH_GROUND, 0.22);
    if (tier >= 2) this.ring(p, 0xffffff, radius * 0.75, 2, 300, DEPTH_GROUND + 1);
    // 흙먼지·파편
    this.emit('siege_dust', 'tfx_dot', p, 6 + tier * 4, {
      lifespan: 600,
      speed: { min: 30, max: 50 + radius },
      scale: { start: 1.2, end: 0.3 },
      alpha: { start: 0.55, end: 0 },
      tint: [0x8a7a64, 0x6b5a48],
    }, DEPTH_GROUND + 2);
    this.emit('siege_rock', 'tfx_rock', p, 3 + tier * 3, {
      lifespan: 520,
      speed: { min: 80, max: 160 + tier * 30 },
      angle: { min: 200, max: 340 },
      gravityY: 500,
      rotate: { min: 0, max: 360 },
      scale: { start: 0.9, end: 0.6 },
      tint: [0x5a4a3a, 0x7a6a58],
    });
    if (tier >= 3) {
      this.glow(p, col.main, radius * 2.4 + extra * 30, 420);
      this.emit('siege_fire', 'tfx_flame', p, 10 + Math.round(extra * 12), {
        lifespan: 520,
        speed: { min: 30, max: 90 + extra * 40 },
        scale: { start: 1.3, end: 0.1 },
        alpha: { start: 0.95, end: 0 },
        tint: [0xffe08a, 0xff9a3c, 0xd4503f],
        blendMode: ADD,
      });
      // 화면 흔들림은 0.6초에 한 번만(다수 공성 동시 착탄 시 과도하지 않게)
      const now = this.scene.time.now;
      if (now - this.lastShake > 600) {
        this.lastShake = now;
        this.scene.cameras.main.shake(90, 0.0025 + extra * 0.0015);
      }
    } else if (tier >= 2) this.glow(p, 0xe8b070, radius * 1.8, 300, DEPTH_FX, 0.75);
  }

  /** 병영 병사 타격: 1단 흰 베기 → 2단 불꽃 → 3단 금빛 창 찌르기 */
  hitMelee(power: number, from: Pt, to: Pt) {
    sfx(this.scene, 'melee_hit');
    const tier = Math.floor(power);
    const extra = power - tier;
    const mid = { x: from.x * 0.3 + to.x * 0.7, y: from.y * 0.3 + to.y * 0.7 - 6 };
    const a = Math.atan2(to.y - from.y, to.x - from.x);
    const g = this.scene.add.graphics({ x: mid.x, y: mid.y }).setDepth(DEPTH_FX).setRotation(a);
    if (tier >= 3) {
      // 창병: 금빛 창 찌르기 + 인주 술 잔선 + 끝 섬광
      g.lineStyle(7, 0x1b1713, 0.35).lineBetween(-22, 0, 20, 0);
      g.setBlendMode(ADD);
      g.lineStyle(5, 0xe8c872, 1).lineBetween(-22, 0, 18, 0);
      g.lineStyle(2, 0xffffff, 1).lineBetween(-14, 0, 18, 0);
      g.fillStyle(0xffffff, 1).fillTriangle(28, 0, 16, -6, 16, 6);
      g.lineStyle(2.5, 0xd4503f, 0.95).lineBetween(-18, -5, 8, -5).lineBetween(-18, 5, 8, 5);
      if (extra > 0) g.lineStyle(1.5, 0xffe08a, 0.9).lineBetween(-24, -9, 4, -9).lineBetween(-24, 9, 4, 9);
      g.setScale(0.5, 0.8);
      this.fade(g, 260, { scaleX: 1.25, scaleY: 1 });
      this.glow(to, 0xe8c872, 46 + extra * 24, 240, DEPTH_FX, 0.85);
      this.ring({ x: to.x, y: to.y - 6 }, extra >= 1 ? 0xd4503f : 0xe8c872, 16 + extra * 6, 2.5, 260);
      this.emit('melee_spark3', 'tfx_spark', { x: to.x, y: to.y - 6 }, 6 + Math.round(extra * 6), {
        lifespan: 300,
        speed: { min: 70, max: 160 },
        scale: { start: 0.65, end: 0 },
        tint: [0xe8c872, 0xffffff, 0xd4503f],
        blendMode: ADD,
      });
      return;
    }
    if (tier >= 2) {
      // 정규병: 강철빛 이중 베기 + 불꽃
      g.lineStyle(5, 0x1b1713, 0.3).beginPath();
      g.arc(0, 0, 15, -1.2, 1.2);
      g.strokePath();
      g.setBlendMode(ADD);
      g.lineStyle(3.5, 0x9fc8ff, 1).beginPath();
      g.arc(0, 0, 15, -1.2, 1.2);
      g.strokePath();
      g.lineStyle(2, 0xffffff, 1).beginPath();
      g.arc(0, 0, 10, -1.0, 1.0);
      g.strokePath();
      g.setScale(0.6);
      this.fade(g, 230, { scale: 1.2 });
      this.glow(to, 0x9fc8ff, 30 + extra * 16, 200, DEPTH_FX, 0.7);
      this.emit('melee_spark', 'tfx_spark', { x: to.x, y: to.y - 6 }, 3 + Math.round(extra * 3), {
        lifespan: 240,
        speed: { min: 50, max: 120 },
        scale: { start: 0.5, end: 0 },
        tint: [0xffffff, 0x9fc8ff],
        blendMode: ADD,
      });
      return;
    }
    // 의용병: 짧은 흰 베기 + 흙먼지
    g.lineStyle(4, 0x1b1713, 0.25).beginPath();
    g.arc(0, 0, 10, -1.0, 1.0);
    g.strokePath();
    g.lineStyle(2.5, 0xffffff, 0.95).beginPath();
    g.arc(0, 0, 10, -1.0, 1.0);
    g.strokePath();
    g.setScale(0.6);
    this.fade(g, 180, { scale: 1.1 });
    this.emit('melee_dust', 'tfx_dot', { x: to.x, y: to.y + 4 }, 2, { lifespan: 300, speed: { min: 15, max: 40 }, angle: { min: 200, max: 340 }, scale: { start: 0.7, end: 0.2 }, alpha: { start: 0.45, end: 0 }, tint: 0x8a7a64 });
  }

  // ───────── 강화 ─────────
  /** 업그레이드·숙련 구매 시 광주(光柱) + 상승 불꽃 + 도장 한 글자 */
  upgrade(family: TowerFamily, base: Pt, top: Pt, label: string, mastery: boolean) {
    sfx(this.scene, 'tower_upgrade', { rate: mastery ? 1.12 : 1 });
    const col = FX_COLOR[family];
    const tint = mastery ? 0xe8c872 : col.main;
    const pillar = this.scene.add.image(base.x, (base.y + top.y) / 2, 'tfx_glow').setTint(tint).setBlendMode(ADD).setDepth(DEPTH_FX).setScale(0.6, 0.3);
    this.scene.tweens.add({ targets: pillar, scaleY: Math.max(1.6, (base.y - top.y) / 32), duration: 200, ease: 'Quad.easeOut' });
    this.fade(pillar, 700, { delay: 0, scaleX: 1.2 });
    this.ring({ x: base.x, y: base.y }, tint, 46, 3, 520, DEPTH_GROUND, 0.2);
    this.emit('upg_spark', 'tfx_spark', { x: base.x, y: base.y - 6 }, 18, {
      lifespan: 800,
      speedY: { min: -170, max: -60 },
      speedX: { min: -45, max: 45 },
      scale: { start: 0.8, end: 0 },
      tint: [tint, 0xffffff, 0xe8c872],
      blendMode: ADD,
    });
    // 인주 도장
    const size = 30;
    const p = { x: top.x + 30, y: top.y + 4 };
    const box = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(DEPTH_FX + 2);
    box.fillStyle(0xb23a2e, 0.95).fillRoundedRect(-size / 2, -size / 2, size, size, 4);
    box.lineStyle(2, 0xf3e9d2, 0.9).strokeRoundedRect(-size / 2 + 3, -size / 2 + 3, size - 6, size - 6, 3);
    const t = this.scene.add.text(p.x, p.y, label, { fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#f3e9d2' }).setOrigin(0.5).setDepth(DEPTH_FX + 3);
    for (const o of [box, t]) {
      o.setScale(2).setAlpha(0);
      this.scene.tweens.add({ targets: o, scale: 1, alpha: 1, duration: 150, ease: 'Back.easeOut' });
      this.fade(o, 450, { delay: 700, y: o.y - 12 });
    }
  }

  /** 상시 기운: 2단계는 은은한 계열 색 테, 3단계는 맥동 광채 + 퍼지는 물결. 숙련이 오를수록 밝고 빠르게 */
  aura(container: Phaser.GameObjects.Container, family: TowerFamily, footY: number, tier: number, mastery: number, prev: Phaser.GameObjects.Container | null): Phaser.GameObjects.Container | null {
    if (prev) {
      this.scene.tweens.killTweensOf(prev.list);
      this.scene.tweens.killTweensOf(prev);
      prev.destroy();
    }
    if (tier < 2) return null;
    const sc = this.scene;
    const col = FX_COLOR[family].main;
    const gold = 0xe8c872;
    if (tier === 2) {
      const c2 = sc.add.container(0, footY - 4, [
        sc.add.ellipse(0, 0, 84, 26, col, 0.14),
        sc.add.ellipse(0, 0, 80, 23).setStrokeStyle(1.5, col, 0.55 + mastery * 0.1),
      ]);
      container.addAt(c2, 0);
      return c2;
    }
    const w = 100 + mastery * 6;
    const h = 32 + mastery * 2;
    const parts: Phaser.GameObjects.GameObject[] = [];
    // 바닥 색 번짐(일반 합성) + 금테 타원 + 가산 광채 + 바깥으로 퍼지는 물결
    parts.push(sc.add.ellipse(0, 0, w, h, col, 0.3));
    const rim = sc.add.ellipse(0, 0, w - 6, h - 4).setStrokeStyle(2.5, mastery >= 3 ? gold : col, 0.95);
    parts.push(rim);
    const shine = sc.add.image(0, -2, 'tfx_glow').setTint(mastery >= 3 ? gold : col).setBlendMode(ADD).setScale(w / 50, h / 40).setAlpha(0.4);
    parts.push(shine);
    const wave = sc.add.ellipse(0, 0, w - 6, h - 4).setStrokeStyle(2, mastery > 0 ? gold : col, 0.8);
    parts.push(wave);
    const c = sc.add.container(0, footY - 4, parts);
    container.addAt(c, 0);
    const period = 1100 - mastery * 180;
    sc.tweens.add({ targets: [rim, shine], alpha: { from: 0.4, to: 0.8 + mastery * 0.07 }, duration: period, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    sc.tweens.add({ targets: rim, scaleX: 1.06, scaleY: 1.1, duration: period, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    sc.tweens.add({ targets: wave, scaleX: { from: 1, to: 1.45 }, scaleY: { from: 1, to: 1.6 }, alpha: { from: 0.8, to: 0 }, duration: period * 1.6, repeat: -1, ease: 'Quad.easeOut' });
    return c;
  }

  /** 숙련 3레벨 상시 불티: 건물 주위로 금빛 불티가 피어오름(타워당 짧은 간격 호출) */
  ember(base: Pt, family: TowerFamily) {
    this.emit('aura_ember', 'tfx_spark', { x: base.x + (Math.random() - 0.5) * 60, y: base.y - 6 }, 1, {
      lifespan: 1000,
      speedY: { min: -60, max: -30 },
      speedX: { min: -8, max: 8 },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 0.9, end: 0 },
      tint: [0xe8c872, FX_COLOR[family].main],
      blendMode: ADD,
    }, DEPTH_GROUND + 3);
  }
}

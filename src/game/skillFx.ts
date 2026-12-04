import Phaser from 'phaser';
import { sfx } from './audio';
import type { Pt } from '../types';
import { FONT } from './entities';

// 영웅 스킬 이펙트 v3. 수묵 담채 톤(먹·인주 #B23A2E·금) + 가산 합성 광원·파티클·잔상.
// 게임 배속과 무관하게 실제 시간(ms)으로 재생. 각 이펙트는 개별 객체라 연속 시전해도 잘리지 않음.
// 주의: GameScene.toast()가 scene.time 이벤트를 비우므로 지연·정리는 모두 트윈으로 처리.
const DEPTH = 36;
const GROUND = 17; // 타워(10) 위, 적(20)·영웅(22) 아래
const ADD = Phaser.BlendModes.ADD;

const C = {
  ink: 0x1b1a17,
  seal: 0xb23a2e, // 인주
  gold: 0xf2c14e,
  paper: 0xf3ead2,
  jade: 0x3fbf7a,
  azure: 0x5a7ff0,
  peach: 0xf6a5b8,
  white: 0xffffff,
};

type Fadeable = Phaser.GameObjects.GameObject & { alpha: number };

export class SkillFx {
  constructor(private scene: Phaser.Scene) {
    this.makeTextures();
  }

  // ───────── 공용 도구 ─────────
  private makeTextures() {
    const tx = this.scene.textures;
    const mk = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
      if (tx.exists(key)) return;
      const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
      draw(g);
      g.generateTexture(key, w, h);
      g.destroy();
    };
    // 부드러운 광원(중심 밝고 가장자리 투명)
    mk('fx_glow', 64, 64, (g) => {
      for (let i = 16; i >= 1; i--) g.fillStyle(0xffffff, 0.06 + (16 - i) * 0.004).fillCircle(32, 32, i * 2);
    });
    // 불꽃(4각 별)
    mk('fx_spark', 16, 16, (g) => {
      g.fillStyle(0xffffff, 1).fillTriangle(8, 0, 10, 8, 6, 8).fillTriangle(8, 16, 10, 8, 6, 8);
      g.fillTriangle(0, 8, 8, 6, 8, 10).fillTriangle(16, 8, 8, 6, 8, 10).fillCircle(8, 8, 2.5);
    });
    // 먹물 방울(불규칙 원 겹침)
    mk('fx_ink', 24, 24, (g) => {
      g.fillStyle(0xffffff, 1).fillCircle(12, 12, 7).fillCircle(7, 10, 4).fillCircle(17, 14, 4).fillCircle(13, 6, 3).fillCircle(10, 18, 3);
    });
    // 복숭아꽃잎(도원)
    mk('fx_petal', 14, 10, (g) => {
      g.fillStyle(0xffffff, 1).fillEllipse(7, 5, 13, 8);
    });
    // 속도선
    mk('fx_streak', 40, 6, (g) => {
      for (let i = 0; i < 20; i++) g.fillStyle(0xffffff, (i + 1) / 20).fillRect(i * 2, 1, 2, 4);
    });
  }

  private g(p: Pt, depth = DEPTH): Phaser.GameObjects.Graphics {
    return this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(depth);
  }

  private fade(obj: Fadeable, ms: number, extra: object = {}) {
    this.scene.tweens.add({ targets: obj, alpha: 0, duration: ms, ease: 'Quad.easeIn', ...extra, onComplete: () => obj.destroy() });
  }

  /** 가산 광원 한 방(번쩍임) */
  private flash(p: Pt, color: number, size: number, ms = 450, depth = DEPTH, delay = 0) {
    const im = this.scene.add.image(p.x, p.y, 'fx_glow').setTint(color).setBlendMode(ADD).setDepth(depth).setScale(size / 64 * 0.4).setAlpha(delay ? 0 : 1);
    if (delay) this.scene.tweens.add({ targets: im, alpha: 1, duration: 60, delay });
    this.fade(im, ms, { scale: size / 64, delay });
  }

  /** 파티클 1회 분출 후 자동 정리 */
  private burst(p: Pt, key: string, count: number, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth = DEPTH, delay = 0) {
    const life = typeof cfg.lifespan === 'number' ? cfg.lifespan : 900;
    const run = () => {
      const em = this.scene.add.particles(p.x, p.y, key, { ...cfg, emitting: false }).setDepth(depth);
      em.explode(count);
      this.scene.tweens.addCounter({ from: 0, to: 1, duration: life + 100, onComplete: () => em.destroy() });
    };
    if (delay) this.scene.tweens.addCounter({ from: 0, to: 1, duration: delay, onComplete: run });
    else run();
  }

  /** 화면 흔들림 + 은은한 색 섬광 */
  private impact(shakeMs: number, intensity: number, color?: number) {
    const cam = this.scene.cameras.main;
    cam.shake(shakeMs, intensity);
    if (color != null) cam.flash(120, (color >> 16) & 255, (color >> 8) & 255, color & 255, false);
  }

  /** 붓글씨 한 글자 낙관(인주 도장 + 흰 글씨) */
  private seal(p: Pt, ch: string, size: number, color = C.seal) {
    const box = this.g(p, DEPTH + 3);
    box.fillStyle(color, 0.92).fillRoundedRect(-size / 2, -size / 2, size, size, size * 0.12);
    box.lineStyle(3, C.paper, 0.9).strokeRoundedRect(-size / 2 + 5, -size / 2 + 5, size - 10, size - 10, size * 0.08);
    const t = this.scene.add
      .text(p.x, p.y, ch, { fontFamily: FONT, fontSize: `${Math.round(size * 0.62)}px`, fontStyle: 'bold', color: '#f3ead2' })
      .setOrigin(0.5)
      .setDepth(DEPTH + 4);
    for (const o of [box, t]) {
      o.setScale(2.2).setAlpha(0);
      this.scene.tweens.add({ targets: o, scale: 1, alpha: 1, duration: 160, ease: 'Back.easeOut' });
      this.fade(o, 500, { delay: 650, y: (o as Phaser.GameObjects.Text).y - 16 });
    }
  }

  // ───────── 시전 공통 ─────────
  /** 발밑 광륜 + 상승 불꽃 + 영웅 잔상 + 먹 붓띠 위 스킬명 */
  callout(p: Pt, name: string, color: number, sprite?: Phaser.GameObjects.Sprite | null) {
    // 발밑 광륜(지면)
    const ring = this.g(p, GROUND);
    ring.fillStyle(color, 0.4).fillEllipse(0, 10, 84, 30);
    ring.lineStyle(3, C.gold, 1).strokeEllipse(0, 10, 84, 30);
    ring.lineStyle(2, C.white, 0.9).strokeEllipse(0, 10, 60, 20);
    this.fade(ring, 800, { scale: { from: 0.5, to: 1.4 } });
    this.flash({ x: p.x, y: p.y - 20 }, color, 150, 500, GROUND);
    // 상승 불꽃
    this.burst({ x: p.x, y: p.y + 8 }, 'fx_spark', 18, {
      speedY: { min: -160, max: -60 },
      speedX: { min: -50, max: 50 },
      lifespan: 700,
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: [color, C.gold, C.white],
      blendMode: ADD,
    });
    // 잔상 2겹(영웅 실루엣이 커지며 사라짐)
    if (sprite && sprite.visible) {
      const wp = sprite.getWorldTransformMatrix();
      for (let k = 0; k < 2; k++) {
        const ghost = this.scene.add
          .sprite(wp.tx, wp.ty, sprite.texture.key, sprite.frame.name)
          .setOrigin(sprite.originX, sprite.originY)
          .setScale(sprite.scaleX)
          .setFlipX(sprite.flipX)
          .setTint(k ? C.gold : color)
          .setBlendMode(ADD)
          .setAlpha(0.75)
          .setDepth(21);
        this.fade(ghost, 420 + k * 160, { scale: sprite.scaleX * (1.25 + k * 0.2), delay: k * 80 });
      }
    }
    // 스킬명: 먹 붓띠 + 인주 테두리 글자
    const css = `#${color.toString(16).padStart(6, '0')}`;
    const t = this.scene.add
      .text(p.x, p.y - 84, name, { fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#fff6dc', stroke: css, strokeThickness: 7 })
      .setOrigin(0.5)
      .setDepth(DEPTH + 2)
      .setShadow(0, 3, '#000000', 6, true, true);
    const bw = t.width + 46;
    const band = this.g({ x: p.x, y: p.y - 84 }, DEPTH + 1);
    band.fillStyle(C.ink, 0.78);
    band.fillRoundedRect(-bw / 2, -17, bw, 34, 14);
    band.fillTriangle(-bw / 2 - 14, 4, -bw / 2 + 6, -15, -bw / 2 + 6, 15);
    band.fillTriangle(bw / 2 + 14, -4, bw / 2 - 6, -15, bw / 2 - 6, 15);
    band.fillStyle(C.seal, 1).fillRect(-bw / 2 + 4, -17, 6, 34);
    band.setScale(0.2, 1);
    t.setScale(0.5);
    this.scene.tweens.add({ targets: band, scaleX: 1, duration: 160, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: t, scale: 1, duration: 180, ease: 'Back.easeOut' });
    for (const o of [band, t]) this.fade(o as Fadeable, 600, { y: (o as Phaser.GameObjects.Text).y - 22, delay: 750 });
  }

  // ───────── 유비 ─────────
  /** 쌍고검 연격: 교차 검광 3연속 + 타격마다 불꽃·먹물, 마지막에 인주 원 */
  flurry(target: Pt) {
    sfx(this.scene, 'hero_flurry');
    for (let k = 0; k < 3; k++) {
      const delay = k * 120;
      const a = (k * 55 + 25) * (Math.PI / 180);
      const len = 46;
      const g = this.g(target).setAlpha(0).setScale(0.4).setBlendMode(ADD);
      const line = (w: number, col: number, al: number) => {
        g.lineStyle(w, col, al);
        g.lineBetween(-Math.cos(a) * len, -Math.sin(a) * len, Math.cos(a) * len, Math.sin(a) * len);
      };
      line(16, C.jade, 0.35);
      line(8, C.gold, 0.7);
      line(3, C.white, 1);
      this.scene.tweens.add({ targets: g, alpha: 1, scale: 1.2, duration: 90, delay });
      this.fade(g, 320, { delay: delay + 90, scale: 1.4 });
      this.flash(target, C.gold, 90, 260, DEPTH, delay);
      this.burst(target, 'fx_spark', 10, { speed: { min: 120, max: 260 }, lifespan: 380, scale: { start: 0.8, end: 0 }, tint: [C.white, C.gold], blendMode: ADD }, DEPTH, delay);
      this.burst(target, 'fx_ink', 4, { speed: { min: 40, max: 110 }, lifespan: 500, scale: { start: 0.6, end: 0.2 }, alpha: { start: 0.85, end: 0 }, tint: C.ink }, DEPTH - 1, delay);
    }
    const ring = this.g(target);
    ring.lineStyle(6, C.seal, 1).strokeCircle(0, 0, 24);
    ring.lineStyle(2, C.gold, 1).strokeCircle(0, 0, 30);
    ring.setAlpha(0).setScale(0.4);
    this.scene.tweens.add({ targets: ring, alpha: 1, scale: 1, duration: 120, delay: 360 });
    this.fade(ring, 450, { scale: 2, delay: 480 });
    this.scene.tweens.addCounter({ from: 0, to: 1, duration: 360, onComplete: () => this.impact(90, 0.004) });
  }

  /** 격문: 복숭아꽃 회오리 + 녹색 파동 2겹 + 「檄」 낙관 + 타워 위 빛기둥 */
  rally(origin: Pt, r: number, towers: Pt[]) {
    sfx(this.scene, 'hero_rally');
    for (let k = 0; k < 2; k++) {
      const g = this.g(origin, GROUND);
      g.fillStyle(0x9fe07a, k ? 0 : 0.22).fillCircle(0, 0, r);
      g.lineStyle(k ? 3 : 7, k ? C.gold : 0x9fe07a, 1).strokeCircle(0, 0, r);
      g.setScale(0.15);
      this.scene.tweens.add({ targets: g, scale: 1, duration: 480, delay: k * 150, ease: 'Cubic.easeOut' });
      this.fade(g, 500, { delay: 480 + k * 150 });
    }
    this.burst(origin, 'fx_petal', 36, {
      speed: { min: 60, max: 220 },
      angle: { min: 0, max: 360 },
      rotate: { min: 0, max: 360 },
      lifespan: 1300,
      gravityY: 40,
      scale: { start: 1.3, end: 0.5 },
      alpha: { start: 1, end: 0 },
      tint: [C.peach, 0xffd6e0, C.white],
    });
    this.seal({ x: origin.x, y: origin.y - 40 }, '檄', 46, 0x2f7a3f);
    this.flash(origin, 0x9fe07a, 260, 600, GROUND);
    for (const p of towers) {
      const pillar = this.scene.add.image(p.x, p.y - 40, 'fx_glow').setTint(0x9fe07a).setBlendMode(ADD).setDepth(DEPTH).setScale(0.7, 2.6).setAlpha(0);
      this.scene.tweens.add({ targets: pillar, alpha: 0.9, duration: 200, delay: 300 });
      this.fade(pillar, 900, { delay: 500, scaleY: 3.4 });
      this.burst({ x: p.x, y: p.y + 10 }, 'fx_spark', 10, { speedY: { min: -200, max: -90 }, speedX: { min: -25, max: 25 }, lifespan: 700, scale: { start: 0.8, end: 0 }, tint: [0x9fe07a, C.gold], blendMode: ADD }, DEPTH, 300);
      const frame = this.g(p);
      frame.lineStyle(4, C.gold, 1).strokeRect(-28, -28, 56, 56);
      this.scene.tweens.add({ targets: frame, scale: { from: 1.4, to: 1 }, duration: 220, yoyo: true, repeat: 1, delay: 300 });
      this.fade(frame, 1200, { delay: 800 });
    }
  }

  // ───────── 관우 ─────────
  /** 청룡언월: 3겹 초승달 검광(비취·금·백) + 날 끝 불꽃 + 출혈 인주 파편 */
  cleave(origin: Pt, r: number, dir: number, half: number, hits: Pt[]) {
    sfx(this.scene, 'hero_cleave');
    const layers: [number, number, number, number][] = [
      // [반경 배율, 선 굵기, 색, 지연]
      [1.0, 22, C.jade, 0],
      [0.92, 10, C.gold, 40],
      [0.86, 4, C.white, 80],
    ];
    const fan = this.g(origin, GROUND);
    fan.fillStyle(C.jade, 0.45).slice(0, 0, r, dir - half, dir + half, false).fillPath();
    fan.fillStyle(0xd9ffe6, 0.55).slice(0, 0, r * 0.75, dir - half * 0.4, dir + half * 0.4, false).fillPath();
    fan.setScale(0.4);
    this.scene.tweens.add({ targets: fan, scale: 1, duration: 140, ease: 'Cubic.easeOut' });
    this.fade(fan, 650, { delay: 220 });
    for (const [rm, w, col, delay] of layers) {
      const arc = this.g(origin).setBlendMode(ADD).setAlpha(0);
      arc.lineStyle(w, col, col === C.jade ? 0.55 : 1).beginPath().arc(0, 0, r * rm, dir - half, dir + half, false).strokePath();
      arc.setRotation(-half * 0.9).setScale(0.6);
      this.scene.tweens.add({ targets: arc, alpha: 1, rotation: 0, scale: 1, duration: 170, delay, ease: 'Cubic.easeOut' });
      this.fade(arc, 560, { delay: delay + 230, scale: 1.12 });
    }
    // 날 끝 궤적 불꽃
    for (let i = 0; i <= 6; i++) {
      const a = dir - half + (half * 2 * i) / 6;
      this.burst({ x: origin.x + Math.cos(a) * r, y: origin.y + Math.sin(a) * r }, 'fx_spark', 3, {
        speed: { min: 40, max: 140 },
        angle: { min: (a * 180) / Math.PI - 30, max: (a * 180) / Math.PI + 30 },
        lifespan: 450,
        scale: { start: 0.9, end: 0 },
        tint: [C.gold, C.white, C.jade],
        blendMode: ADD,
      }, DEPTH, i * 20);
    }
    for (const p of hits) {
      this.flash(p, C.seal, 80, 300);
      this.burst(p, 'fx_ink', 7, { speed: { min: 60, max: 150 }, lifespan: 600, gravityY: 160, scale: { start: 0.55, end: 0.15 }, alpha: { start: 1, end: 0 }, tint: C.seal });
    }
    this.impact(140, 0.005);
  }

  // ───────── 장비 ─────────
  /** 장판교 일갈: 금색 충격파 3겹 + 흙먼지·먹 파편 방사 + 「喝」 낙관 + 강한 흔들림·섬광, 공포 대상 「!」 */
  roar(origin: Pt, r: number, feared: Pt[]) {
    sfx(this.scene, 'hero_roar');
    for (let k = 0; k < 3; k++) {
      const g = this.g(origin, GROUND);
      g.lineStyle(14 - k * 4, [C.gold, C.white, C.seal][k], 0.95).strokeCircle(0, 0, r);
      if (k === 0) g.fillStyle(C.gold, 0.16).fillCircle(0, 0, r);
      g.setScale(0.1);
      this.scene.tweens.add({ targets: g, scale: 1, duration: 420, delay: k * 120, ease: 'Cubic.easeOut' });
      this.fade(g, 420, { delay: 420 + k * 120 });
    }
    this.burst(origin, 'fx_ink', 26, { speed: { min: 180, max: 420 }, lifespan: 650, scale: { start: 0.9, end: 0.2 }, alpha: { start: 0.7, end: 0 }, tint: [0x6b5a3c, C.ink] }, GROUND);
    this.burst(origin, 'fx_streak', 24, { speed: { min: 260, max: 420 }, lifespan: 450, rotate: 0, scale: { start: 1.2, end: 0.2 }, tint: [C.gold, C.white], blendMode: ADD });
    this.flash(origin, C.gold, 320, 600, GROUND);
    this.seal({ x: origin.x, y: origin.y - 46 }, '喝', 54);
    this.impact(300, 0.011, C.gold);
    for (const p of feared) {
      const t = this.scene.add
        .text(p.x, p.y - 26, '!', { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: '#ffe27a', stroke: '#7a1f12', strokeThickness: 6 })
        .setOrigin(0.5)
        .setDepth(DEPTH + 1)
        .setScale(0.3);
      this.scene.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.easeOut' });
      this.fade(t, 900, { y: p.y - 46, delay: 450 });
    }
  }

  /** 장팔사모 휩쓸기: 회전 창날 잔상 원 + 청색 불꽃 고리 분사 + 감속 대상 서리 고리 */
  sweep(origin: Pt, r: number, hits: Pt[]) {
    sfx(this.scene, 'hero_sweep');
    const base = this.g(origin, GROUND);
    base.fillStyle(C.azure, 0.32).fillCircle(0, 0, r);
    base.lineStyle(3, C.gold, 0.9).strokeCircle(0, 0, r);
    this.fade(base, 600, { scale: { from: 0.6, to: 1.05 } });
    // 회전 잔상: 각도 차를 둔 호 4겹이 한 바퀴 반 회전
    for (let k = 0; k < 4; k++) {
      const arc = this.g(origin).setBlendMode(ADD);
      const col = [C.white, 0xbcd0ff, C.azure, C.azure][k];
      arc.lineStyle(10 - k * 2, col, 1 - k * 0.2).beginPath().arc(0, 0, r - 4, 0, Math.PI * 0.55, false).strokePath();
      arc.setRotation(-k * 0.35);
      this.scene.tweens.add({ targets: arc, rotation: Math.PI * 2.6 - k * 0.35, duration: 380, ease: 'Cubic.easeOut' });
      this.fade(arc, 300, { delay: 300 });
    }
    this.burst(origin, 'fx_spark', 30, {
      speed: { min: 200, max: 330 },
      lifespan: 420,
      scale: { start: 1, end: 0 },
      tint: [C.azure, 0xbcd0ff, C.white],
      blendMode: ADD,
    }, DEPTH, 120);
    this.burst(origin, 'fx_ink', 12, { speed: { min: 120, max: 240 }, lifespan: 500, scale: { start: 0.6, end: 0.15 }, alpha: { start: 0.6, end: 0 }, tint: 0x6b5a3c }, GROUND, 120);
    this.flash(origin, C.azure, 220, 500, GROUND);
    this.impact(150, 0.006);
    for (const p of hits) {
      const c = this.g(p).setBlendMode(ADD);
      c.lineStyle(4, 0xbcd0ff, 1).strokeCircle(0, 0, 15);
      c.lineStyle(2, C.white, 1).strokeCircle(0, 0, 9);
      this.fade(c, 1000, { delay: 350, scale: 1.3 });
      this.burst(p, 'fx_spark', 5, { speed: { min: 20, max: 60 }, lifespan: 600, scale: { start: 0.6, end: 0 }, tint: 0xbcd0ff, blendMode: ADD }, DEPTH, 200);
    }
  }
}

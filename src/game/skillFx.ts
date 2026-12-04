import Phaser from 'phaser';
import type { Pt } from '../types';
import { FONT } from './entities';

// 영웅 스킬 이펙트. 게임 배속과 무관하게 실제 시간(ms)으로 재생해 4배속에서도 보이게 함.
// 각 이펙트는 자기 Graphics를 만들고 트윈이 끝나면 지움 → 연속 시전해도 앞 이펙트가 잘리지 않음.
const DEPTH = 36;
const GROUND = 17; // 타워(10) 위, 적(20)·영웅(22) 아래

export class SkillFx {
  constructor(private scene: Phaser.Scene) {}

  private g(p: Pt): Phaser.GameObjects.Graphics {
    return this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(DEPTH);
  }

  /** 범위 이펙트: 유닛 아래(지면)에 깔아 영웅·적을 가리지 않음 */
  private ground(p: Pt): Phaser.GameObjects.Graphics {
    return this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(GROUND);
  }

  private fade(obj: Phaser.GameObjects.GameObject & { alpha: number }, ms: number, extra: Phaser.Types.Tweens.TweenBuilderConfig | object = {}) {
    this.scene.tweens.add({ targets: obj, alpha: 0, duration: ms, ease: 'Quad.easeIn', ...extra, onComplete: () => obj.destroy() });
  }

  /** 시전 공통: 영웅 발밑 빛 고리 + 머리 위 스킬명 */
  callout(p: Pt, name: string, color: number) {
    const ring = this.g(p).setDepth(17);
    ring.fillStyle(color, 0.35).fillEllipse(0, 10, 70, 26);
    ring.lineStyle(3, 0xffffff, 0.9).strokeEllipse(0, 10, 70, 26);
    this.fade(ring, 700, { scale: { from: 0.6, to: 1.3 } });
    const css = `#${color.toString(16).padStart(6, '0')}`;
    const t = this.scene.add
      .text(p.x, p.y - 74, name, { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#ffffff', stroke: css, strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(DEPTH + 2)
      .setScale(0.6);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Back.easeOut' });
    this.fade(t, 1100, { y: p.y - 104, delay: 350 });
  }

  /** 쌍고검 연격: 대상 위 X자 베기 3회 + 충격 고리 */
  flurry(target: Pt) {
    // time.delayedCall은 토스트가 이벤트를 비우므로 트윈 delay로 순차 재생
    for (let k = 0; k < 3; k++) {
      const g = this.g(target).setAlpha(0).setScale(0.5);
      const a = (k * 50 + 20) * (Math.PI / 180);
      g.lineStyle(7, 0x2a6b3a, 0.9);
      g.lineBetween(-Math.cos(a) * 34, -Math.sin(a) * 34, Math.cos(a) * 34, Math.sin(a) * 34);
      g.lineStyle(3, 0xffffff, 1);
      g.lineBetween(-Math.cos(a) * 34, -Math.sin(a) * 34, Math.cos(a) * 34, Math.sin(a) * 34);
      this.scene.tweens.add({ targets: g, alpha: 1, scale: 1.15, duration: 120, delay: k * 110 });
      this.fade(g, 380, { delay: k * 110 + 120 });
    }
    const ring = this.g(target);
    ring.lineStyle(5, 0xfff2b0, 1).strokeCircle(0, 0, 22);
    this.fade(ring, 500, { scale: { from: 0.5, to: 1.8 }, delay: 220 });
  }

  /** 청룡언월: 전방 부채꼴 초승달 베기(녹색·백색 테두리) + 출혈 붉은 점 */
  cleave(origin: Pt, r: number, dir: number, half: number, hits: Pt[]) {
    const g = this.ground(origin);
    g.fillStyle(0x3fbf7a, 0.55).slice(0, 0, r, dir - half, dir + half, false).fillPath();
    g.fillStyle(0xd9ffe6, 0.7).slice(0, 0, r, dir - half * 0.35, dir + half * 0.35, false).fillPath();
    g.lineStyle(6, 0xffffff, 1).beginPath().arc(0, 0, r, dir - half, dir + half, false).strokePath();
    g.lineStyle(3, 0x1f6b3f, 1).beginPath().arc(0, 0, r + 5, dir - half, dir + half, false).strokePath();
    g.setScale(0.45);
    this.scene.tweens.add({ targets: g, scale: 1, duration: 150, ease: 'Cubic.easeOut' });
    this.fade(g, 520, { delay: 160 });
    for (const p of hits) this.burst(p, 0xd23a3a, 6);
  }

  /** 장판교 일갈: 금색 충격파 2겹 + 화면 흔들림, 공포 대상 머리 위 「!」 */
  roar(origin: Pt, r: number, feared: Pt[]) {
    for (let k = 0; k < 2; k++) {
      const g = this.ground(origin);
      g.lineStyle(10 - k * 4, k ? 0xffffff : 0xf2b632, 0.95).strokeCircle(0, 0, r);
      g.fillStyle(0xf2d27a, k ? 0 : 0.18).fillCircle(0, 0, r);
      g.setScale(0.12);
      this.scene.tweens.add({ targets: g, scale: 1, duration: 420, delay: k * 140, ease: 'Cubic.easeOut' });
      this.fade(g, 420, { delay: 420 + k * 140 });
    }
    this.scene.cameras.main.shake(220, 0.006);
    for (const p of feared) {
      const t = this.scene.add
        .text(p.x, p.y - 26, '!', { fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#ffe27a', stroke: '#5a2a00', strokeThickness: 5 })
        .setOrigin(0.5)
        .setDepth(DEPTH + 1);
      this.fade(t, 1000, { y: p.y - 44, delay: 400 });
    }
  }

  /** 장팔사모 휩쓸기: 원형 회전 베기(청색) + 감속 대상 청색 고리 */
  sweep(origin: Pt, r: number, hits: Pt[]) {
    const g = this.ground(origin);
    g.fillStyle(0x4a6fe0, 0.4).fillCircle(0, 0, r);
    g.lineStyle(7, 0xe6ecff, 1).beginPath().arc(0, 0, r, 0, Math.PI * 1.6, false).strokePath();
    g.lineStyle(3, 0x2a3f9a, 1).beginPath().arc(0, 0, r - 8, 0, Math.PI * 1.6, false).strokePath();
    g.setScale(0.5);
    this.scene.tweens.add({ targets: g, scale: 1, rotation: Math.PI * 1.2, duration: 260, ease: 'Cubic.easeOut' });
    this.fade(g, 420, { delay: 260 });
    for (const p of hits) {
      const c = this.g(p);
      c.lineStyle(3, 0x8fb0ff, 1).strokeCircle(0, 0, 14);
      this.fade(c, 900, { delay: 300 });
    }
  }

  /** 격문: 녹색 파동 + 대상 타워 강조 테두리 */
  rally(origin: Pt, r: number, towers: Pt[]) {
    const g = this.ground(origin);
    g.fillStyle(0x9fe07a, 0.2).fillCircle(0, 0, r);
    g.lineStyle(6, 0x9fe07a, 1).strokeCircle(0, 0, r);
    g.setScale(0.2);
    this.scene.tweens.add({ targets: g, scale: 1, duration: 450, ease: 'Cubic.easeOut' });
    this.fade(g, 500, { delay: 450 });
    for (const p of towers) {
      const t = this.g(p);
      t.lineStyle(4, 0x9fe07a, 1).strokeRect(-28, -28, 56, 56);
      this.scene.tweens.add({ targets: t, scale: { from: 1.3, to: 1 }, duration: 250, yoyo: true, repeat: 1 });
      this.fade(t, 1200, { delay: 500 });
    }
  }

  private burst(p: Pt, color: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const dot = this.scene.add.circle(p.x, p.y, 3.5, color).setDepth(DEPTH);
      this.fade(dot, 500, { x: p.x + Math.cos(a) * 22, y: p.y + Math.sin(a) * 22 });
    }
  }
}

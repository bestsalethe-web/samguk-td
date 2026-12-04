// 일기토 결투 화면 연출(판정 로직은 duel.ts·duelRules.ts). 1280×720 고정 좌표
import Phaser from 'phaser';
import { bgm, currentBgm, sfx, type BgmKey } from './audio';
import type { Enemy } from './entities';
import { C, CSS, FONT, FONT_TITLE } from '../ui/theme';
import type { Hero } from './hero';
import type { DuelOutcome, DuelParams } from './duelRules';
import { goodAt, perfectAt } from './duelRules';
import { tl } from '../i18n';

const W = 1280;
const H = 720;
const CX = 640;
const CY = 392;
export const TARGET_R = 46;
export const RING_R0 = 210;
const GOLD = C.goldHi;
const CRIMSON = C.verm;
const INK = 0x0d0b09;
const HERO_X = 300;
const FOE_X = 980;
const FEET_Y = 560;

const JUDGE = [
  { txt: tl('미스'), css: '#a8a8a8', glyph: '失' },
  { txt: tl('굿'), css: CSS.jade, glyph: '中' },
  { txt: tl('퍼펙트!'), css: CSS.gold, glyph: '絶' },
];

type GO = Phaser.GameObjects.GameObject;

function colorOf(c: number | string): number {
  return typeof c === 'number' ? c : parseInt(String(c).replace('#', ''), 16);
}

export class DuelScreen {
  readonly ui: Phaser.GameObjects.Container;
  private sc: Phaser.Scene;
  private hero: Hero;
  private foe: Enemy;
  private p: DuelParams;
  private auto: boolean;
  private heroSpr: Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape;
  private foeSpr: Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape;
  private heroAnim: string | null = null;
  private foeAnim: string | null = null;
  private ring: Phaser.GameObjects.Arc | null = null;
  private ringGlow: Phaser.GameObjects.Arc | null = null;
  private zone: Phaser.GameObjects.Graphics | null = null;
  private deco: Phaser.GameObjects.Graphics | null = null;
  private pips: Phaser.GameObjects.Container[] = [];
  private gaugeFill: Phaser.GameObjects.Rectangle | null = null;
  private roundText: Phaser.GameObjects.Text;
  private hint: Phaser.GameObjects.Text;
  private timers: Phaser.Tweens.Tween[] = [];
  private prevBgm: BgmKey | null = null;

  constructor(sc: Phaser.Scene, hero: Hero, foe: Enemy, p: DuelParams, auto: boolean, onTap: () => void) {
    this.sc = sc;
    this.hero = hero;
    this.foe = foe;
    this.p = p;
    this.auto = auto;
    this.ui = sc.add.container(0, 0).setDepth(200);
    this.prevBgm = currentBgm();
    bgm(sc, 'duel', 300);
    sfx(sc, 'duel_gong');

    // ── 배경: 먹빛 장막 + 붉은 해 + 전장 띠 ──
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, INK, 1).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      onTap();
    });
    this.add(dim);
    // 하늘: 위 먹빛 → 아래 붉은 노을
    const sky = sc.add.graphics();
    sky.fillGradientStyle(0x0b0908, 0x0b0908, 0x3a1410, 0x3a1410, 1);
    sky.fillRect(0, 0, W, FEET_Y);
    this.add(sky);
    const sun = sc.add.circle(CX, CY - 10, 250, CRIMSON, 0.42);
    const sunCore = sc.add.circle(CX, CY - 10, 190, 0xc0392b, 0.25);
    this.add([sun, sunCore]);
    this.loop({ targets: [sun, sunCore], scale: { from: 0.97, to: 1.04 }, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    // 땅(먹 번짐 띠)
    const ground = sc.add.graphics();
    ground.fillStyle(0x1c1410, 1);
    ground.fillRect(0, FEET_Y - 6, W, H - FEET_Y + 6);
    ground.fillStyle(0x2a1d15, 1);
    for (let x = 0; x < W; x += 40) ground.fillTriangle(x, FEET_Y - 6, x + 20, FEET_Y - 6 - 8 - ((x * 7) % 13), x + 40, FEET_Y - 6);
    ground.lineStyle(2, 0x6a4a2a, 0.6);
    ground.lineBetween(0, FEET_Y - 6, W, FEET_Y - 6);
    this.add(ground);
    // 먼 산 실루엣
    const hills = sc.add.graphics();
    hills.fillStyle(0x1a1312, 0.9);
    hills.beginPath();
    hills.moveTo(0, FEET_Y - 6);
    for (let x = 0; x <= W; x += 64) hills.lineTo(x, FEET_Y - 70 - Math.abs(Math.sin(x * 0.011)) * 70 - ((x * 13) % 23));
    hills.lineTo(W, FEET_Y - 6);
    hills.closePath();
    hills.fillPath();
    this.add(hills);
    // 바람에 날리는 불씨
    for (let k = 0; k < 34; k++) {
      const ember = sc.add.circle(Phaser.Math.Between(0, W), Phaser.Math.Between(120, H), Phaser.Math.FloatBetween(1.2, 3.2), k % 3 ? 0xff9a3a : 0xffe0a0, Phaser.Math.FloatBetween(0.35, 0.85));
      this.add(ember);
      this.loop({
        targets: ember,
        y: ember.y - Phaser.Math.Between(180, 360),
        x: ember.x + Phaser.Math.Between(-80, 120),
        alpha: 0,
        duration: Phaser.Math.Between(2200, 4200),
        delay: Phaser.Math.Between(0, 2000),
        repeat: -1,
      });
    }
    // 바람 속도선
    for (let k = 0; k < 10; k++) {
      const ln = sc.add.rectangle(-200, Phaser.Math.Between(150, FEET_Y - 20), Phaser.Math.Between(120, 280), 2, 0xffffff, 0.07);
      this.add(ln);
      this.loop({ targets: ln, x: W + 200, duration: Phaser.Math.Between(900, 1600), delay: Phaser.Math.Between(0, 1500), repeat: -1 });
    }

    // ── 인물 ──
    this.heroSpr = this.makeHero();
    this.foeSpr = this.makeFoe();

    // ── 이름판 ──
    this.plate(HERO_X, hero.name, hero.def.title, hero.def.might, colorOf(hero.def.color), false);
    this.plate(FOE_X, foe.def.name, tl('적장'), foe.def.power ?? 0, CRIMSON, true);

    // ── 상·하단 장막(레터박스) ──
    const top = sc.add.rectangle(W / 2, 0, W, 132, 0x000000, 1).setOrigin(0.5, 0);
    const bot = sc.add.rectangle(W / 2, H, W, 96, 0x000000, 1).setOrigin(0.5, 1);
    top.setStrokeStyle(0);
    this.add([top, bot]);
    this.add(sc.add.rectangle(W / 2, 132, W, 3, GOLD, 0.7));
    this.add(sc.add.rectangle(W / 2, H - 96, W, 3, GOLD, 0.7));
    sc.tweens.add({ targets: top, y: { from: -132, to: 0 }, duration: 280, ease: 'Cubic.Out' });
    sc.tweens.add({ targets: bot, y: { from: H + 96, to: H }, duration: 280, ease: 'Cubic.Out' });

    // 제목: 一騎討 + 낙관
    const title = sc.add
      .text(CX, 58, '一 騎 討', { fontFamily: FONT_TITLE, fontSize: '60px', color: CSS.gold, fontStyle: 'bold', stroke: '#5a0e0a', strokeThickness: 10 })
      .setOrigin(0.5)
      .setShadow(0, 4, '#000000', 8, true, true);
    const seal = this.seal(CX + 150, 46, '決', 40);
    this.add([title, seal]);
    sc.tweens.add({ targets: title, scale: { from: 2.2, to: 1 }, alpha: { from: 0, to: 1 }, duration: 380, ease: 'Back.Out' });
    sc.tweens.add({ targets: seal, scale: { from: 3, to: 1 }, angle: { from: -40, to: -8 }, alpha: { from: 0, to: 1 }, delay: 300, duration: 260, ease: 'Back.Out' });
    this.hint = sc.add
      .text(CX, 110, auto ? tl('자동 결투 · 승률 {0}%', [Math.round(p.autoWin * 100)]) : tl('링이 금색 원에 닿는 순간 클릭 · 스페이스   퍼펙트 2점 · 굿 1점 · {0}합 {1}점이면 승리', [p.rounds, p.target]), {
        fontFamily: FONT,
        fontSize: '15px',
        color: CSS.dim,
      })
      .setOrigin(0.5);
    this.add(this.hint);

    // VS 등장
    const vs = sc.add.text(CX, CY - 10, 'VS', { fontFamily: FONT_TITLE, fontSize: '96px', color: CSS.paper, fontStyle: 'bold', stroke: '#6a231c', strokeThickness: 12 }).setOrigin(0.5);
    this.add(vs);
    sc.tweens.add({ targets: vs, scale: { from: 3, to: 1 }, alpha: { from: 0, to: 1 }, duration: 260, ease: 'Back.Out' });
    sc.tweens.add({ targets: vs, alpha: 0, scale: 0.6, delay: 650, duration: 220, onComplete: () => vs.destroy() });

    // ── 판정 링 ──
    if (!auto) {
      this.deco = sc.add.graphics();
      this.deco.lineStyle(2, GOLD, 0.35);
      this.deco.strokeCircle(0, 0, RING_R0 + 14);
      for (let k = 0; k < 48; k++) {
        const a = (Math.PI * 2 * k) / 48;
        const r0 = RING_R0 + 8;
        const r1 = RING_R0 + (k % 4 === 0 ? 24 : 16);
        this.deco.lineBetween(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1);
      }
      this.deco.setPosition(CX, CY).setAlpha(0);
      this.add(this.deco);
      this.loop({ targets: this.deco, angle: 360, duration: 24000, repeat: -1 });
      // 판정 구간 띠(굿=옅은 하늘, 퍼펙트=금): 링 수축 속도 × 판정창
      this.zone = sc.add.graphics().setPosition(CX, CY).setAlpha(0);
      this.add(this.zone);
      const tgtGlow = sc.add.circle(CX, CY, TARGET_R + 10, GOLD, 0.12);
      const tgt = sc.add.circle(CX, CY, TARGET_R, 0x000000, 0.35).setStrokeStyle(6, GOLD);
      const dot = sc.add.circle(CX, CY, 7, GOLD);
      this.loop({ targets: tgtGlow, scale: { from: 0.9, to: 1.25 }, alpha: { from: 0.25, to: 0 }, duration: 900, repeat: -1 });
      this.ringGlow = sc.add.circle(CX, CY, RING_R0).setStrokeStyle(16, 0xffffff, 0.15).setVisible(false);
      this.ring = sc.add.circle(CX, CY, RING_R0).setStrokeStyle(6, 0xffffff).setVisible(false);
      this.add([tgtGlow, tgt, dot, this.ringGlow, this.ring]);
      sc.tweens.add({ targets: [this.deco, this.zone], alpha: 1, delay: 500, duration: 300 });
    }

    // ── 하단: 합 표시·득점 게이지 ──
    this.roundText = sc.add.text(CX, H - 70, '', { fontFamily: FONT, fontSize: '20px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5);
    this.add(this.roundText);
    if (!auto) {
      const pw = 56;
      const x0 = CX - ((p.rounds - 1) * pw) / 2;
      for (let i = 0; i < p.rounds; i++) {
        const box = sc.add.rectangle(0, 0, 34, 34, C.ink2, 0.9).setStrokeStyle(2, C.gold, 0.6).setAngle(45);
        const t = sc.add.text(0, 0, '', { fontFamily: FONT, fontSize: '18px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5);
        const c = sc.add.container(x0 + i * pw, H - 34, [box, t]);
        this.pips.push(c);
        this.add(c);
      }
      // 득점 게이지(만점 기준, 목표선 표시)
      const gx = 120;
      const gw = 300;
      this.add(sc.add.text(gx, H - 70, tl('기세'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0, 0.5));
      this.add(sc.add.rectangle(gx, H - 42, gw, 14, C.hpBg, 0.9).setOrigin(0, 0.5).setStrokeStyle(1.5, C.gold, 0.8));
      this.gaugeFill = sc.add.rectangle(gx + 2, H - 42, 0, 10, GOLD).setOrigin(0, 0.5);
      this.add(this.gaugeFill);
      const tx = gx + 2 + (gw - 4) * (p.target / (p.rounds * 2));
      this.add(sc.add.rectangle(tx, H - 42, 3, 22, C.vermHi));
      this.add(sc.add.text(tx, H - 62, tl('승리 {0}', [p.target]), { fontFamily: FONT, fontSize: '12px', color: CSS.verm }).setOrigin(0.5));
      this.add(sc.add.text(gx + gw, H - 62, tl('대승 {0}', [p.rounds * 2]), { fontFamily: FONT, fontSize: '12px', color: CSS.gold }).setOrigin(1, 0.5));
      this.add(sc.add.text(W - 120, H - 50, tl('무력차 {0}{1}\n퍼펙트창 {2}→{3}ms', [p.diff >= 0 ? '+' : '', p.diff, Math.round(p.perfectMs), Math.round(perfectAt(p, p.rounds - 1))]), { fontFamily: FONT, fontSize: '13px', color: CSS.dim, align: 'right' }).setOrigin(1, 0.5));
    }
  }

  private add(o: GO | GO[]) {
    this.ui.add(o);
  }

  private loop(cfg: Phaser.Types.Tweens.TweenBuilderConfig) {
    this.timers.push(this.sc.tweens.add(cfg));
  }

  /** 붉은 낙관 도장 */
  private seal(x: number, y: number, ch: string, size: number): Phaser.GameObjects.Container {
    const sq = this.sc.add.rectangle(0, 0, size, size, C.verm).setStrokeStyle(3, C.vermHi);
    const t = this.sc.add.text(0, 1, ch, { fontFamily: FONT_TITLE, fontSize: `${Math.round(size * 0.7)}px`, color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5);
    return this.sc.add.container(x, y, [sq, t]).setAngle(-8);
  }

  private plate(x: number, name: string, sub: string, might: number, color: number, foe: boolean) {
    const sc = this.sc;
    const y = 198;
    const skew = foe ? -1 : 1;
    const g = sc.add.graphics();
    g.fillStyle(C.ink, 0.92);
    g.fillPoints(
      [
        { x: -150 + 14 * skew, y: -38 },
        { x: 150 + 14 * skew, y: -38 },
        { x: 150 - 14 * skew, y: 38 },
        { x: -150 - 14 * skew, y: 38 },
      ],
      true,
    );
    g.fillStyle(color, 0.95);
    g.fillRect(foe ? 136 : -150, -38, 14, 76);
    g.lineStyle(2, GOLD, 0.85);
    g.strokePoints(
      [
        { x: -150 + 14 * skew, y: -38 },
        { x: 150 + 14 * skew, y: -38 },
        { x: 150 - 14 * skew, y: 38 },
        { x: -150 - 14 * skew, y: 38 },
      ],
      true,
    );
    const nm = sc.add.text(foe ? 118 : -118, -14, name, { fontFamily: FONT_TITLE, fontSize: '36px', color: CSS.paper, fontStyle: 'bold', stroke: '#000', strokeThickness: 5 }).setOrigin(foe ? 1 : 0, 0.5);
    const sb = sc.add.text(foe ? -128 : 128, -16, sub, { fontFamily: FONT, fontSize: '15px', color: foe ? CSS.verm : CSS.jade }).setOrigin(foe ? 0 : 1, 0.5);
    const barBg = sc.add.rectangle(foe ? 118 : -118, 20, 200, 8, 0x000000, 0.8).setOrigin(foe ? 1 : 0, 0.5);
    const bar = sc.add.rectangle(foe ? 118 : -118, 20, 200 * (might / 100), 8, foe ? C.vermHi : GOLD).setOrigin(foe ? 1 : 0, 0.5);
    const mt = sc.add.text(foe ? -128 : 128, 20, tl('무력 {0}', [might]), { fontFamily: FONT, fontSize: '15px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(foe ? 0 : 1, 0.5);
    const c = sc.add.container(x, y, [g, nm, sb, barBg, bar, mt]);
    this.add(c);
    sc.tweens.add({ targets: c, x: { from: foe ? W + 200 : -200, to: x }, duration: 360, delay: 120, ease: 'Cubic.Out' });
  }

  private makeHero(): Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape {
    const sc = this.sc;
    const h = this.hero;
    const tex = `hero_${h.id}`;
    this.add(sc.add.ellipse(HERO_X, FEET_Y, 200, 36, 0x000000, 0.5));
    let spr: Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape;
    if (sc.textures.exists(tex)) {
      const s = sc.add.sprite(HERO_X, FEET_Y + 4, tex, h.def.idleFrame ?? 0).setOrigin(0.5, 0.985).setScale(1.35);
      if (sc.anims.exists(`${tex}_attack`)) this.heroAnim = `${tex}_attack`;
      spr = s;
    } else spr = sc.add.rectangle(HERO_X, FEET_Y - 120, 110, 240, colorOf(h.def.color)).setStrokeStyle(4, GOLD);
    this.add(spr);
    sc.tweens.add({ targets: spr, x: { from: HERO_X - 260, to: HERO_X }, alpha: { from: 0, to: 1 }, duration: 420, ease: 'Cubic.Out' });
    this.loop({ targets: spr, scaleY: spr.scaleY * 1.015, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut', delay: 450 });
    return spr;
  }

  private makeFoe(): Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape {
    const sc = this.sc;
    const e = this.foe;
    const tex = e.sprite?.texture.key;
    this.add(sc.add.ellipse(FOE_X, FEET_Y, 200, 36, 0x000000, 0.5));
    let spr: Phaser.GameObjects.Sprite | Phaser.GameObjects.Shape;
    if (tex && sc.textures.exists(tex)) {
      const s = sc.add.sprite(FOE_X, FEET_Y + 4, tex, 0).setOrigin(0.5, 0.98).setScale(1.75);
      s.setFlipX(!e.faceLeft); // 시트는 오른쪽 아래를 봄 → 왼쪽(영웅 쪽)으로
      if (sc.anims.exists(`${tex}_attack`)) this.foeAnim = `${tex}_attack`;
      spr = s;
    } else spr = sc.add.rectangle(FOE_X, FEET_Y - 120, 110, 240, CRIMSON).setStrokeStyle(4, GOLD);
    this.add(spr);
    sc.tweens.add({ targets: spr, x: { from: FOE_X + 260, to: FOE_X }, alpha: { from: 0, to: 1 }, duration: 420, ease: 'Cubic.Out' });
    this.loop({ targets: spr, scaleY: spr.scaleY * 1.015, duration: 1000, yoyo: true, repeat: -1, ease: 'Sine.InOut', delay: 450 });
    return spr;
  }

  // ───────── 진행 표시 ─────────
  /** n합 시작 연출 */
  announceRound(round: number) {
    const sc = this.sc;
    sfx(sc, 'duel_round');
    this.roundText.setText(this.auto ? '' : tl('{0}합 / {1}합', [round + 1, this.p.rounds]));
    const kanji = ['一', '二', '三', '四', '五'][round] ?? `${round + 1}`;
    const t = sc.add.text(CX, CY, `第${kanji}合`, { fontFamily: FONT_TITLE, fontSize: '72px', color: CSS.gold, fontStyle: 'bold', stroke: '#000', strokeThickness: 10 }).setOrigin(0.5);
    this.add(t);
    sc.tweens.add({ targets: t, scale: { from: 1.8, to: 1 }, alpha: { from: 0, to: 1 }, duration: 180, ease: 'Back.Out' });
    sc.tweens.add({ targets: t, alpha: 0, scale: 0.8, delay: 420, duration: 180, onComplete: () => t.destroy() });
    // 판정 구간 띠 다시 그림(합마다 링 속도가 다를 수 있음)
    if (this.zone) {
      const T = this.p.ringSecs[round] * 1000;
      const pxPerMs = (RING_R0 - TARGET_R) / T;
      const g = this.zone;
      g.clear();
      const good = (goodAt(this.p, round) / 2) * pxPerMs;
      const perf = (perfectAt(this.p, round) / 2) * pxPerMs;
      g.lineStyle(good * 2, C.jadeHi, 0.22);
      g.strokeCircle(0, 0, TARGET_R);
      g.lineStyle(perf * 2, GOLD, 0.3);
      g.strokeCircle(0, 0, TARGET_R);
    }
  }

  /** 수축 링: k = 경과/수축시간(1에서 목표 원과 겹침), near = 판정창 안 */
  setRing(k: number, near: boolean) {
    if (!this.ring || !this.ringGlow) return;
    const rr = Math.max(4, RING_R0 - (RING_R0 - TARGET_R) * k);
    this.ring.setVisible(true).setRadius(rr).setStrokeStyle(near ? 8 : 6, near ? GOLD : 0xffffff);
    this.ringGlow.setVisible(true).setRadius(rr).setStrokeStyle(near ? 22 : 16, near ? GOLD : 0xffffff, near ? 0.3 : 0.12);
  }

  hideRing() {
    this.ring?.setVisible(false);
    this.ringGlow?.setVisible(false);
  }

  /** 합 판정 연출: 돌진·검기·섬광·판정 문구, 하단 표시 갱신 */
  judged(round: number, j: 0 | 1 | 2, errMs: number | null, score: number) {
    const sc = this.sc;
    this.hideRing();
    const pip = this.pips[round];
    if (pip) {
      const [box, t] = pip.list as [Phaser.GameObjects.Rectangle, Phaser.GameObjects.Text];
      box.setFillStyle(j === 2 ? 0x5a4520 : j === 1 ? 0x2f4a32 : C.ink3, 1).setStrokeStyle(2, j === 2 ? GOLD : j === 1 ? C.jadeHi : 0x6a6a6a);
      t.setText(['×', '○', '◎'][j]);
      sc.tweens.add({ targets: pip, scale: { from: 1.6, to: 1 }, duration: 220, ease: 'Back.Out' });
    }
    if (this.gaugeFill) sc.tweens.add({ targets: this.gaugeFill, width: (300 - 4) * Math.min(1, score / (this.p.rounds * 2)), duration: 260 });
    this.exchange(j);
    const timing = errMs == null ? tl('입력 없음') : errMs < 0 ? tl('빠름 {0}ms', [Math.round(-errMs)]) : tl('늦음 {0}ms', [Math.round(errMs)]);
    const jd = JUDGE[j];
    const g = sc.add.text(CX, CY - 150, jd.glyph, { fontFamily: FONT_TITLE, fontSize: '120px', color: jd.css, fontStyle: 'bold' }).setOrigin(0.5).setAlpha(0.22);
    const t = sc.add
      .text(CX, CY - 4, `${jd.txt}${j ? ` +${j}` : ''}`, { fontFamily: FONT, fontSize: j === 2 ? '62px' : '48px', color: jd.css, fontStyle: 'bold', stroke: '#000', strokeThickness: 9 })
      .setOrigin(0.5);
    const sub = sc.add.text(CX, CY + 48, timing, { fontFamily: FONT, fontSize: '15px', color: CSS.dim }).setOrigin(0.5);
    this.add([g, t, sub]);
    sc.tweens.add({ targets: t, scale: { from: 2, to: 1 }, duration: 180, ease: 'Back.Out' });
    sc.tweens.add({ targets: g, scale: { from: 0.6, to: 1.2 }, alpha: { from: 0.5, to: 0 }, duration: 700 });
    sc.tweens.add({ targets: [t, sub], alpha: 0, delay: 560, duration: 200, onComplete: () => (t.destroy(), sub.destroy(), g.destroy()) });
  }

  /** 맞부딪힘: j>0 영웅 우세, j=0 적장 우세 */
  private exchange(j: 0 | 1 | 2) {
    const sc = this.sc;
    const win = j > 0;
    const strong = j === 2;
    sfx(sc, j === 2 ? 'duel_perfect' : j === 1 ? 'duel_clash' : 'duel_miss');
    const hs = this.heroSpr;
    const fs = this.foeSpr;
    // 양쪽이 중앙으로 돌진했다 복귀
    sc.tweens.add({ targets: hs, x: HERO_X + (win ? 190 : 120), duration: 110, yoyo: true, hold: 160, ease: 'Cubic.In' });
    sc.tweens.add({ targets: fs, x: FOE_X - (win ? 120 : 190), duration: 110, yoyo: true, hold: 160, ease: 'Cubic.In' });
    if (hs instanceof Phaser.GameObjects.Sprite && this.heroAnim) {
      hs.play(this.heroAnim);
      hs.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => hs.setFrame(this.hero.def.idleFrame ?? 0));
    }
    if (fs instanceof Phaser.GameObjects.Sprite && this.foeAnim) {
      fs.play(this.foeAnim);
      fs.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => fs.setFrame(0));
    }
    sc.time.delayedCall(110, () => {
      // 검기(사선 베기)
      const slash = sc.add.rectangle(CX, CY - 40, 620, strong ? 10 : 6, win ? 0xfff6d0 : 0xff8a7a).setAngle(win ? -24 : 24);
      const slash2 = sc.add.rectangle(CX, CY - 40, 620, strong ? 26 : 14, win ? GOLD : 0xe0574a, 0.35).setAngle(win ? -24 : 24);
      this.add([slash2, slash]);
      sc.tweens.add({ targets: [slash, slash2], scaleX: { from: 0, to: 1 }, duration: 90 });
      sc.tweens.add({ targets: [slash, slash2], alpha: 0, scaleY: 0.2, delay: 160, duration: 220, onComplete: () => (slash.destroy(), slash2.destroy()) });
      // 불꽃
      const n = strong ? 22 : win ? 12 : 8;
      for (let k = 0; k < n; k++) {
        const a = Phaser.Math.FloatBetween(0, Math.PI * 2);
        const d = Phaser.Math.Between(90, strong ? 260 : 170);
        const sp = sc.add.rectangle(CX, CY - 40, Phaser.Math.Between(14, 30), 3, k % 2 ? 0xfff0b0 : 0xffa040).setRotation(a);
        this.add(sp);
        sc.tweens.add({ targets: sp, x: CX + Math.cos(a) * d, y: CY - 40 + Math.sin(a) * d, alpha: 0, duration: Phaser.Math.Between(260, 420), ease: 'Cubic.Out', onComplete: () => sp.destroy() });
      }
      const ring = sc.add.circle(CX, CY - 40, 30).setStrokeStyle(6, win ? 0xfff0b0 : 0xff8a7a);
      this.add(ring);
      sc.tweens.add({ targets: ring, scale: strong ? 7 : 4, alpha: 0, duration: 380, onComplete: () => ring.destroy() });
      // 피격 쪽 붉게 번쩍
      const hit = win ? fs : hs;
      if (hit instanceof Phaser.GameObjects.Sprite) {
        hit.setTintFill(0xffffff);
        sc.time.delayedCall(70, () => hit.setTint(0xff6a5a));
        sc.time.delayedCall(220, () => hit.clearTint());
      }
      if (strong) {
        const flash = sc.add.rectangle(W / 2, H / 2, W, H, 0xffffff, 0.55);
        this.add(flash);
        sc.tweens.add({ targets: flash, alpha: 0, duration: 260, onComplete: () => flash.destroy() });
      }
      sc.cameras.main.shake(strong ? 260 : 140, strong ? 0.012 : win ? 0.006 : 0.008);
    });
  }

  /** 결과 연출 */
  finish(o: DuelOutcome, msg: string) {
    const sc = this.sc;
    this.hideRing();
    this.zone?.setVisible(false);
    this.deco?.setVisible(false);
    this.hint.setText('');
    this.roundText.setText('');
    const lose = o === 'lose';
    sfx(sc, lose ? 'duel_lose' : 'duel_win');
    const loser = lose ? this.heroSpr : this.foeSpr;
    // 마지막 일격 후 패자 쓰러짐
    sc.tweens.add({ targets: lose ? this.foeSpr : this.heroSpr, x: lose ? FOE_X - 230 : HERO_X + 230, duration: 140, yoyo: true, hold: 300, ease: 'Cubic.In' });
    sc.time.delayedCall(160, () => {
      if (loser instanceof Phaser.GameObjects.Sprite) loser.setTint(0x6a2a2a);
      sc.tweens.add({ targets: loser, angle: lose ? -78 : 78, alpha: 0.35, y: FEET_Y - 10, duration: 520, ease: 'Cubic.In' });
    });
    // 먹 붓 띠 + 대형 글자 + 낙관
    const band = sc.add.graphics();
    band.fillStyle(lose ? 0x1a0808 : 0x000000, 0.88);
    band.beginPath();
    band.moveTo(-40, CY - 92);
    for (let x = 0; x <= W + 40; x += 40) band.lineTo(x, CY - 92 + ((x * 17) % 19) - 9);
    for (let x = W + 40; x >= -40; x -= 40) band.lineTo(x, CY + 92 + ((x * 11) % 17) - 8);
    band.closePath();
    band.fillPath();
    band.lineStyle(3, lose ? C.vermHi : GOLD, 0.9);
    band.lineBetween(0, CY - 92, W, CY - 92);
    band.lineBetween(0, CY + 92, W, CY + 92);
    this.add(band);
    sc.tweens.add({ targets: band, scaleY: { from: 0, to: 1 }, y: { from: CY, to: 0 }, duration: 220, ease: 'Cubic.Out' });
    const big = o === 'perfect' ? '大 勝' : o === 'win' ? '勝 利' : '敗 北';
    const color = lose ? CSS.verm : CSS.gold;
    const kanji = sc.add
      .text(CX - 40, CY - 18, big, { fontFamily: FONT_TITLE, fontSize: '96px', color, fontStyle: 'bold', stroke: '#000', strokeThickness: 10 })
      .setOrigin(0.5);
    const glow = sc.add.circle(CX - 40, CY - 18, 150, lose ? C.verm : C.goldHi, 0.22);
    this.add(glow);
    sc.tweens.add({ targets: glow, scale: { from: 0.4, to: 1.1 }, alpha: { from: 0.6, to: 0.22 }, duration: 500 });
    const line = sc.add.text(CX, CY + 58, msg, { fontFamily: FONT, fontSize: '26px', color: CSS.paper, fontStyle: 'bold', stroke: '#000', strokeThickness: 6 }).setOrigin(0.5);
    const seal = this.seal(CX + 170, CY - 40, lose ? '敗' : o === 'perfect' ? '絶' : '勝', 64);
    this.add([kanji, line, seal]);
    sc.tweens.add({ targets: kanji, scale: { from: 2.4, to: 1 }, alpha: { from: 0, to: 1 }, delay: 120, duration: 280, ease: 'Back.Out' });
    sc.tweens.add({ targets: line, alpha: { from: 0, to: 1 }, delay: 380, duration: 240 });
    sc.tweens.add({ targets: seal, scale: { from: 3.2, to: 1 }, alpha: { from: 0, to: 1 }, angle: { from: -45, to: -8 }, delay: 520, duration: 220, ease: 'Back.Out' });
    sc.time.delayedCall(560, () => sc.cameras.main.shake(160, 0.008));
    if (!lose) sc.cameras.main.flash(260, 255, 230, 150);
  }

  /** 자동 결투: 3합 빠른 교전 연출 */
  autoClash(k: number, win: boolean) {
    this.exchange(win ? (k === 2 ? 2 : 1) : 0);
  }

  destroy() {
    if (this.prevBgm) bgm(this.sc, this.prevBgm, 500);
    for (const t of this.timers) t.remove();
    this.ui.destroy();
  }
}

import Phaser from 'phaser';
import { bgm, sfx } from '../game/audio';
import type { GameData } from '../types';
import { FONT } from '../game/entities';
import { brothers } from '../game/deploy';
import { setLead } from '../game/save';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures, fitText } from '../ui/theme';
import { openConfirm } from '../ui/dialogs';
import { isModalOpen } from '../ui/modal';
import { tl, josa } from '../i18n';

const W = 1280;
const H = 720;
const CW = 360;
const CH = 468;
const GAP = 30;
const CY = 118;

/** 주전 선택 「도원결의」(기획안 v1.4 4-4): 새 캠페인 시작 시 3형제 중 주전 1명. 캠페인 중 교체 불가 */
export class LeadScene extends Phaser.Scene {
  private gd!: GameData;
  private ids: string[] = [];
  private sel = 1;
  private next: { key: string; data?: object } = { key: 'menu' };
  private cards: {
    id: string;
    bg: Phaser.GameObjects.Rectangle;
    frame: Phaser.GameObjects.Graphics;
    sprite: Phaser.GameObjects.Sprite | null;
    base: number;
    aura: Phaser.GameObjects.Image;
    ring: Phaser.GameObjects.Ellipse;
    fx: Phaser.GameObjects.Particles.ParticleEmitter;
    x: number;
    col: number;
  }[] = [];
  private actT: Phaser.Time.TimerEvent | null = null;
  private actN = 0;
  private btn: UiButton | null = null;
  private done = false;

  constructor() {
    super('lead');
  }

  init(p: { next?: string; nextData?: object }) {
    this.gd = this.registry.get('gameData') as GameData;
    this.ids = brothers(this.gd).filter((id) => this.gd.heroes[id]);
    this.sel = Math.max(0, this.ids.indexOf('guan_yu'));
    this.next = { key: p.next ?? 'menu', data: p.nextData };
    this.cards = [];
    this.done = false;
  }

  preload() {
    if (!this.textures.exists('title_bg')) this.load.image('title_bg', 'ui/title_bg.jpg');
    for (const id of this.ids) {
      const meta = this.gd.sprites[id];
      if (meta?.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'title');
    if (this.textures.exists('title_bg')) {
      const im = this.add.image(W / 2, H / 2, 'title_bg');
      im.setScale(Math.max(W / im.width, H / im.height));
    }
    this.add.rectangle(W / 2, H / 2, W, H, 0x0e0b09, 0.72);
    // 머리글
    this.add.rectangle(W / 2 - 236, 52, 40, 40, C.verm).setStrokeStyle(1, 0xf3e9d2, 0.5);
    this.add.text(W / 2 - 236, 52, '主', { fontFamily: FONT_TITLE, fontSize: '26px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(W / 2 - 200, 34, tl('桃園結義 · 주전 선택'), { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.gold, fontStyle: 'bold' });
    this.add.text(W / 2, 92, tl('세 형제 중 의병을 이끌 주전(主戰)을 고르세요. 주전은 모든 전투에 반드시 출전합니다.'), { fontFamily: FONT, fontSize: '15px', color: CSS.dim }).setOrigin(0.5);

    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (!this.ids.includes(id) || !this.textures.exists(`hero_${id}`)) continue;
      for (const a of meta.anims) {
        const name = a.key.split('_').pop();
        const key = `hero_${id}_${name}`;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(`hero_${id}`, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
      }
    }
    this.fxTextures();
    const x0 = W / 2 - (this.ids.length * CW + (this.ids.length - 1) * GAP) / 2;
    this.ids.forEach((id, i) => this.card(id, x0 + i * (CW + GAP), i));
    this.add.text(W / 2, 610, tl('주전은 이 천하 평정(캠페인) 동안 바꿀 수 없습니다. 바꾸려면 「새로 시작」으로 처음부터 다시 시작합니다.'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setOrigin(0.5);
    this.btn = new UiButton(this, W / 2, 660, 320, 50, '', () => this.confirm(), { depth: 5, tone: 'verm', size: 18 });
    this.paint();
    // 선택 장수 무예 시연: 공격·스킬 동작을 번갈아 반복
    this.actT = this.time.addEvent({ delay: 2300, loop: true, callback: () => this.perform() });
    this.time.delayedCall(500, () => this.perform());
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      if (isModalOpen(this) || this.done) return;
      if (ev.key === 'ArrowLeft') this.pick((this.sel + this.ids.length - 1) % this.ids.length);
      else if (ev.key === 'ArrowRight') this.pick((this.sel + 1) % this.ids.length);
      else if (ev.key === 'Enter' || ev.key === ' ') this.confirm();
    });
    this.cameras.main.fadeIn(400, 10, 8, 6);
  }

  private card(id: string, x: number, i: number) {
    const h = this.gd.heroes[id];
    const bn = this.gd.heroRules.lead?.banners[id];
    const solo = this.gd.heroRules.lead?.soloAtk[id];
    const col = typeof h.color === 'number' ? h.color : parseInt(h.color.replace('#', ''), 16);
    if (this.textures.exists('ui_lacquer')) this.add.tileSprite(x, CY, CW, CH, 'ui_lacquer').setOrigin(0).setAlpha(0.95);
    const bg = this.add.rectangle(x, CY, CW, CH, C.ink, 0.55).setOrigin(0).setInteractive({ useHandCursor: true });
    bg.on('pointerdown', () => (this.sel === i ? this.confirm() : this.pick(i)));
    const fr = this.add.graphics();
    // 초상: 기운(오라)·발밑 원·불티 + 대기/무예 동작
    this.add.rectangle(x + 14, CY + 14, CW - 28, 214, 0x120f0c, 0.85).setOrigin(0);
    const aura = this.add.image(x + CW / 2, CY + 140, 'lead_aura').setTint(col).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    const ring = this.add.ellipse(x + CW / 2, CY + 220, 200, 34, col, 0.35).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.add.rectangle(x + 14, CY + 224, CW - 28, 4, col).setOrigin(0);
    const fx = this.add.particles(0, 0, 'lead_spark', {
      x: { min: x + 40, max: x + CW - 40 },
      y: CY + 222,
      lifespan: { min: 900, max: 1700 },
      speedY: { min: -150, max: -60 },
      speedX: { min: -20, max: 20 },
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: [0xffd27a, col, 0xfff4d0],
      blendMode: 'ADD',
      frequency: 70,
      emitting: false,
    }).setDepth(3);
    let sprite: Phaser.GameObjects.Sprite | null = null;
    let base = 1;
    if (this.textures.exists(`hero_${id}`)) {
      const meta = this.gd.sprites[id];
      // 유비 시트는 표시 배율이 작아 세 형제 키를 맞춤
      base = Math.max(0.72, meta.displayScale ?? 0.5);
      sprite = this.add.sprite(x + CW / 2, CY + 222, `hero_${id}`, h.idleFrame ?? 0).setOrigin(meta.origin.x, meta.origin.y).setScale(base * 1.08);
      if (this.anims.exists(`hero_${id}_idle`)) sprite.play(`hero_${id}_idle`);
      sprite.on('animationcomplete', (a: Phaser.Animations.Animation) => {
        if (!a.key.endsWith('_idle') && this.anims.exists(`hero_${id}_idle`)) sprite!.play(`hero_${id}_idle`);
      });
    } else this.add.circle(x + CW / 2, CY + 120, 60, col);
    // 이름·역할
    const nm = this.add.text(x + 22, CY + 240, `${h.name}`, { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.gold, fontStyle: 'bold' });
    const roleT = this.add.text(x + 22 + nm.width + 8, CY + 252, `${h.title} · ${h.role}`, { fontFamily: FONT, fontSize: '14px', color: CSS.dim });
    const stars = bn?.stars ?? 2;
    const diffT = this.add.text(x + CW - 22, CY + 248, tl('난이도 {0}{1}', ['★'.repeat(stars), '☆'.repeat(3 - stars)]), { fontFamily: FONT, fontSize: '13px', color: stars === 1 ? '#bfe8a0' : stars === 2 ? CSS.gold : '#f0a38f' }).setOrigin(1, 0);
    fitText(roleT, CW - 44 - nm.width - 8 - diffT.width - 8);
    this.add.text(x + 22, CY + 284, tl('체력 {0} · 공격 {1}~{2} · 무력 {3}', [h.hp, h.dmgMin, h.dmgMax, h.might]), { fontFamily: FONT, fontSize: '13px', color: CSS.paper });
    // 주전기
    const g = this.add.graphics();
    g.lineStyle(1, C.gold, 0.4).lineBetween(x + 22, CY + 312, x + CW - 22, CY + 312);
    this.add.rectangle(x + 22, CY + 324, 22, 22, C.verm).setOrigin(0);
    this.add.text(x + 33, CY + 335, '旗', { fontFamily: FONT_TITLE, fontSize: '13px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(x + 52, CY + 324, tl('주전기 「{0}」', [bn?.name ?? '-']), { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold' });
    this.add.text(x + 22, CY + 354, bn?.desc ?? '', { fontFamily: FONT, fontSize: '13px', color: CSS.paper, wordWrap: { width: CW - 44, useAdvancedWrap: true }, lineSpacing: 3 });
    this.add.text(x + 22, CY + 400, `${bn?.role ?? ''}`, { fontFamily: FONT, fontSize: '13px', color: '#bfe8a0' });
    fitText(this.add.text(x + 22, CY + 424, tl('첫 전투(탁현)는 주전 단독 출전 · 단기 보정 공격 ×{0}', [solo ?? 1]), { fontFamily: FONT, fontSize: '12px', color: CSS.mute }), CW - 44);
    this.cards.push({ id, bg, frame: fr, sprite, base, aura, ring, fx, x, col });
  }

  private pick(i: number) {
    if (i === this.sel) return;
    this.sel = i;
    sfx(this, 'ui_click');
    this.paint();
    this.actN = 0;
    this.perform();
    this.actT?.reset({ delay: 2300, loop: true, callback: () => this.perform() });
  }

  /** 부드러운 원형 기운·불티 텍스처(한 번만 생성) */
  private fxTextures() {
    if (!this.textures.exists('lead_aura')) {
      const t = this.textures.createCanvas('lead_aura', 256, 256)!;
      const cx = t.getContext();
      const gr = cx.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      cx.fillStyle = gr;
      cx.fillRect(0, 0, 256, 256);
      t.refresh();
    }
    if (!this.textures.exists('lead_spark')) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1).fillCircle(6, 6, 3);
      g.fillStyle(0xffffff, 0.4).fillCircle(6, 6, 6);
      g.generateTexture('lead_spark', 12, 12);
      g.destroy();
    }
  }

  /** 선택 장수의 무예 시연: 공격/스킬 동작 + 도약 + 검광 + 불꽃 */
  private perform() {
    if (this.done) return;
    const c = this.cards[this.sel];
    if (!c?.sprite) return;
    const sp = c.sprite;
    const kind = this.actN++ % 2 === 0 ? 'attack' : 'skill';
    const key = `hero_${c.id}_${kind}`;
    if (this.anims.exists(key)) sp.play(key);
    const big = c.base * 1.32;
    this.tweens.killTweensOf(sp);
    sp.setScale(big);
    if (kind === 'skill') {
      // 도약 후 내려찍기
      this.tweens.add({ targets: sp, y: CY + 222 - 26, duration: 180, yoyo: true, ease: 'Quad.Out' });
      this.tweens.add({ targets: sp, scale: big * 1.08, duration: 180, yoyo: true });
      this.time.delayedCall(360, () => this.shock(c));
    } else {
      this.tweens.add({ targets: sp, x: c.x + CW / 2 + 14, duration: 110, yoyo: true, ease: 'Quad.Out' });
      this.time.delayedCall(140, () => this.slash(c));
    }
  }

  /** 검광: 붉은·금빛 호 */
  private slash(c: LeadScene['cards'][number]) {
    if (this.sel !== this.cards.indexOf(c)) return;
    const g = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    const cx = c.x + CW / 2 + 30;
    const cy = CY + 120;
    g.lineStyle(10, c.col, 0.8).beginPath().arc(cx, cy, 78, Phaser.Math.DegToRad(-70), Phaser.Math.DegToRad(60)).strokePath();
    g.lineStyle(4, 0xfff4d0, 1).beginPath().arc(cx, cy, 78, Phaser.Math.DegToRad(-60), Phaser.Math.DegToRad(50)).strokePath();
    this.tweens.add({ targets: g, alpha: 0, duration: 320, onComplete: () => g.destroy() });
    c.fx.explode(18, cx + 60, cy);
  }

  /** 내려찍기 충격파: 링 확산 + 불꽃 + 카드 흔들림 */
  private shock(c: LeadScene['cards'][number]) {
    if (this.sel !== this.cards.indexOf(c)) return;
    const ring = this.add.ellipse(c.x + CW / 2, CY + 220, 40, 10).setStrokeStyle(4, c.col, 1).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: ring, scaleX: 8, scaleY: 6, alpha: 0, duration: 420, ease: 'Quad.Out', onComplete: () => ring.destroy() });
    const fl = this.add.rectangle(c.x + 14, CY + 14, CW - 28, 214, 0xfff1c8, 0.35).setOrigin(0).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: fl, alpha: 0, duration: 260, onComplete: () => fl.destroy() });
    c.fx.explode(30, c.x + CW / 2, CY + 214);
    this.cameras.main.shake(140, 0.003);
  }

  private paint() {
    this.cards.forEach((c, i) => {
      const on = i === this.sel;
      c.frame.clear();
      drawFrame(c.frame, c.x, CY, CW, CH, on ? C.goldHi : C.gold);
      if (on) c.frame.lineStyle(3, C.goldHi, 1).strokeRect(c.x - 3, CY - 3, CW + 6, CH + 6);
      c.bg.setFillStyle(on ? 0x3a2c1c : C.ink, on ? 0.35 : 0.62);
      if (c.sprite) {
        c.sprite.setTint(on ? 0xffffff : 0x8a8278);
        this.tweens.killTweensOf(c.sprite);
        c.sprite.setPosition(c.x + CW / 2, CY + 222);
        if (on) {
          // 선택: 크게 + 숨쉬기
          c.sprite.setScale(c.base * 1.32);
          this.tweens.add({ targets: c.sprite, scaleY: c.base * 1.32 * 1.025, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        } else {
          c.sprite.setScale(c.base * 1.08);
          if (!this.done && this.anims.exists(`hero_${c.id}_idle`)) c.sprite.play(`hero_${c.id}_idle`);
        }
      }
      this.tweens.killTweensOf([c.aura, c.ring]);
      if (on) {
        c.aura.setAlpha(0.45).setScale(1.3);
        this.tweens.add({ targets: c.aura, alpha: 0.8, scale: 1.55, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        c.ring.setAlpha(0.6);
        this.tweens.add({ targets: c.ring, alpha: 1, scaleX: 1.15, duration: 800, yoyo: true, repeat: -1 });
        c.fx.start();
      } else {
        c.aura.setAlpha(0);
        c.ring.setAlpha(0).setScale(1);
        c.fx.stop();
      }
    });
    const h = this.gd.heroes[this.ids[this.sel]];
    this.btn?.text.setText(tl('{0}{1} 주전으로', [h.name, josa(h.name, '을', '를')]));
  }

  private confirm() {
    if (this.done || isModalOpen(this)) return;
    const id = this.ids[this.sel];
    const h = this.gd.heroes[id];
    openConfirm(this, tl('주전 결정'), tl('{0}{1} 주전으로 삼습니다.\n주전은 모든 전투에 출전하며 이 캠페인 동안 바꿀 수 없습니다.', [h.name, josa(h.name, '을', '를')]), tl('도원결의'), () => {
      this.done = true;
      setLead(id);
      sfx(this, 'wave_start');
      const c = this.cards[this.sel];
      const seal = this.add.text(c.x + CW / 2, CY + 120, '主戰', { fontFamily: FONT_TITLE, fontSize: '64px', color: '#f8eedb', fontStyle: 'bold', backgroundColor: '#8a2a1f', padding: { x: 14, y: 6 } }).setOrigin(0.5).setDepth(20).setScale(2).setAlpha(0);
      this.tweens.add({ targets: seal, scale: 1, alpha: 1, duration: 320, ease: 'Back.Out' });
      this.time.delayedCall(1300, () => {
        this.cameras.main.fadeOut(300, 10, 8, 6);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(this.next.key, this.next.data));
      });
    }, { tone: 'verm' });
  }
}

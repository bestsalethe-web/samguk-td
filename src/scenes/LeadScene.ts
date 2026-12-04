import Phaser from 'phaser';
import { bgm, sfx } from '../game/audio';
import type { GameData } from '../types';
import { FONT } from '../game/entities';
import { brothers } from '../game/deploy';
import { setLead } from '../game/save';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures } from '../ui/theme';
import { openConfirm } from '../ui/dialogs';
import { isModalOpen } from '../ui/modal';

const W = 1280;
const H = 720;
const CW = 360;
const CH = 468;
const GAP = 30;
const CY = 118;

/** 주장 선택 「도원결의」(기획안 v1.4 4-4): 새 캠페인 시작 시 3형제 중 주장 1명. 캠페인 중 교체 불가 */
export class LeadScene extends Phaser.Scene {
  private gd!: GameData;
  private ids: string[] = [];
  private sel = 1;
  private next: { key: string; data?: object } = { key: 'menu' };
  private cards: { bg: Phaser.GameObjects.Rectangle; frame: Phaser.GameObjects.Graphics; sprite: Phaser.GameObjects.Sprite | null; x: number }[] = [];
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
    this.add.text(W / 2 - 200, 34, '桃園結義 · 주장 선택', { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.gold, fontStyle: 'bold' });
    this.add.text(W / 2, 92, '세 형제 중 의병을 이끌 주장(主將)을 고르세요. 주장은 모든 전투에 반드시 출전합니다.', { fontFamily: FONT, fontSize: '15px', color: CSS.dim }).setOrigin(0.5);

    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (!this.ids.includes(id) || !this.textures.exists(`hero_${id}`)) continue;
      for (const a of meta.anims) {
        const name = a.key.split('_').pop();
        const key = `hero_${id}_${name}`;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(`hero_${id}`, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
      }
    }
    const x0 = W / 2 - (this.ids.length * CW + (this.ids.length - 1) * GAP) / 2;
    this.ids.forEach((id, i) => this.card(id, x0 + i * (CW + GAP), i));
    this.add.text(W / 2, 610, '주장은 이 천하 평정(캠페인) 동안 바꿀 수 없습니다. 바꾸려면 「새로 시작」으로 처음부터 다시 시작합니다.', { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setOrigin(0.5);
    this.btn = new UiButton(this, W / 2, 660, 320, 50, '', () => this.confirm(), { depth: 5, tone: 'verm', size: 18 });
    this.paint();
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
    // 초상: 대기 동작
    this.add.rectangle(x + 14, CY + 14, CW - 28, 214, 0x120f0c, 0.85).setOrigin(0);
    this.add.rectangle(x + 14, CY + 224, CW - 28, 4, col).setOrigin(0);
    let sprite: Phaser.GameObjects.Sprite | null = null;
    if (this.textures.exists(`hero_${id}`)) {
      const meta = this.gd.sprites[id];
      sprite = this.add.sprite(x + CW / 2, CY + 222, `hero_${id}`, h.idleFrame ?? 0).setOrigin(meta.origin.x, meta.origin.y).setScale((meta.displayScale ?? 0.5) * 1.02);
      if (this.anims.exists(`hero_${id}_idle`)) sprite.play(`hero_${id}_idle`);
    } else this.add.circle(x + CW / 2, CY + 120, 60, col);
    // 이름·역할
    this.add.text(x + 22, CY + 240, `${h.name}`, { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.gold, fontStyle: 'bold' });
    this.add.text(x + 22 + 28 * h.name.length + 8, CY + 252, `${h.title} · ${h.role}`, { fontFamily: FONT, fontSize: '14px', color: CSS.dim });
    const stars = bn?.stars ?? 2;
    this.add.text(x + CW - 22, CY + 248, `난이도 ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`, { fontFamily: FONT, fontSize: '13px', color: stars === 1 ? '#bfe8a0' : stars === 2 ? CSS.gold : '#f0a38f' }).setOrigin(1, 0);
    this.add.text(x + 22, CY + 284, `체력 ${h.hp} · 공격 ${h.dmgMin}~${h.dmgMax} · 무력 ${h.might}`, { fontFamily: FONT, fontSize: '13px', color: CSS.paper });
    // 주장기
    const g = this.add.graphics();
    g.lineStyle(1, C.gold, 0.4).lineBetween(x + 22, CY + 312, x + CW - 22, CY + 312);
    this.add.rectangle(x + 22, CY + 324, 22, 22, C.verm).setOrigin(0);
    this.add.text(x + 33, CY + 335, '旗', { fontFamily: FONT_TITLE, fontSize: '13px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(x + 52, CY + 324, `주장기 「${bn?.name ?? '-'}」`, { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold' });
    this.add.text(x + 22, CY + 354, bn?.desc ?? '', { fontFamily: FONT, fontSize: '13px', color: CSS.paper, wordWrap: { width: CW - 44, useAdvancedWrap: true }, lineSpacing: 3 });
    this.add.text(x + 22, CY + 400, `${bn?.role ?? ''}`, { fontFamily: FONT, fontSize: '13px', color: '#bfe8a0' });
    this.add.text(x + 22, CY + 424, `첫 전투(탁현)는 주장 단독 출전 · 단기 보정 공격 ×${solo ?? 1}`, { fontFamily: FONT, fontSize: '12px', color: CSS.mute });
    this.cards.push({ bg, frame: fr, sprite, x });
  }

  private pick(i: number) {
    if (i === this.sel) return;
    this.sel = i;
    sfx(this, 'ui_click');
    this.paint();
  }

  private paint() {
    this.cards.forEach((c, i) => {
      const on = i === this.sel;
      c.frame.clear();
      drawFrame(c.frame, c.x, CY, CW, CH, on ? C.goldHi : C.gold);
      if (on) c.frame.lineStyle(3, C.goldHi, 1).strokeRect(c.x - 3, CY - 3, CW + 6, CH + 6);
      c.bg.setFillStyle(on ? 0x3a2c1c : C.ink, on ? 0.35 : 0.62);
      if (c.sprite) c.sprite.setTint(on ? 0xffffff : 0x8a8278);
    });
    const h = this.gd.heroes[this.ids[this.sel]];
    this.btn?.text.setText(`${h.name}을(를) 주장으로`.replace('을(를)', /[가-힣]$/.test(h.name) && (h.name.charCodeAt(h.name.length - 1) - 0xac00) % 28 ? '을' : '를'));
  }

  private confirm() {
    if (this.done || isModalOpen(this)) return;
    const id = this.ids[this.sel];
    const h = this.gd.heroes[id];
    openConfirm(this, '주장 결정', `${h.name}${(h.name.charCodeAt(h.name.length - 1) - 0xac00) % 28 ? '을' : '를'} 주장으로 삼습니다.\n주장은 모든 전투에 출전하며 이 캠페인 동안 바꿀 수 없습니다.`, '도원결의', () => {
      this.done = true;
      setLead(id);
      sfx(this, 'wave_start');
      const c = this.cards[this.sel];
      const seal = this.add.text(c.x + CW / 2, CY + 120, '主將', { fontFamily: FONT_TITLE, fontSize: '64px', color: '#f8eedb', fontStyle: 'bold', backgroundColor: '#8a2a1f', padding: { x: 14, y: 6 } }).setOrigin(0.5).setDepth(20).setScale(2).setAlpha(0);
      this.tweens.add({ targets: seal, scale: 1, alpha: 1, duration: 320, ease: 'Back.Out' });
      this.time.delayedCall(1300, () => {
        this.cameras.main.fadeOut(300, 10, 8, 6);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(this.next.key, this.next.data));
      });
    }, { tone: 'verm' });
  }
}

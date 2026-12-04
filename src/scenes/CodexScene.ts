import Phaser from 'phaser';
import type { GameData } from '../types';
import { enemyIcon, ensureUnitAnims, preloadUnitSheets, reportBody, themedPanel } from '../game/report';
import { loadSave } from '../game/save';
import { C, CSS, FONT, FONT_TITLE, UiButton, ensureUiTextures, frame, fitText } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const H = 720;

/** 도감(기획안 9장): 적 정보 카드로 등록한 적. MVP는 유닛 탭만. 초상은 전투와 같은 동작 스프라이트 */
export class CodexScene extends Phaser.Scene {
  private detail: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('codex');
  }

  preload() {
    preloadUnitSheets(this, this.registry.get('gameData') as GameData);
  }

  create() {
    const gd = this.registry.get('gameData') as GameData;
    ensureUiTextures(this);
    ensureUnitAnims(this, gd);
    const sv = loadSave();
    if (this.textures.exists('menu_1-1')) this.add.image(W / 2, H / 2, 'menu_1-1').setDisplaySize(W, H).setAlpha(0.18);
    this.add.rectangle(W / 2, H / 2, W, H, C.ink, 0.88);
    if (this.textures.exists('ui_lacquer')) this.add.tileSprite(0, 0, W, 66, 'ui_lacquer').setOrigin(0);
    this.add.rectangle(0, 0, W, 66, C.ink2, 0.5).setOrigin(0);
    this.add.rectangle(0, 66, W, 1.5, C.gold, 0.8).setOrigin(0);
    const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
    const got = keys.filter((k) => sv.codex[k]).length;
    this.add.text(28, 33, '圖鑑', { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.add.text(98, 33, tl('도감 — 황건군 {0}/{1}', [got, keys.length]), { fontFamily: FONT_TITLE, fontSize: '24px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.add.text(W - 28, 33, tl('전투에서 처음 만난 적이 적 정보 카드로 등록됩니다'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(1, 0.5);
    const order = [tl('일반'), tl('적장'), tl('보스')];
    keys.sort((a, b) => order.indexOf(gd.enemies[a].kind) - order.indexOf(gd.enemies[b].kind));
    keys.forEach((k, i) => {
      const d = gd.enemies[k];
      const seen = !!sv.codex[k];
      const big = d.kind !== '일반';
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 40 + col * 242;
      const y = 88 + row * 172;
      const accent = !seen ? C.ink3 : d.kind === '보스' ? C.vermHi : big ? C.goldHi : C.gold;
      const { bg } = frame(this, x, y, 226, 158, { depth: 1, alpha: seen ? 0.92 : 0.6, accent, fill: seen ? C.ink2 : C.ink });
      enemyIcon(this, k, d, x + 113, y + 62, big ? 30 : 27, seen).setDepth(3);
      if (big && seen) this.add.text(x + 12, y + 10, tl(d.kind), { fontFamily: FONT, fontSize: '12px', color: '#fbe3da', backgroundColor: d.kind === '보스' ? '#7a1f1f' : '#8a2a1f', padding: { x: 5, y: 2 } }).setDepth(3);
      fitText(this.add.text(x + 113, y + 118, seen ? d.name : '???', { fontFamily: FONT_TITLE, fontSize: '20px', color: seen ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3), 206);
      this.add.text(x + 113, y + 141, seen ? `${tl(d.kind)}${d.power ? tl(' · 무력 {0}', [d.power]) : ''}` : tl('미발견'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5).setDepth(3);
      if (seen) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.6));
        bg.on('pointerout', () => bg.setFillStyle(C.ink2, 0.5));
        bg.on('pointerdown', () => this.show(gd, k));
      }
    });
    new UiButton(this, 28, H - 40, 220, 42, tl('← 돌아가기 (ESC)'), () => this.scene.start('menu'), { origin: 'left', size: 16, depth: 5 });
    this.input.keyboard?.on('keydown-ESC', () => (this.detail ? this.close() : this.scene.start('menu')));
  }

  private show(gd: GameData, k: string) {
    this.close();
    const pw = 780;
    const body = reportBody(this, k, gd.enemies[k], 0, 0, pw);
    const ph = body.h + 110;
    const px = W / 2 - pw / 2;
    const py = H / 2 - ph / 2;
    const ui = this.add.container(0, 0).setDepth(10);
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', () => this.close());
    ui.add(dim);
    ui.add(themedPanel(this, px, py, pw, ph, gd.enemies[k].kind === '보스' ? C.vermHi : C.gold));
    ui.add(this.add.text(px + 20, py + 23, tl('圖鑑 · 유닛'), { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5));
    ui.add(this.add.container(px + 10, py + 58, body.objs));
    ui.add(this.add.text(W / 2, py + ph - 24, tl('닫기 (클릭·ESC)'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0.5));
    this.detail = ui;
  }

  private close() {
    this.detail?.destroy();
    this.detail = null;
  }
}

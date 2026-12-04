import Phaser from 'phaser';
import type { GameData } from '../types';
import { FONT } from '../game/entities';
import { enemyIcon, reportBody } from '../game/report';
import { loadSave } from '../game/save';

const W = 1280;
const H = 720;

/** 도감(기획안 9장): 적정 보고 카드로 등록한 적. MVP는 유닛 탭만 */
export class CodexScene extends Phaser.Scene {
  private detail: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('codex');
  }

  create() {
    const gd = this.registry.get('gameData') as GameData;
    const sv = loadSave();
    this.add.rectangle(W / 2, H / 2, W, H, 0x1b1915);
    this.add.rectangle(0, 0, W, 64, 0x2a1d14).setOrigin(0);
    const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
    const got = keys.filter((k) => sv.codex[k]).length;
    this.add.text(28, 14, `圖鑑 · 도감 — 황건군 ${got}/${keys.length}`, { fontFamily: FONT, fontSize: '26px', color: '#f2d27a', fontStyle: 'bold' });
    this.add.text(W - 28, 24, '전투에서 처음 만난 적이 적정 보고 카드로 등록됩니다', { fontFamily: FONT, fontSize: '14px', color: '#cfc2a0' }).setOrigin(1, 0);
    const order = ['일반', '적장', '보스'];
    keys.sort((a, b) => order.indexOf(gd.enemies[a].kind) - order.indexOf(gd.enemies[b].kind));
    keys.forEach((k, i) => {
      const d = gd.enemies[k];
      const seen = !!sv.codex[k];
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 40 + col * 242;
      const y = 92 + row * 160;
      const bg = this.add.rectangle(x, y, 226, 146, seen ? 0x262019 : 0x1a1916).setOrigin(0).setStrokeStyle(2, seen ? (d.kind === '일반' ? 0xc9a04a : 0xd9443a) : 0x3a3630);
      const ic = enemyIcon(this, k, d, x + 113, y + 54, d.kind === '일반' ? 22 : 26);
      if (!seen) ic.setAlpha(0.25);
      this.add.text(x + 113, y + 100, seen ? d.name : '???', { fontFamily: FONT, fontSize: '19px', color: seen ? '#fff4d0' : '#6a6458', fontStyle: 'bold' }).setOrigin(0.5);
      this.add.text(x + 113, y + 124, seen ? `${d.kind}${d.power ? ` · 무력 ${d.power}` : ''}` : '미발견', { fontFamily: FONT, fontSize: '13px', color: '#a8a090' }).setOrigin(0.5);
      if (seen) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(0x342a1e));
        bg.on('pointerout', () => bg.setFillStyle(0x262019));
        bg.on('pointerdown', () => this.show(gd, k));
      }
    });
    const back = this.add.text(28, H - 24, '← 스테이지 선택 (ESC)', { fontFamily: FONT, fontSize: '17px', color: '#f2efe6', backgroundColor: '#2c3036', padding: { x: 14, y: 8 } }).setOrigin(0, 1).setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.scene.start('menu'));
    this.input.keyboard?.on('keydown-ESC', () => (this.detail ? this.close() : this.scene.start('menu')));
  }

  private show(gd: GameData, k: string) {
    this.close();
    const pw = 780;
    const body = reportBody(this, k, gd.enemies[k], 0, 0, pw);
    const ph = body.h + 110;
    const ui = this.add.container(0, 0).setDepth(10);
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', () => this.close());
    ui.add(dim);
    ui.add(this.add.rectangle(W / 2 - pw / 2, H / 2 - ph / 2, pw, ph, 0x1c1812).setOrigin(0).setStrokeStyle(4, 0xc9a04a));
    ui.add(this.add.text(W / 2 - pw / 2 + 18, H / 2 - ph / 2 + 14, '도감 · 유닛', { fontFamily: FONT, fontSize: '16px', color: '#ffe9a8', fontStyle: 'bold' }));
    ui.add(this.add.container(W / 2 - pw / 2 + 10, H / 2 - ph / 2 + 46, body.objs));
    ui.add(this.add.text(W / 2, H / 2 + ph / 2 - 26, '닫기 (클릭·ESC)', { fontFamily: FONT, fontSize: '14px', color: '#cfc2a0' }).setOrigin(0.5));
    this.detail = ui;
  }

  private close() {
    this.detail?.destroy();
    this.detail = null;
  }
}

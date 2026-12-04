import Phaser from 'phaser';
import type { GameData } from '../types';
import { FONT } from '../game/entities';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures, frame } from '../ui/theme';
import { devUnlock, gearUnlocked, loadSave, resetSave, writeSave } from '../game/save';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  preload() {
    const gd = this.registry.get('gameData') as GameData;
    for (const s of gd.stages) if (s.background && !this.textures.exists(`menu_${s.id}`)) this.load.image(`menu_${s.id}`, s.background);
  }

  create() {
    ensureUiTextures(this);
    const gd = this.registry.get('gameData') as GameData;
    if (new URLSearchParams(location.search).get('unlockall') === '1') devUnlock(gd);
    const sv = loadSave();
    const W = 1280;
    // 배경: 1-1 지도를 어둡게 깔고 한지색 비네팅
    if (this.textures.exists('menu_1-1')) this.add.image(W / 2, 360, 'menu_1-1').setDisplaySize(W, 720).setAlpha(0.35);
    this.add.rectangle(W / 2, 360, W, 720, C.ink, 0.72);
    const vg = this.add.graphics();
    vg.fillGradientStyle(0x0d0b09, 0x0d0b09, 0x0d0b09, 0x0d0b09, 0.9, 0.9, 0, 0).fillRect(0, 0, W, 160);
    // 제목 + 인장
    this.add.rectangle(W / 2 - 300, 78, 64, 64, C.verm).setStrokeStyle(2, 0xf3e9d2, 0.7);
    this.add.text(W / 2 - 300, 78, '桃園', { fontFamily: FONT_TITLE, fontSize: '24px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(W / 2 - 252, 56, '삼국 수성전', { fontFamily: FONT_TITLE, fontSize: '46px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setShadow(0, 3, '#000', 6, true, true);
    this.add.text(W / 2 - 250, 102, '도원의 맹세 — 의병을 일으켜 황건을 막아라', { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.paper }).setOrigin(0, 0.5);
    this.add.text(W / 2 + 330, 60, 'MVP 개발판', { fontFamily: FONT, fontSize: '12px', color: CSS.dim, backgroundColor: '#2a231c', padding: { x: 8, y: 3 } }).setOrigin(1, 0.5);

    const CW = 820;
    const CH = 88;
    const x0 = W / 2 - CW / 2;
    gd.stages.forEach((s, i) => {
      const y = 150 + i * (CH + 10);
      const { bg, deco } = frame(this, x0, y, CW, CH, { depth: 1, alpha: 0.92 });
      bg.setInteractive({ useHandCursor: true });
      const key = `menu_${s.id}`;
      if (this.textures.exists(key)) {
        const im = this.add.image(x0 + 10, y + 10, key).setOrigin(0).setDisplaySize(120, CH - 20).setDepth(2);
        this.add.rectangle(x0 + 10, y + 10, 120, CH - 20).setOrigin(0).setStrokeStyle(1, C.gold, 0.6).setDepth(2);
        void im;
      } else {
        this.add.rectangle(x0 + 10, y + 10, 120, CH - 20, 0x3a2a14).setOrigin(0).setStrokeStyle(1, C.gold, 0.6).setDepth(2);
        this.add.text(x0 + 70, y + CH / 2, s.test ? '試' : s.id, { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.gold }).setOrigin(0.5).setDepth(2);
      }
      const tx = x0 + 146;
      this.add.text(tx, y + 14, s.id, { fontFamily: FONT, fontSize: '13px', color: CSS.dim, fontStyle: 'bold' }).setDepth(2);
      this.add.text(tx + 34, y + 9, s.name, { fontFamily: FONT_TITLE, fontSize: '23px', color: CSS.paper, fontStyle: 'bold' }).setDepth(2);
      const stars = sv.stars[s.id] ?? 0;
      if (!s.test)
        this.add
          .text(x0 + CW - 18, y + 12, stars ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '미클리어', { fontFamily: FONT, fontSize: stars ? '22px' : '14px', color: stars ? CSS.gold : CSS.mute })
          .setOrigin(1, 0)
          .setDepth(2);
      else this.add.text(x0 + CW - 18, y + 14, '실측용', { fontFamily: FONT, fontSize: '12px', color: CSS.dim, backgroundColor: '#3a3026', padding: { x: 6, y: 2 } }).setOrigin(1, 0).setDepth(2);
      this.add
        .text(tx, y + 44, `웨이브 ${s.waves.length} · 시작 금 ${s.startGold} · 생명 ${s.lives} · 부지 ${s.slots.length} · 경로 ${s.paths.length} · 타워 ${s.towerTierCap}단계`, { fontFamily: FONT, fontSize: '13px', color: CSS.dim })
        .setDepth(2);
      this.add.text(tx, y + 64, s.note, { fontFamily: FONT, fontSize: '11px', color: CSS.mute, fixedWidth: CW - 170 }).setDepth(2);
      bg.on('pointerover', () => {
        bg.fillColor = 0x3a2f22;
        drawFrame(deco, x0, y, CW, CH, C.goldHi);
      });
      bg.on('pointerout', () => {
        bg.fillColor = C.ink;
        drawFrame(deco, x0, y, CW, CH, C.gold);
      });
      bg.on('pointerdown', () => this.scene.start(s.test ? 'game' : 'prep', { stageId: s.id }));
    });

    // 도감 · 설정 · 진행
    const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
    const by = 150 + gd.stages.length * (CH + 10) + 24;
    new UiButton(this, x0, by, 150, 38, `圖鑑 도감 ${keys.filter((k) => sv.codex[k]).length}/${keys.length}`, () => this.scene.start('codex'), { origin: 'left', tone: 'gold', size: 14, depth: 3 });
    const cardBtn = new UiButton(this, x0 + 162, by, 200, 38, `적정 보고 카드: ${sv.settings.reportCards ? '켜짐' : '꺼짐'}`, () => {
      sv.settings.reportCards = !sv.settings.reportCards;
      writeSave();
      cardBtn.setText(`적정 보고 카드: ${sv.settings.reportCards ? '켜짐' : '꺼짐'}`);
    }, { origin: 'left', size: 14, depth: 3 });
    this.add
      .text(x0 + 380, by, `병장기 ${sv.armament} · 장비 ${gearUnlocked(gd) ? '해금' : `${gd.gear.unlockAfter} 클리어 시 해금`}`, { fontFamily: FONT, fontSize: '14px', color: CSS.gold, fontStyle: 'bold' })
      .setOrigin(0, 0.5);
    let armed = false;
    const reset = new UiButton(this, x0 + CW, by, 170, 38, '진행 초기화', () => {
      if (!armed) {
        armed = true;
        reset.setText('한 번 더 누르면 초기화');
        return;
      }
      resetSave();
      this.scene.restart();
    }, { origin: 'right', tone: 'verm', size: 13, depth: 3 });

    this.add
      .text(
        W / 2,
        672,
        '영웅 클릭(1·2) → 맵 클릭 이동, 스킬 Q·W / 계책 카드(Z·X·C) → 맵 클릭 / 부지 클릭 → 건설·업그레이드·판매\n척후 깃발 1번 탭 = 예고·경로, 2번 탭 = 출진·조기 호출 / 적장 깃발(D키) → 일기토 / 스페이스 일시정지 · 밸런스: public/data/*.json',
        { fontFamily: FONT, fontSize: '13px', color: CSS.mute, align: 'center', lineSpacing: 6 },
      )
      .setOrigin(0.5);
  }
}

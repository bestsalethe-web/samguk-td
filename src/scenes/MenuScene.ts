import Phaser from 'phaser';
import type { GameData } from '../types';
import { FONT } from '../game/entities';
import { devUnlock, gearUnlocked, loadSave, resetSave, writeSave } from '../game/save';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create() {
    const gd = this.registry.get('gameData') as GameData;
    if (new URLSearchParams(location.search).get('unlockall') === '1') devUnlock(gd);
    const sv = loadSave();
    const W = 1280;
    this.add.rectangle(W / 2, 360, W, 720, 0x1d1f22);
    this.add.text(W / 2, 90, '삼국 수성전 · 도원의 맹세', { fontFamily: FONT, fontSize: '40px', color: '#f2d27a' }).setOrigin(0.5);
    this.add
      .text(W / 2, 140, 'MVP 개발판 · 영웅 3형제 · 타워 4계열 · 적 8종·적장 3·장각 · 일기토 · 사기 · 계책 · 출진 준비 · 장비 · 도감', {
        fontFamily: FONT,
        fontSize: '17px',
        color: '#bdb8a8',
      })
      .setOrigin(0.5);

    gd.stages.forEach((s, i) => {
      const y = 215 + i * 100;
      const bg = this.add.rectangle(W / 2, y, 760, 92, 0x2c3036).setStrokeStyle(2, 0xb8a27a).setInteractive({ useHandCursor: true });
      this.add.text(W / 2 - 360, y - 30, `${s.id}  ${s.name}`, { fontFamily: FONT, fontSize: '22px', color: '#f2efe6' });
      const stars = sv.stars[s.id] ?? 0;
      if (!s.test) this.add.text(W / 2 + 360, y - 30, stars ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '미클리어', { fontFamily: FONT, fontSize: '22px', color: stars ? '#ffd25a' : '#6a6458' }).setOrigin(1, 0);
      this.add.text(W / 2 - 360, y + 2, `웨이브 ${s.waves.length} · 시작 금 ${s.startGold} · 생명 ${s.lives} · 부지 ${s.slots.length} · 경로 ${s.paths.length} · 타워 ${s.towerTierCap}단계까지`, {
        fontFamily: FONT,
        fontSize: '15px',
        color: '#bdb8a8',
      });
      this.add.text(W / 2 - 360, y + 24, s.note, { fontFamily: FONT, fontSize: '13px', color: '#8f8a7c' });
      bg.on('pointerover', () => (bg.fillColor = 0x3e4550));
      bg.on('pointerout', () => (bg.fillColor = 0x2c3036));
      bg.on('pointerdown', () => this.scene.start(s.test ? 'game' : 'prep', { stageId: s.id }));
    });

    // 도감 · 설정 · 진행
    const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
    const btn = (x: number, label: string, cb: () => void, color = '#2c3036') => {
      const t = this.add.text(x, 600, label, { fontFamily: FONT, fontSize: '16px', color: '#f2efe6', backgroundColor: color, padding: { x: 14, y: 8 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      t.on('pointerdown', cb);
      return t;
    };
    btn(W / 2 - 330, `圖鑑 도감 ${keys.filter((k) => sv.codex[k]).length}/${keys.length}`, () => this.scene.start('codex'), '#3a2a14');
    const cardBtn = btn(W / 2 - 110, `적정 보고 카드: ${sv.settings.reportCards ? '켜짐' : '꺼짐'}`, () => {
      sv.settings.reportCards = !sv.settings.reportCards;
      writeSave();
      cardBtn.setText(`적정 보고 카드: ${sv.settings.reportCards ? '켜짐' : '꺼짐'}`);
    });
    this.add
      .text(W / 2 + 110, 600, `병장기 ${sv.armament} · 장비 ${gearUnlocked(gd) ? '해금' : `${gd.gear.unlockAfter} 클리어 시 해금`}`, { fontFamily: FONT, fontSize: '15px', color: '#ffe066' })
      .setOrigin(0, 0.5);
    let armed = false;
    const reset = btn(W / 2 + 470, '진행 초기화', () => {
      if (!armed) {
        armed = true;
        reset.setText('한 번 더 누르면 초기화');
        return;
      }
      resetSave();
      this.scene.restart();
    });

    this.add
      .text(
        W / 2,
        668,
        '영웅 클릭(1·2) → 맵 클릭 이동, 스킬 Q·W / 계책 카드(Z·X·C) → 맵 클릭 / 부지 클릭 → 건설·업그레이드·판매\n척후 깃발 1번 탭 = 예고·경로, 2번 탭 = 출진·조기 호출 / 적장 깃발(D키) → 일기토 / 스페이스 일시정지 · 밸런스: public/data/*.json',
        { fontFamily: FONT, fontSize: '15px', color: '#8f8a7c', align: 'center', lineSpacing: 6 },
      )
      .setOrigin(0.5);
  }
}

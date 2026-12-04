import Phaser from 'phaser';
import type { GameData } from '../types';
import { FONT } from '../game/entities';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create() {
    const gd = this.registry.get('gameData') as GameData;
    const W = 1280;
    this.add.rectangle(W / 2, 360, W, 720, 0x1d1f22);
    this.add.text(W / 2, 90, '삼국 수성전 · 도원의 맹세', { fontFamily: FONT, fontSize: '40px', color: '#f2d27a' }).setOrigin(0.5);
    this.add
      .text(W / 2, 140, 'MVP 개발판 (회색 박스) · 영웅 3형제 · 타워 4계열 · 적 8종·적장 3 · 일기토 · 사기 게이지 · 실측 기록', {
        fontFamily: FONT,
        fontSize: '17px',
        color: '#bdb8a8',
      })
      .setOrigin(0.5);

    gd.stages.forEach((s, i) => {
      const y = 215 + i * 100;
      const bg = this.add.rectangle(W / 2, y, 760, 92, 0x2c3036).setStrokeStyle(2, 0xb8a27a).setInteractive({ useHandCursor: true });
      this.add.text(W / 2 - 360, y - 30, `${s.id}  ${s.name}`, { fontFamily: FONT, fontSize: '22px', color: '#f2efe6' });
      this.add.text(W / 2 - 360, y + 2, `웨이브 ${s.waves.length} · 시작 금 ${s.startGold} · 생명 ${s.lives} · 부지 ${s.slots.length} · 경로 ${s.paths.length} · 타워 ${s.towerTierCap}단계까지`, {
        fontFamily: FONT,
        fontSize: '15px',
        color: '#bdb8a8',
      });
      this.add.text(W / 2 - 360, y + 24, s.note, { fontFamily: FONT, fontSize: '13px', color: '#8f8a7c' });
      bg.on('pointerover', () => (bg.fillColor = 0x3e4550));
      bg.on('pointerout', () => (bg.fillColor = 0x2c3036));
      bg.on('pointerdown', () => this.scene.start('game', { stageId: s.id }));
    });

    this.add
      .text(
        W / 2,
        650,
        '조작: 영웅 클릭(숫자키 1·2) → 맵 클릭으로 이동, 스킬 Q·W 또는 카드 버튼 / 원군 카드 버튼(숫자키 3) → 맵 클릭\n부지 클릭 → 건설·업그레이드·판매 / 왼쪽 깃발 → 출진·조기 호출 / 적장 머리 위 깃발(D키) → 일기토 / 스페이스 일시정지 · 밸런스: public/data/*.json',
        { fontFamily: FONT, fontSize: '15px', color: '#8f8a7c', align: 'center', lineSpacing: 6 },
      )
      .setOrigin(0.5);
  }
}

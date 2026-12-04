import Phaser from 'phaser';
import type { MapObjectDef } from '../types';
import type { DamageSource } from './entities';
import { FONT } from './entities';

const INK = 0x231f1c;
const VERMILION = 0xb23a2e;
const STRAW = 0xc9a04a;
const WOOD = 0x6b4a2e;

/**
 * 의용군 모병소(기획안 3-10, 아트 레퍼런스 시트 v1.3 16쪽).
 * 초가 차양 + 죽간 탁자 + 전고 + 인주 대형 깃발. 상태 3종: 사용 가능(깃발 펄럭임·인주 원 펄스 1.2초),
 * 재사용 대기(깃발 접힘·먹 원형 게이지), 금 부족(흐리게)
 */
export class RecruitPost implements DamageSource {
  readonly sourceKind = 'tower' as const;
  readonly def: MapObjectDef;
  log = { damage: 0, kills: 0 };
  uses = 0;
  cd = 0;
  private root: Phaser.GameObjects.Container;
  private flag: Phaser.GameObjects.Container;
  private pulse: Phaser.GameObjects.Arc;
  private gauge: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private state: 'ready' | 'cooldown' | 'poor' | '' = '';

  constructor(scene: Phaser.Scene, def: MapObjectDef, onTap: () => void) {
    this.def = def;
    const g = scene.add.graphics();
    // 지면 그림자(우하단) + 다진 흙 바닥
    g.fillStyle(INK, 0.28).fillEllipse(10, 30, 118, 40);
    g.fillStyle(0xb89968, 1).fillEllipse(0, 24, 112, 38);
    g.lineStyle(2, 0x8e7350, 0.9).strokeEllipse(0, 24, 112, 38);
    // 탁자 + 죽간
    g.fillStyle(WOOD, 1).fillRect(-30, 8, 40, 12);
    g.fillStyle(0x4f3a24, 1).fillRect(-30, 20, 40, 5);
    g.fillStyle(0xd8c08a, 1).fillRect(-26, 4, 14, 6).fillRect(-8, 4, 12, 6);
    g.lineStyle(1, INK, 0.8).strokeRect(-26, 4, 14, 6).strokeRect(-8, 4, 12, 6);
    // 전고(북)
    g.fillStyle(0x7e2a22, 1).fillEllipse(24, 18, 22, 22);
    g.fillStyle(0xe9dfc6, 1).fillEllipse(24, 13, 20, 9);
    g.lineStyle(2, INK, 1).strokeEllipse(24, 18, 22, 22).strokeEllipse(24, 13, 20, 9);
    // 초가 차양: 기둥 2 + 지붕
    g.lineStyle(4, WOOD, 1).lineBetween(-40, 18, -40, -22).lineBetween(14, 18, 14, -22);
    g.fillStyle(STRAW, 1).fillPoints([new Phaser.Math.Vector2(-56, -18), new Phaser.Math.Vector2(30, -18), new Phaser.Math.Vector2(18, -40), new Phaser.Math.Vector2(-44, -40)], true);
    g.fillStyle(0x9c7a32, 1).fillRect(-56, -20, 86, 4);
    g.lineStyle(2, INK, 1).strokePoints([new Phaser.Math.Vector2(-56, -18), new Phaser.Math.Vector2(30, -18), new Phaser.Math.Vector2(18, -40), new Phaser.Math.Vector2(-44, -40)], true);
    for (let x = -46; x < 22; x += 9) g.lineStyle(1, 0x8a6a2a, 0.8).lineBetween(x, -38, x - 4, -20);
    // 깃대 + 인주 깃발(글자는 오버레이)
    g.lineStyle(3, 0x4f3a24, 1).lineBetween(44, 22, 44, -74);
    const cloth = scene.add.rectangle(0, 0, 30, 46, VERMILION).setOrigin(0, 0).setStrokeStyle(2, INK);
    const glyph = scene.add.text(15, 23, '募', { fontFamily: FONT, fontSize: '20px', color: '#f4efe3', fontStyle: 'bold' }).setOrigin(0.5);
    this.flag = scene.add.container(45, -72, [cloth, glyph]);
    this.pulse = scene.add.circle(0, 10, 64, VERMILION, 0).setStrokeStyle(3, VERMILION, 0.9);
    this.gauge = scene.add.graphics();
    this.label = scene.add
      .text(0, 50, '', { fontFamily: FONT, fontSize: '13px', color: '#f4efe3', backgroundColor: '#231f1cd0', padding: { x: 6, y: 3 }, align: 'center' })
      .setOrigin(0.5, 0);
    this.root = scene.add.container(def.x, def.y, [this.pulse, g, this.flag, this.gauge, this.label]).setDepth(7);
    this.root.setSize(130, 130).setInteractive({ useHandCursor: true });
    this.root.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      onTap();
    });
    scene.tweens.add({ targets: this.pulse, scale: { from: 0.75, to: 1.1 }, alpha: { from: 1, to: 0 }, duration: 1200, repeat: -1 });
    scene.tweens.add({ targets: cloth, scaleX: { from: 1, to: 0.86 }, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  get pos() {
    return { x: this.def.x, y: this.def.y };
  }

  update(dt: number, gold: number) {
    if (this.cd > 0) this.cd = Math.max(0, this.cd - dt);
    const st = this.cd > 0 ? 'cooldown' : gold < this.def.cost ? 'poor' : 'ready';
    if (st === 'cooldown') {
      const frac = this.cd / this.def.cooldown;
      this.gauge.clear();
      this.gauge.fillStyle(INK, 0.45).slice(0, 4, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false).fillPath();
      this.gauge.lineStyle(3, INK, 0.8).strokeCircle(0, 4, 40);
      this.label.setText(`${this.def.name} ${Math.ceil(this.cd)}초`);
    }
    if (st === this.state) return;
    this.state = st;
    this.pulse.setVisible(st === 'ready');
    this.flag.setScale(1, st === 'cooldown' ? 0.45 : 1); // 재사용 대기: 깃발 접힘
    this.root.setAlpha(st === 'poor' ? 0.6 : 1);
    if (st !== 'cooldown') {
      this.gauge.clear();
      this.label.setText(`${this.def.name} ${this.def.cost}금`);
    }
  }

  destroy() {
    this.root.destroy();
  }
}

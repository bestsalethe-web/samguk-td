import Phaser from 'phaser';
import type { MapObjectDef } from '../types';
import type { DamageSource } from './entities';
import { FONT } from './entities';
import { tl } from '../i18n';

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
  private pulse: Phaser.GameObjects.Ellipse;
  private gauge: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private state: 'ready' | 'cooldown' | 'poor' | '' = '';

  constructor(scene: Phaser.Scene, def: MapObjectDef, onTap: () => void) {
    this.def = def;
    const g = scene.add.graphics();
    const hasArt = scene.textures.exists('obj_recruit_post');
    if (hasArt) {
      // Gemini 원본 건물 그림(초가 차양·죽간 탁자·전고·병기 시렁·짐 자루). 2배 해상도 원본을 0.5배
      g.fillStyle(INK, 0.25).fillEllipse(14, 34, 150, 34);
    } else {
      // 그림이 없을 때: 도형(지면 그림자 + 다진 흙 + 탁자·전고·초가 차양)
      g.fillStyle(INK, 0.28).fillEllipse(10, 30, 118, 40);
      g.fillStyle(0xb89968, 1).fillEllipse(0, 24, 112, 38);
      g.lineStyle(2, 0x8e7350, 0.9).strokeEllipse(0, 24, 112, 38);
      g.fillStyle(WOOD, 1).fillRect(-30, 8, 40, 12);
      g.fillStyle(0x4f3a24, 1).fillRect(-30, 20, 40, 5);
      g.fillStyle(0xd8c08a, 1).fillRect(-26, 4, 14, 6).fillRect(-8, 4, 12, 6);
      g.lineStyle(1, INK, 0.8).strokeRect(-26, 4, 14, 6).strokeRect(-8, 4, 12, 6);
      g.fillStyle(0x7e2a22, 1).fillEllipse(24, 18, 22, 22);
      g.fillStyle(0xe9dfc6, 1).fillEllipse(24, 13, 20, 9);
      g.lineStyle(2, INK, 1).strokeEllipse(24, 18, 22, 22).strokeEllipse(24, 13, 20, 9);
      g.lineStyle(4, WOOD, 1).lineBetween(-40, 18, -40, -22).lineBetween(14, 18, 14, -22);
      g.fillStyle(STRAW, 1).fillPoints([new Phaser.Math.Vector2(-56, -18), new Phaser.Math.Vector2(30, -18), new Phaser.Math.Vector2(18, -40), new Phaser.Math.Vector2(-44, -40)], true);
      g.fillStyle(0x9c7a32, 1).fillRect(-56, -20, 86, 4);
      g.lineStyle(2, INK, 1).strokePoints([new Phaser.Math.Vector2(-56, -18), new Phaser.Math.Vector2(30, -18), new Phaser.Math.Vector2(18, -40), new Phaser.Math.Vector2(-44, -40)], true);
      for (let x = -46; x < 22; x += 9) g.lineStyle(1, 0x8a6a2a, 0.8).lineBetween(x, -38, x - 4, -20);
    }
    const art = hasArt ? scene.add.image(0, 44, 'obj_recruit_post').setOrigin(0.5, 1).setScale(0.5) : null;
    // 깃대 + 인주 깃발(글자는 오버레이)
    const pole = scene.add.graphics();
    pole.lineStyle(4, INK, 1).lineBetween(70, 34, 70, -86);
    pole.lineStyle(2, 0x6b4a2e, 1).lineBetween(70, 34, 70, -86);
    pole.fillStyle(0xe8c872, 1).fillCircle(70, -88, 3.5);
    // 인주 깃발: 금테 + 아래 톱니 + 먹 글자 募
    const cloth = scene.add.graphics();
    cloth.fillStyle(VERMILION, 1).fillPoints([new Phaser.Math.Vector2(0, 0), new Phaser.Math.Vector2(32, 0), new Phaser.Math.Vector2(32, 50), new Phaser.Math.Vector2(24, 44), new Phaser.Math.Vector2(16, 50), new Phaser.Math.Vector2(8, 44), new Phaser.Math.Vector2(0, 50)], true);
    cloth.lineStyle(2, 0xe8c872, 1).strokePoints([new Phaser.Math.Vector2(0, 0), new Phaser.Math.Vector2(32, 0), new Phaser.Math.Vector2(32, 50), new Phaser.Math.Vector2(24, 44), new Phaser.Math.Vector2(16, 50), new Phaser.Math.Vector2(8, 44), new Phaser.Math.Vector2(0, 50)], true);
    const glyph = scene.add.text(16, 22, '募', { fontFamily: FONT, fontSize: '21px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5);
    this.flag = scene.add.container(71, -84, [cloth, glyph]);
    this.pulse = scene.add.ellipse(0, 22, 170, 70, VERMILION, 0).setStrokeStyle(3, 0xe8c872, 0.9);
    this.gauge = scene.add.graphics();
    this.label = scene.add
      .text(0, 52, '', { fontFamily: FONT, fontSize: '13px', color: '#f4efe3', fontStyle: 'bold', backgroundColor: '#1b1713e6', padding: { x: 8, y: 4 }, align: 'center' })
      .setOrigin(0.5, 0);
    this.root = scene.add.container(def.x, def.y, [this.pulse, g, ...(art ? [art] : []), pole, this.flag, this.gauge, this.label]).setDepth(7);
    this.root.setSize(160, 150).setInteractive({ useHandCursor: true });
    this.root.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      onTap();
    });
    scene.tweens.add({ targets: this.pulse, scale: { from: 0.85, to: 1.08 }, alpha: { from: 1, to: 0 }, duration: 1200, repeat: -1 });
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
      this.gauge.fillStyle(INK, 0.45).slice(0, -6, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false).fillPath();
      this.gauge.lineStyle(3, 0xe8c872, 0.9).strokeCircle(0, -6, 30);
      this.label.setText(tl('{0} {1}초', [this.def.name, Math.ceil(this.cd)]));
    }
    if (st === this.state) return;
    this.state = st;
    this.pulse.setVisible(st === 'ready');
    this.flag.setScale(1, st === 'cooldown' ? 0.45 : 1); // 재사용 대기: 깃발 접힘
    this.root.setAlpha(st === 'poor' ? 0.6 : 1);
    if (st !== 'cooldown') {
      this.gauge.clear();
      this.label.setText(tl('{0} {1}금', [this.def.name, this.def.cost]));
    }
  }

  destroy() {
    this.root.destroy();
  }
}

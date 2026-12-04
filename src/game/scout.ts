// 첩보 예고 정식 UI(기획안 3-9·9장): 진입로 입구 척후 깃발
// 깃발 1회 탭 = 죽간형 예고 툴팁 + 다음 웨이브 경로 붉은 점선 3초, 2회 탭 = 출진(조기 호출)
import Phaser from 'phaser';
import type { Pt } from '../types';
import type { PathLine } from './path';
import { FONT } from './entities';
import { FONT_TITLE } from '../ui/theme';

const W = 1280;
const PREVIEW_MS = 3000;
const ARM_MS = 5000; // 두 번째 탭을 출진으로 받는 시간

export interface ScoutCtx {
  scene: Phaser.Scene;
  paths: PathLine[];
  airPaths: Set<number>;
  /** 예고 단계(준비·대기 중)인지 */
  active(): boolean;
  /** 깃발 아래 문구(웨이브·남은 시간·보너스) */
  label(): string;
  /** 진입로(경로 묶음) 예고 문구. 첫 줄은 제목 */
  intel(paths: number[]): string[];
  /** 다음 웨이브에 적이 있는 경로 */
  nextPaths(): Set<number>;
  /** 진입로 계열 아이콘(보병·기병·공중) */
  icons(paths: number[]): string;
  callWave(): void;
  blocked(): boolean;
}

interface Entry {
  paths: number[];
  at: Pt;
  air: boolean;
  flag: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  icons: Phaser.GameObjects.Text;
  hint: Phaser.GameObjects.Text;
}

export class ScoutSystem {
  entries: Entry[] = [];
  /** 탭 기록(실측): 예고 확인·깃발 출진 */
  peeks = 0;
  flagCalls = 0;
  private tip: Phaser.GameObjects.Container | null = null;
  private tipEntry: Entry | null = null;
  private tipAt = 0;
  private preview: Phaser.GameObjects.Graphics;
  private previewPaths: number[] = [];
  private previewAt = -1e9;

  constructor(private ctx: ScoutCtx) {
    const sc = ctx.scene;
    this.preview = sc.add.graphics().setDepth(45);
    // 진입로: 시작점이 같은 경로끼리 묶음
    const groups = new Map<string, number[]>();
    ctx.paths.forEach((L, i) => {
      const p = L.pointAt(0);
      const k = `${Math.round(p.x / 20)},${Math.round(p.y / 20)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(i);
    });
    for (const paths of groups.values()) {
      const L = ctx.paths[paths[0]];
      // 화면 안으로 들어온 첫 지점
      let d = 0;
      while (d < L.length && L.pointAt(d).x < 40) d += 4;
      const p = L.pointAt(d);
      const air = paths.every((i) => ctx.airPaths.has(i));
      this.entries.push(this.makeFlag(paths, { x: Math.max(64, p.x + 24), y: p.y }, air));
    }
    // 같은 높이 근처 깃발이 겹치지 않게
    this.entries.sort((a, b) => a.at.y - b.at.y);
    for (let i = 1; i < this.entries.length; i++) {
      const a = this.entries[i - 1];
      const b = this.entries[i];
      if (Math.abs(b.flag.y - a.flag.y) < 136) b.flag.y = a.flag.y + 136;
    }
  }

  private makeFlag(paths: number[], at: Pt, air: boolean): Entry {
    const sc = this.ctx.scene;
    const col = air ? 0x2f5f6a : 0x9a2a22;
    const pole = sc.add.rectangle(-34, 6, 4, 74, 0x3a2a1a);
    const cloth = sc.add.polygon(0, -10, [-32, -26, 38, -26, 30, -10, 38, 6, -32, 6], col).setStrokeStyle(2, 0xe8c872);
    const title = sc.add.text(2, -20, air ? '斥候·空' : '斥候', { fontFamily: FONT_TITLE, fontSize: '18px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5);
    const icons = sc.add.text(2, 20, '', { fontFamily: FONT, fontSize: '12px', color: '#2a2018', fontStyle: 'bold', backgroundColor: '#f3e9d2', padding: { x: 6, y: 2 } }).setOrigin(0.5);
    const label = sc.add.text(2, 44, '', { fontFamily: FONT, fontSize: '12px', color: '#f3e9d2', fontStyle: 'bold', backgroundColor: '#1b1713e6', padding: { x: 7, y: 3 }, align: 'center' }).setOrigin(0.5, 0);
    const hint = sc.add.text(2, -50, '', { fontFamily: FONT, fontSize: '12px', color: '#e8c872', fontStyle: 'bold', stroke: '#14110d', strokeThickness: 4 }).setOrigin(0.5);
    // 위쪽 진입로는 길 아래, 나머지는 길 위에 세움(상단 HUD에 가리지 않게)
    const fy = at.y < 230 ? at.y + 84 : at.y - 76;
    const flag = sc.add.container(at.x, fy, [pole, cloth, title, icons, label, hint]).setDepth(50).setSize(84, 70).setInteractive({ useHandCursor: true });
    sc.tweens.add({ targets: cloth, scaleX: { from: 1, to: 0.94 }, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const e: Entry = { paths, at, air, flag, label, icons, hint };
    flag.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.tap(e);
    });
    return e;
  }

  tap(e: Entry) {
    if (!this.ctx.active() || this.ctx.blocked()) return;
    const now = performance.now();
    if (this.tipEntry === e && now - this.tipAt < ARM_MS) {
      this.flagCalls++;
      this.closeTip();
      this.ctx.callWave();
      return;
    }
    this.peeks++;
    this.showTip(e);
    this.tipAt = now;
    const next = this.ctx.nextPaths();
    this.previewPaths = e.paths.filter((i) => next.has(i));
    this.previewAt = now;
  }

  private showTip(e: Entry) {
    this.closeTip();
    const sc = this.ctx.scene;
    const lines = this.ctx.intel(e.paths);
    const body = sc.add.text(0, 0, lines.slice(1).join('\n'), { fontFamily: FONT, fontSize: '15px', color: '#231f1c', lineSpacing: 5, wordWrap: { width: 330 } });
    const head = sc.add.text(0, 0, lines[0], { fontFamily: FONT, fontSize: '16px', color: '#7a1f1a', fontStyle: 'bold' });
    const foot = sc.add.text(0, 0, '깃발을 한 번 더 누르면 출진', { fontFamily: FONT, fontSize: '13px', color: '#5a4a30', fontStyle: 'bold' });
    const w = Math.max(head.width, body.width, foot.width) + 36;
    const h = head.height + body.height + foot.height + 40;
    // 죽간: 세로 대쪽 + 위아래 끈
    const g = sc.add.graphics();
    g.fillStyle(0x3a2a1a, 0.35).fillRoundedRect(5, 6, w, h, 6);
    g.fillStyle(0xe2cf9a, 1).fillRoundedRect(0, 0, w, h, 6);
    for (let x = 14; x < w - 6; x += 16) g.fillStyle(0xc9b27a, 0.6).fillRect(x, 4, 2, h - 8);
    g.lineStyle(3, 0x5a3a1a, 0.9).lineBetween(0, 10, w, 10).lineBetween(0, h - 10, w, h - 10);
    g.lineStyle(2, 0x7a1f1a, 1).strokeRoundedRect(0, 0, w, h, 6);
    head.setPosition(18, 16);
    body.setPosition(18, 20 + head.height);
    foot.setPosition(18, 24 + head.height + body.height);
    const fx = e.flag.x + 52;
    const x = Phaser.Math.Clamp(fx, 8, W - w - 8);
    const y = Phaser.Math.Clamp(e.flag.y - 40, 100, 720 - h - 90);
    this.tip = sc.add.container(x, y, [g, head, body, foot]).setDepth(96);
    this.tip.setScale(0.85).setAlpha(0);
    sc.tweens.add({ targets: this.tip, scale: 1, alpha: 1, duration: 140 });
    this.tipEntry = e;
  }

  closeTip() {
    this.tip?.destroy();
    this.tip = null;
    this.tipEntry = null;
  }

  /** 매 프레임(실시간): 깃발 표시·문구·경로 점선 */
  update() {
    const act = this.ctx.active();
    const label = act ? this.ctx.label() : '';
    const now = performance.now();
    const next = act ? this.ctx.nextPaths() : new Set<number>();
    for (const e of this.entries) {
      e.flag.setVisible(act);
      if (!act) continue;
      const has = e.paths.some((i) => next.has(i));
      e.label.setText(label);
      e.icons.setText(has ? this.ctx.icons(e.paths) : '적 없음');
      e.flag.setAlpha(has ? 1 : 0.55);
      const armed = this.tipEntry === e && now - this.tipAt < ARM_MS;
      e.hint.setText(armed ? '한 번 더 → 출진' : '탭: 척후 보고');
    }
    if (!act && this.tip) this.closeTip();
    if (this.tip && now - this.tipAt > ARM_MS + 3000) this.closeTip();
    this.drawPreview(now);
  }

  /** 다음 웨이브 경로: 흐르는 붉은 점선 3초 */
  private drawPreview(now: number) {
    const g = this.preview;
    g.clear();
    const el = now - this.previewAt;
    if (el > PREVIEW_MS || !this.previewPaths.length) return;
    const fade = el > PREVIEW_MS - 500 ? (PREVIEW_MS - el) / 500 : 1;
    const shift = (el / 1000) * 90; // 진행 방향으로 흐름
    for (const i of this.previewPaths) {
      const L = this.ctx.paths[i];
      const air = this.ctx.airPaths.has(i);
      for (let d = -40 + (shift % 40); d < L.length; d += 40) {
        const a = L.pointAt(Math.max(0, d));
        const b = L.pointAt(Math.max(0, Math.min(L.length, d + 22)));
        if (d + 22 <= 0) continue;
        g.lineStyle(11, 0x2a0a08, 0.55 * fade).lineBetween(a.x, a.y, b.x, b.y);
        g.lineStyle(6, air ? 0xff8a7a : 0xe8301e, 0.95 * fade).lineBetween(a.x, a.y, b.x, b.y);
      }
      // 끝 화살촉
      const e = L.pointAt(L.length - 4);
      const f = L.pointAt(Math.max(0, L.length - 30));
      const ang = Math.atan2(e.y - f.y, e.x - f.x);
      const tip = { x: Math.min(e.x, W - 14), y: e.y };
      g.fillStyle(0xe8301e, fade).fillTriangle(
        tip.x + Math.cos(ang) * 14,
        tip.y + Math.sin(ang) * 14,
        tip.x + Math.cos(ang + 2.4) * 16,
        tip.y + Math.sin(ang + 2.4) * 16,
        tip.x + Math.cos(ang - 2.4) * 16,
        tip.y + Math.sin(ang - 2.4) * 16,
      );
    }
  }
}

// 첩보 예고 정식 UI(기획안 3-9·9장): 진입로 입구 척후 패(牌)
// 패 윗부분(斥候 인장) 탭 = 죽간형 예고 툴팁 + 다음 웨이브 경로 붉은 점선 3초, 아래 「출진」 단추 탭 = 바로 출진(조기 호출)
// 2026-12-04 사용자 피드백: 깃발 아래 「출진 대기」 글자가 눌리지 않고 가려짐 → 누름 영역이 분명한 단추로 분리, 부지를 피해 배치
import Phaser from 'phaser';
import type { Pt } from '../types';
import type { PathLine } from './path';
import { FONT } from './entities';
import { FONT_TITLE } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const PREVIEW_MS = 3000;
const ARM_MS = 5000; // 예고 툴팁 유지 시간
const CW = 108; // 척후 패 크기
const CH = 78;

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
  /** 패가 가리면 안 되는 지점(부지·맵 오브젝트) */
  avoid?: Pt[];
}

interface Entry {
  paths: number[];
  at: Pt;
  air: boolean;
  flag: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  icons: Phaser.GameObjects.Text;
  hint: Phaser.GameObjects.Text;
  btn: Phaser.GameObjects.Container;
  glow: Phaser.GameObjects.Graphics;
  pointer: Phaser.GameObjects.Graphics;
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
    // 패 배치: 진입로 입구 가까이, 길(입구 ±40px)·부지·맵 오브젝트·다른 패·HUD를 가리지 않는 자리(입구 좌우 330px 안에서 탐색)
    this.entries.sort((a, b) => a.at.y - b.at.y);
    const placed: { x: number; y: number }[] = [];
    const avoid = ctx.avoid ?? [];
    // 지상 길 표본점(16px 간격): 패가 길(반폭 36px)을 덮지 않게
    const roadPts: Pt[] = [];
    ctx.paths.forEach((L, i) => {
      if (ctx.airPaths.has(i)) return;
      for (let d = 0; d < L.length; d += 16) roadPts.push(L.pointAt(d));
    });
    for (const e of this.entries) {
      let best = { x: CW / 2 + 10, y: e.at.y, s: Infinity };
      // 입구 기준 좌우 330px 안(왼쪽 진입 = 화면 왼쪽 띠, 위쪽 진입 = 입구 아래)
      const x0 = Math.max(CW / 2 + 8, e.at.x - 330), x1 = Math.min(1280 - CW / 2 - 8, e.at.x + 330);
      for (let x = x0; x <= x1; x += 12) {
        for (let y = 52 + CH / 2; y <= 712 - CH / 2; y += 4) {
          let bad = 0;
          // 입구 길(가로 띠)을 덮지 않게
          for (const q of roadPts) if (Math.abs(q.x - x) < CW / 2 + 34 && Math.abs(q.y - y) < CH / 2 + 34) bad += 60;
          for (const q of avoid) {
            const dx = Math.max(0, Math.abs(q.x - x) - CW / 2);
            const dy = Math.max(0, Math.abs(q.y - y) - CH / 2);
            if (Math.hypot(dx, dy * 1.4) < 38) bad += 300;
          }
          // 상단 안내 띠(가운데)·영웅 상태창(오른쪽 위)·계책 버튼(오른쪽 아래) 자리 피함
          if (y - CH / 2 < 100 && x + CW / 2 > 270 && x - CW / 2 < 1010) bad += 400;
          if (x + CW / 2 > 1090 && (y - CH / 2 < 380 || y + CH / 2 > 630)) bad += 1000;
          for (const p of placed) if (Math.abs(p.x - x) < CW + 8 && Math.abs(p.y - y) < CH + 8) bad += 1000;
          const sc = bad + Math.hypot(x - e.at.x, (y - e.at.y) * 1.2) * 0.5;
          if (sc < best.s) best = { x, y, s: sc };
        }
      }
      e.flag.setPosition(best.x, best.y);
      placed.push(best);
      this.drawPointer(e);
    }
  }

  /** 패에서 진입로 입구를 가리키는 꼬리 */
  private drawPointer(e: Entry) {
    const g = e.pointer;
    g.clear();
    const up = e.at.y < e.flag.y; // 입구가 패보다 위
    const y0 = up ? -CH / 2 : CH / 2;
    const ty = e.at.y - e.flag.y + (up ? 14 : -14);
    const tx = Phaser.Math.Clamp(e.at.x - e.flag.x, -CW / 2 + 10, CW / 2 - 10);
    if (Math.abs(ty - y0) <= 30) {
      g.fillStyle(0x1b1713, 0.92).fillTriangle(-10, y0, 10, y0, tx, ty);
      g.lineStyle(2, 0xe8c872, 1).lineBetween(-10, y0, tx, ty).lineBetween(10, y0, tx, ty);
    } else {
      // 멀면 가는 금줄 + 화살촉(길을 덜 가림)
      const ang = Math.atan2(ty - y0, tx);
      g.lineStyle(4, 0x14110d, 0.7).lineBetween(0, y0, tx, ty);
      g.lineStyle(2, 0xe8c872, 1).lineBetween(0, y0, tx, ty);
      g.fillStyle(0xe8c872, 1).fillTriangle(tx, ty, tx - Math.cos(ang - 0.45) * 10, ty - Math.sin(ang - 0.45) * 10, tx - Math.cos(ang + 0.45) * 10, ty - Math.sin(ang + 0.45) * 10);
    }
  }

  private makeFlag(paths: number[], at: Pt, air: boolean): Entry {
    const sc = this.ctx.scene;
    const red = air ? 0x2f5f6a : 0x9a2a22;
    const redHi = air ? 0x3f7a88 : 0xb8382c;
    const pointer = sc.add.graphics();
    // 패 몸체: 먹색 칠판 + 금테 + 안쪽 가는 선
    const g = sc.add.graphics();
    g.fillStyle(0x000000, 0.35).fillRoundedRect(-CW / 2 + 4, -CH / 2 + 5, CW, CH, 8);
    g.fillStyle(0x1b1713, 0.94).fillRoundedRect(-CW / 2, -CH / 2, CW, CH, 8);
    g.lineStyle(2, 0xe8c872, 1).strokeRoundedRect(-CW / 2, -CH / 2, CW, CH, 8);
    g.lineStyle(1, 0xe8c872, 0.35).strokeRoundedRect(-CW / 2 + 4, -CH / 2 + 4, CW - 8, CH - 8, 6);
    // 윗부분: 인주 인장 + 「척후 보고」 + 적 계열
    const seal = sc.add.graphics();
    seal.fillStyle(red, 1).fillRoundedRect(-CW / 2 + 7, -CH / 2 + 6, 24, 24, 3);
    seal.lineStyle(1.2, 0xf3e9d2, 0.8).strokeRoundedRect(-CW / 2 + 9, -CH / 2 + 8, 20, 20, 2);
    const sealTx = sc.add.text(-CW / 2 + 19, -CH / 2 + 18, air ? '空' : '斥', { fontFamily: FONT_TITLE, fontSize: '15px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5);
    const head = sc.add.text(-CW / 2 + 36, -CH / 2 + 5, air ? tl('척후·공중 ▸') : tl('척후 보고 ▸'), { fontFamily: FONT, fontSize: '11px', color: '#e8c872', fontStyle: 'bold' });
    const icons = sc.add.text(-CW / 2 + 36, -CH / 2 + 19, '', { fontFamily: FONT, fontSize: '10px', color: '#f3e9d2', fixedWidth: CW - 40 });
    const hint = sc.add.text(0, -CH / 2 - 12, '', { fontFamily: FONT, fontSize: '11px', color: '#e8c872', fontStyle: 'bold', stroke: '#14110d', strokeThickness: 4 }).setOrigin(0.5);
    const top = sc.add.zone(0, -CH / 2 + 17, CW, 34).setInteractive({ useHandCursor: true });
    // 아래: 「출진」 단추(따로 누름 영역)
    const bw = CW - 12;
    const bh = 36;
    const by = CH / 2 - bh / 2 - 6;
    const bgfx = sc.add.graphics();
    const drawBtn = (hover: boolean) => {
      bgfx.clear();
      bgfx.fillStyle(0x000000, 0.4).fillRoundedRect(-bw / 2 + 2, -bh / 2 + 3, bw, bh, 6);
      bgfx.fillStyle(hover ? redHi : red, 1).fillRoundedRect(-bw / 2, -bh / 2, bw, bh, 6);
      bgfx.fillStyle(0xffffff, 0.12).fillRoundedRect(-bw / 2 + 3, -bh / 2 + 3, bw - 6, bh / 2 - 3, 4);
      bgfx.lineStyle(2, 0xe8c872, 1).strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, 6);
    };
    drawBtn(false);
    const btnTx = sc.add.text(0, -6, tl('출진'), { fontFamily: FONT_TITLE, fontSize: '17px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5);
    const label = sc.add.text(0, 10, '', { fontFamily: FONT, fontSize: '10px', color: '#f3e9d2' }).setOrigin(0.5);
    const glow = sc.add.graphics();
    glow.lineStyle(3, 0xffe9a8, 1).strokeRoundedRect(-bw / 2 - 3, -bh / 2 - 3, bw + 6, bh + 6, 8);
    const hit = sc.add.zone(0, 0, bw + 6, bh + 6).setInteractive({ useHandCursor: true });
    const btn = sc.add.container(0, by, [glow, bgfx, btnTx, label, hit]);
    sc.tweens.add({ targets: glow, alpha: { from: 0.9, to: 0.1 }, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const flag = sc.add.container(CW / 2 + 10, at.y, [pointer, g, seal, sealTx, head, icons, hint, top, btn]).setDepth(50);
    const e: Entry = { paths, at, air, flag, label, icons, hint, btn, glow, pointer };
    top.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.tap(e);
    });
    hit.on('pointerover', () => drawBtn(true));
    hit.on('pointerout', () => {
      drawBtn(false);
      btn.setScale(1);
    });
    hit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      btn.setScale(0.95);
      this.march();
    });
    hit.on('pointerup', () => btn.setScale(1));
    return e;
  }

  /** 「출진」 단추: 바로 출진 */
  march() {
    if (!this.ctx.active() || this.ctx.blocked()) return;
    this.flagCalls++;
    this.closeTip();
    this.ctx.callWave();
  }

  /** 윗부분(斥候) 탭: 예고 툴팁 + 경로 점선 */
  tap(e: Entry) {
    if (!this.ctx.active() || this.ctx.blocked()) return;
    const now = performance.now();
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
    const foot = sc.add.text(0, 0, tl('아래 「출진」 단추를 누르면 바로 출진'), { fontFamily: FONT, fontSize: '13px', color: '#5a4a30', fontStyle: 'bold' });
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
    const fx = e.flag.x + CW / 2 + 14;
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
      e.icons.setText(has ? this.ctx.icons(e.paths) || tl('적 있음') : tl('적 없음'));
      e.flag.setAlpha(has ? 1 : 0.7);
      e.glow.setVisible(has);
      const open = this.tipEntry === e && now - this.tipAt < ARM_MS;
      e.hint.setText(open ? tl('경로 표시 중') : '');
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

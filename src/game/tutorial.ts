// 1-1 단계별 튜토리얼(조작 안내): 대상 강조(금빛 테두리·주변 어둡게) + 안내 말풍선 + 건너뛰기
// - info: 전투를 멈추고 설명 → 「다음」(스페이스·엔터)
// - act : 전투는 그대로, 대상을 강조하고 플레이어가 직접 해 보면 다음으로(예: 망루 건설)
// - note: 다른 창(적 정보 카드·일기토 신청 창) 옆에 붙는 보조 설명. 그 창이 닫히면 끝
// 처음 1회만 표시(save.settings.tutorialDone). 설정 「튜토리얼 다시 보기」로 재시청. 밸런스 수치는 건드리지 않음
import Phaser from 'phaser';
import { sfx } from './audio';
import { loadSave, writeSave } from './save';
import { C, CSS, FONT, FONT_TITLE, UiButton, drawFrame } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const H = 720;
const DEPTH = 400;
const BW = 380; // 말풍선 너비
/** 화자 초상 텍스처 키(GameScene preload, public/ui/advisor_jian_yong.png) */
export const PORTRAIT = 'advisor_jian_yong';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TutStep {
  id: string;
  kind: 'info' | 'act' | 'note';
  title: string;
  text: () => string;
  /** 강조 대상(매 프레임 다시 계산 — 움직이는 장수·적장도 따라감). 없으면 화면 가운데 말풍선 */
  target?: () => Rect | null;
  /** 말풍선 고정 위치(대상 대신) */
  at?: () => { x: number; y: number };
  /** 시작 조건(없으면 바로) */
  trigger?: () => boolean;
  /** act·note 완료 조건 */
  done?: () => boolean;
  /** 이번 판에 해당 없음 → 건너뜀 */
  skipIf?: () => boolean;
  /** 먼저 끝나야 하는 단계 id */
  after?: string[];
  /** act 단계에 「다음」 단추도 둠(해 보지 않아도 넘어갈 수 있음) */
  optional?: boolean;
}

export interface TutHost {
  scene: Phaser.Scene;
  /** 막는 안내(info)를 띄워도 되는지: 다른 창·일기토·종료 상태가 아님 */
  canBlock(): boolean;
  toast(msg: string, secs?: number): void;
  /** 봇 실측 중이면 표시하지 않음 */
  bot(): boolean;
  /** 말풍선이 가리면 안 되는 영역(열린 건설 메뉴 등) */
  avoid?(): Rect[];
}

export function tutorialDone(): boolean {
  return !!loadSave().settings.tutorialDone;
}

export function setTutorialDone(v: boolean) {
  loadSave().settings.tutorialDone = v;
  writeSave();
}

export class Tutorial {
  /** 전투 정지 중(info 단계) */
  holding = false;
  finished = false;
  private steps: TutStep[];
  private done = new Set<string>();
  private skipped = new Set<string>();
  private cur: TutStep | null = null;
  private layer: Phaser.GameObjects.Container;
  private dim: Phaser.GameObjects.Graphics;
  private ring: Phaser.GameObjects.Graphics;
  private tail: Phaser.GameObjects.Graphics;
  private blocker: Phaser.GameObjects.Zone;
  private bubble: Phaser.GameObjects.Container | null = null;
  private bubbleH = 0;
  private side: 'below' | 'above' | 'right' | 'left' | null = null;
  private shownAt = 0;
  /** 표시 순번(n / 전체) */
  private shownCount = 0;

  constructor(private host: TutHost, steps: TutStep[]) {
    this.steps = steps;
    const sc = host.scene;
    this.layer = sc.add.container(0, 0).setDepth(DEPTH);
    this.dim = sc.add.graphics();
    this.ring = sc.add.graphics();
    this.tail = sc.add.graphics();
    this.blocker = sc.add.zone(W / 2, H / 2, W, H).setInteractive();
    this.blocker.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    this.blocker.disableInteractive();
    this.layer.add([this.blocker, this.dim, this.ring, this.tail]);
  }

  /** 스페이스·엔터: info 단계 다음 */
  next() {
    if (!this.cur || this.cur.kind === 'note') return;
    if (this.cur.kind === 'act' && !this.cur.optional) return;
    this.finishStep();
  }

  /** 건너뛰기: 남은 안내 모두 생략 + 다시 보지 않음 */
  skip() {
    this.close();
    this.markDone();
    this.host.toast(tl('튜토리얼을 건너뛰었습니다 · 설정에서 다시 볼 수 있습니다'), 3);
  }

  /** 전투 종료(승리·패배): 이후 다시 띄우지 않음 */
  end() {
    this.close();
    if (!this.host.bot()) this.markDone();
  }

  private markDone() {
    this.finished = true;
    this.holding = false;
    setTutorialDone(true);
  }

  private close() {
    this.cur = null;
    this.holding = false;
    this.finished = true;
    this.bubble?.destroy();
    this.bubble = null;
    this.layer.destroy();
  }

  private finishStep() {
    if (!this.cur) return;
    this.done.add(this.cur.id);
    this.cur = null;
    this.holding = false;
    this.bubble?.destroy();
    this.bubble = null;
    this.dim.clear();
    this.ring.clear();
    this.tail.clear();
    this.blocker.disableInteractive();
    sfx(this.host.scene, 'ui_click');
    if (this.steps.every((s) => this.done.has(s.id))) {
      this.close();
      this.markDone();
      this.host.toast(tl('튜토리얼 완료 · 설정에서 다시 볼 수 있습니다'), 3);
    }
  }

  /** 매 프레임(실시간) */
  update() {
    if (this.finished) return;
    if (this.host.bot()) {
      this.close();
      return;
    }
    if (!this.cur) this.pick();
    const s = this.cur;
    if (!s) return;
    if (s.kind !== 'info' && s.done?.()) {
      this.finishStep();
      return;
    }
    this.draw(s);
  }

  /** 다음에 보여 줄 단계: 목록 순서대로, 선행 단계가 끝났고 시작 조건이 맞는 첫 단계 */
  private pick() {
    for (const s of this.steps) {
      if (this.done.has(s.id)) continue;
      if (s.skipIf?.()) {
        this.done.add(s.id);
        this.skipped.add(s.id);
        continue;
      }
      if (s.after && !s.after.every((id) => this.done.has(id))) continue;
      if (s.trigger && !s.trigger()) continue;
      if (s.kind === 'info' && !this.host.canBlock()) continue;
      this.start(s);
      return;
    }
    if (this.steps.every((s) => this.done.has(s.id))) {
      this.close();
      this.markDone();
    }
  }

  private start(s: TutStep) {
    this.cur = s;
    this.shownCount++;
    this.shownAt = this.host.scene.time.now;
    this.side = null;
    this.holding = s.kind === 'info';
    if (this.holding) this.blocker.setInteractive();
    this.buildBubble(s);
    sfx(this.host.scene, 'ui_click');
  }

  // ───────── 말풍선 ─────────
  private buildBubble(s: TutStep) {
    const sc = this.host.scene;
    const items: Phaser.GameObjects.GameObject[] = [];
    const pad = 16;
    const HEAD = 92; // 머리(초상) 높이
    const body = sc.add.text(pad, HEAD + 8, s.text(), { fontFamily: FONT, fontSize: '15px', color: CSS.paper, lineSpacing: 5, wordWrap: { width: BW - pad * 2, useAdvancedWrap: true } });
    const hasNext = s.kind === 'info' || (s.kind === 'act' && !!s.optional);
    const foot = HEAD + 8 + body.height + 14;
    const bh = foot + (hasNext || s.kind !== 'note' ? 44 : 34);
    this.bubbleH = bh;
    if (sc.textures.exists('ui_lacquer')) items.push(sc.add.tileSprite(0, 0, BW, bh, 'ui_lacquer').setOrigin(0));
    items.push(sc.add.rectangle(0, 0, BW, bh, C.ink, 0.62).setOrigin(0).setInteractive());
    const fr = sc.add.graphics();
    fr.fillStyle(0x000000, 0.35).fillRect(5, bh, BW - 2, 5);
    drawFrame(fr, 0, 0, BW, bh, C.gold);
    items.push(fr);
    // 머리 왼쪽 위: 간옹(簡雍, 유비의 고향 친구·탁현 출신 막료) 초상 + 금테 + 인주 인장(簡)
    const P = 70;
    const px = 12;
    const py = 11;
    const pf = sc.add.graphics();
    pf.fillStyle(0x0d0b09, 1).fillRect(px - 3, py - 3, P + 6, P + 6);
    items.push(pf);
    if (sc.textures.exists(PORTRAIT)) {
      const im = sc.add.image(px + P / 2, py + P / 2, PORTRAIT);
      im.setScale(P / im.width);
      items.push(im);
    }
    const pl = sc.add.graphics();
    pl.lineStyle(2, C.gold, 1).strokeRect(px - 2, py - 2, P + 4, P + 4);
    pl.lineStyle(1, C.goldHi, 0.4).strokeRect(px + 1, py + 1, P - 2, P - 2);
    pl.fillStyle(C.verm, 1).fillRect(px + P - 14, py + P - 14, 20, 20);
    pl.lineStyle(1, 0xf3e9d2, 0.6).strokeRect(px + P - 12, py + P - 12, 16, 16);
    items.push(pl);
    items.push(sc.add.text(px + P - 4, py + P - 4, '簡', { fontFamily: FONT_TITLE, fontSize: '13px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5));
    const tx = px + P + 16;
    items.push(sc.add.text(tx, 20, s.title, { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.gold, fontStyle: 'bold', wordWrap: { width: BW - tx - pad } }));
    const total = this.steps.filter((x) => !this.skipped.has(x.id) && !x.skipIf?.()).length;
    items.push(sc.add.text(tx, 54, tl('간옹 · 유비의 고향 친구'), { fontFamily: FONT, fontSize: '12px', color: CSS.dim }));
    items.push(sc.add.text(BW - pad, 56, `${this.shownCount}/${Math.max(total, this.shownCount)}`, { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setOrigin(1, 0));
    items.push(sc.add.graphics().lineStyle(1, C.gold, 0.3).lineBetween(pad, HEAD, BW - pad, HEAD));
    items.push(body);
    // 아래: 건너뛰기(왼쪽) · 할 일 또는 다음(오른쪽)
    const fy = foot + (bh - foot) / 2 - 2;
    const skip = sc.add.text(pad, fy, tl('튜토리얼 건너뛰기'), { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
    skip.on('pointerover', () => skip.setColor(CSS.verm));
    skip.on('pointerout', () => skip.setColor(CSS.mute));
    skip.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.skip();
    });
    items.push(skip);
    if (hasNext) {
      const b = new UiButton(sc, BW - pad, fy, s.kind === 'info' ? 118 : 96, 32, s.kind === 'info' ? tl('다음 ▸ (스페이스)') : tl('다음 ▸'), () => this.finishStep(), { origin: 'right', size: 13, tone: s.kind === 'info' ? 'verm' : 'ink', depth: 1 });
      items.push(...[b.tile, b.bg, b.text].filter((o): o is NonNullable<typeof o> => o != null));
    }
    if (s.kind === 'act') {
      const t = sc.add.text(hasNext ? BW - pad - 106 : BW - pad, fy, tl('▶ 직접 해 보십시오'), { fontFamily: FONT, fontSize: '13px', color: CSS.jade, fontStyle: 'bold' }).setOrigin(1, 0.5);
      items.push(t);
      sc.tweens.add({ targets: t, alpha: { from: 1, to: 0.45 }, duration: 700, yoyo: true, repeat: -1 });
    }
    this.bubble = sc.add.container(0, 0, items);
    this.layer.add(this.bubble);
    this.bubble.setAlpha(0);
    sc.tweens.add({ targets: this.bubble, alpha: 1, duration: 160 });
  }

  /** 말풍선 위치: 대상 아래 → 위 → 오른쪽 → 왼쪽 중 화면 안에 들어가고 대상을 가리지 않는 곳(직전 자리 유지 우선) */
  private place(t: Rect | null, s: TutStep): { x: number; y: number } {
    const bh = this.bubbleH;
    if (s.at) {
      const a = s.at();
      return { x: Phaser.Math.Clamp(a.x, 6, W - BW - 6), y: Phaser.Math.Clamp(a.y, 6, H - bh - 8) };
    }
    if (!t) return { x: W / 2 - BW / 2, y: H / 2 - bh / 2 };
    const g = 22;
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    const cand: Record<string, { x: number; y: number }> = {
      below: { x: cx - BW / 2, y: t.y + t.h + g },
      above: { x: cx - BW / 2, y: t.y - g - bh },
      right: { x: t.x + t.w + g, y: cy - bh / 2 },
      left: { x: t.x - g - BW, y: cy - bh / 2 },
    };
    const avoid = this.host.avoid?.() ?? [];
    // 위·아래 자리가 피할 영역(건설 메뉴 등)과 겹치면 그 영역 바깥으로 밀어냄
    for (const k of ['below', 'above'] as const) {
      const p = cand[k];
      for (const r of avoid) {
        const x = Phaser.Math.Clamp(p.x, 6, W - BW - 6);
        if (x < r.x + r.w && x + BW > r.x && p.y < r.y + r.h && p.y + bh > r.y) p.y = k === 'below' ? r.y + r.h + 10 : r.y - 10 - bh;
      }
    }
    const fits = (k: string) => {
      const p = cand[k];
      const inside = k === 'below' || k === 'above' ? p.y >= 6 && p.y + bh <= H - 6 : p.x >= 6 && p.x + BW <= W - 6;
      if (!inside) return false;
      const x = Phaser.Math.Clamp(p.x, 6, W - BW - 6);
      const y = Phaser.Math.Clamp(p.y, 6, H - bh - 6);
      return !avoid.some((a) => x < a.x + a.w && x + BW > a.x && y < a.y + a.h && y + bh > a.y);
    };
    const order = ['below', 'above', 'right', 'left'] as const;
    const side = this.side && fits(this.side) ? this.side : order.find(fits) ?? 'below';
    this.side = side;
    const p = cand[side];
    return { x: Phaser.Math.Clamp(p.x, 6, W - BW - 6), y: Phaser.Math.Clamp(p.y, 6, H - bh - 6) };
  }

  private draw(s: TutStep) {
    const t = s.target?.() ?? null;
    const pad = 6;
    const r = t ? { x: t.x - pad, y: t.y - pad, w: t.w + pad * 2, h: t.h + pad * 2 } : null;
    const p = this.place(r, s);
    this.bubble?.setPosition(Math.round(p.x), Math.round(p.y));
    const k = 0.5 + 0.5 * Math.sin((this.host.scene.time.now - this.shownAt) / 260);
    // 어둡게(info만): 대상 자리만 뚫음
    this.dim.clear();
    if (s.kind === 'info') {
      this.dim.fillStyle(0x000000, 0.55);
      if (r) {
        this.dim.fillRect(0, 0, W, Math.max(0, r.y));
        this.dim.fillRect(0, r.y + r.h, W, Math.max(0, H - r.y - r.h));
        this.dim.fillRect(0, r.y, Math.max(0, r.x), r.h);
        this.dim.fillRect(r.x + r.w, r.y, Math.max(0, W - r.x - r.w), r.h);
      } else this.dim.fillRect(0, 0, W, H);
    }
    // 금빛 테두리(맥박)
    this.ring.clear();
    this.tail.clear();
    if (!r) return;
    this.ring.lineStyle(7, C.goldHi, 0.18 + 0.2 * k).strokeRoundedRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 10);
    this.ring.lineStyle(2.5, C.goldHi, 0.65 + 0.35 * k).strokeRoundedRect(r.x, r.y, r.w, r.h, 8);
    // 말풍선 꼬리: 말풍선 가장자리 → 대상 테두리
    if (s.at) return;
    const bx = p.x;
    const by = p.y;
    const bh = this.bubbleH;
    let a: { x: number; y: number };
    let b: { x: number; y: number };
    const tx = Phaser.Math.Clamp(r.x + r.w / 2, bx + 24, bx + BW - 24);
    const ty = Phaser.Math.Clamp(r.y + r.h / 2, by + 20, by + bh - 20);
    if (this.side === 'below') {
      a = { x: tx, y: by };
      b = { x: Phaser.Math.Clamp(tx, r.x + 8, r.x + r.w - 8), y: r.y + r.h };
    } else if (this.side === 'above') {
      a = { x: tx, y: by + bh };
      b = { x: Phaser.Math.Clamp(tx, r.x + 8, r.x + r.w - 8), y: r.y };
    } else if (this.side === 'right') {
      a = { x: bx, y: ty };
      b = { x: r.x + r.w, y: Phaser.Math.Clamp(ty, r.y + 8, r.y + r.h - 8) };
    } else {
      a = { x: bx + BW, y: ty };
      b = { x: r.x, y: Phaser.Math.Clamp(ty, r.y + 8, r.y + r.h - 8) };
    }
    const vert = this.side === 'below' || this.side === 'above';
    const w2 = 9;
    this.tail.fillStyle(C.ink, 0.95);
    this.tail.fillTriangle(vert ? a.x - w2 : a.x, vert ? a.y : a.y - w2, vert ? a.x + w2 : a.x, vert ? a.y : a.y + w2, b.x, b.y);
    this.tail.lineStyle(1.5, C.gold, 0.95);
    this.tail.lineBetween(vert ? a.x - w2 : a.x, vert ? a.y : a.y - w2, b.x, b.y);
    this.tail.lineBetween(vert ? a.x + w2 : a.x, vert ? a.y : a.y + w2, b.x, b.y);
    this.tail.fillStyle(C.goldHi, 0.6 + 0.4 * k).fillCircle(b.x, b.y, 4);
  }
}

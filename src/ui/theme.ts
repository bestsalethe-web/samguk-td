import Phaser from 'phaser';

/**
 * 공통 UI 스타일(수묵 칠기 테마): 먹색 바탕 + 금색 테두리 + 인주 강조.
 * 화면별 UI는 이 파일의 색·글꼴·frame/UiButton 을 써서 통일한다.
 */
export const FONT = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic",sans-serif';
/** 제목·숫자 강조용 붓글씨 느낌 세리프 */
export const FONT_TITLE = '"Gowun Batang","Noto Serif KR","Batang",serif';

export const C = {
  ink: 0x1b1713,
  ink2: 0x2a231c,
  ink3: 0x3a3026,
  gold: 0xc9a24f,
  goldHi: 0xe8c872,
  verm: 0xb23a2e,
  vermHi: 0xd4503f,
  jade: 0x4f7a52,
  jadeHi: 0x6a9a62,
  paper: 0xf3e9d2,
  hp: 0x8fcf6a,
  hpBg: 0x0d0b09,
};
export const CSS = {
  paper: '#f3e9d2',
  dim: '#b8a98c',
  mute: '#8a7f6a',
  gold: '#e8c872',
  verm: '#e0604f',
  jade: '#9fd08a',
  ink: '#1b1713',
};

/** 액자 패널: 먹색 바탕 + 금 테두리 2겹 + 모서리 장식. bg 는 setFillStyle 로 상태색 변경 가능 */
export function frame(
  sc: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  o: { depth?: number; alpha?: number; accent?: number; fill?: number; corners?: boolean } = {},
) {
  const depth = o.depth ?? 85;
  const bg = sc.add.rectangle(x, y, w, h, o.fill ?? C.ink, o.alpha ?? 0.9).setOrigin(0).setDepth(depth);
  const g = sc.add.graphics().setDepth(depth + 0.5);
  drawFrame(g, x, y, w, h, o.accent ?? C.gold, o.corners ?? true);
  return { bg, deco: g };
}

export function drawFrame(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, accent: number, corners = true) {
  g.clear();
  g.lineStyle(1.5, accent, 0.95).strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.lineStyle(1, accent, 0.3).strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);
  if (corners) {
    const k = Math.min(9, w / 6, h / 6);
    g.fillStyle(accent, 1);
    for (const [cx, cy, sx, sy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1],
    ]) {
      g.fillRect(sx > 0 ? cx : cx - k, sy > 0 ? cy : cy - 3, k, 3);
      g.fillRect(sx > 0 ? cx : cx - 3, sy > 0 ? cy : cy - k, 3, k);
    }
  }
}

type Tone = 'ink' | 'jade' | 'verm' | 'gold';
const TONE: Record<Tone, { fill: number; hover: number; line: number; text: string }> = {
  ink: { fill: C.ink2, hover: C.ink3, line: C.gold, text: CSS.paper },
  jade: { fill: 0x2f4a32, hover: 0x3b5c3e, line: C.jadeHi, text: '#e6f3dc' },
  verm: { fill: 0x6a231c, hover: 0x842c23, line: C.vermHi, text: '#fbe3da' },
  gold: { fill: 0x5a4520, hover: 0x6e5428, line: C.goldHi, text: '#fff1c8' },
};

/** 버튼: 사각 칠기 판 + 금 테두리, 눌림·호버 효과. setText 로 글자 변경 */
export class UiButton {
  bg: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
  private tone: Tone;
  private enabled = true;
  constructor(
    sc: Phaser.Scene,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    cb: () => void,
    o: { depth?: number; tone?: Tone; size?: number; origin?: 'left' | 'right' | 'center' } = {},
  ) {
    this.tone = o.tone ?? 'ink';
    const t = TONE[this.tone];
    const depth = o.depth ?? 91;
    const ox = o.origin === 'right' ? 1 : o.origin === 'left' ? 0 : 0.5;
    this.bg = sc.add.rectangle(x, y, w, h, t.fill, 0.95).setOrigin(ox, 0.5).setStrokeStyle(1.2, t.line, 0.85).setDepth(depth).setInteractive({ useHandCursor: true });
    const cx = x + (0.5 - ox) * w;
    this.text = sc.add.text(cx, y, label, { fontFamily: FONT, fontSize: `${o.size ?? 14}px`, color: t.text, fontStyle: 'bold', align: 'center' }).setOrigin(0.5).setDepth(depth + 1);
    this.bg.on('pointerover', () => this.enabled && this.bg.setFillStyle(TONE[this.tone].hover, 0.98));
    this.bg.on('pointerout', () => this.bg.setFillStyle(TONE[this.tone].fill, 0.95));
    this.bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev?.stopPropagation?.();
      if (!this.enabled) return;
      this.text.setY(y + 1);
      sc.time.delayedCall(90, () => this.text.setY(y));
      cb();
    });
  }
  setText(s: string) {
    this.text.setText(s);
    return this;
  }
  setTone(tone: Tone) {
    this.tone = tone;
    const t = TONE[tone];
    this.bg.setFillStyle(t.fill, 0.95).setStrokeStyle(1.2, t.line, 0.85);
    this.text.setColor(t.text);
    return this;
  }
  setEnabled(on: boolean) {
    this.enabled = on;
    this.bg.setAlpha(on ? 1 : 0.5);
    this.text.setAlpha(on ? 1 : 0.55);
    return this;
  }
  setVisible(v: boolean) {
    this.bg.setVisible(v);
    this.text.setVisible(v);
    return this;
  }
  destroy() {
    this.bg.destroy();
    this.text.destroy();
  }
}

/** 지도 위 글자(먹 테두리) */
export function mapLabel(size: number, color: string = CSS.paper): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: 'bold', stroke: '#14110d', strokeThickness: Math.max(3, Math.round(size / 4)) };
}

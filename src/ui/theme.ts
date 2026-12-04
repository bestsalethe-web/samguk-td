import Phaser from 'phaser';
import { sfx } from '../game/audio';
import { LANG, type Lang } from '../i18n';

/**
 * 공통 UI 스타일(수묵 칠기 테마): 먹색 바탕 + 금색 테두리 + 인주 강조.
 * 화면별 UI는 이 파일의 색·글꼴·frame/UiButton 을 써서 통일한다.
 */
const KO_SANS = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic"';
const KO_SERIF = '"Gowun Batang","Noto Serif KR","Batang"';
/** 언어별 글꼴(한국어·영어 = Noto Sans KR/Gowun Batang, 중국어 간체 = Noto SC, 일본어 = Noto JP). 웹 글꼴은 main.ts에서 로드 */
export const LANG_FONT: Record<Lang, string> = {
  ko: `${KO_SANS},sans-serif`,
  en: `${KO_SANS},sans-serif`,
  zh: '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif',
  ja: '"Noto Sans JP","Yu Gothic","Hiragino Sans","Meiryo",sans-serif',
};
const LANG_FONT_TITLE: Record<Lang, string> = {
  ko: `${KO_SERIF},serif`,
  en: `${KO_SERIF},serif`,
  zh: '"Noto Serif SC","SimSun","Songti SC",serif',
  ja: '"Noto Serif JP","Yu Mincho","Hiragino Mincho ProN",serif',
};
export const FONT = LANG_FONT[LANG];
/** 이 언어의 웹 글꼴 [본문, 제목] 이름(document.fonts.load 용) */
export const WEB_FONTS: [string, string] = ({ ko: ['Noto Sans KR', 'Gowun Batang'], en: ['Noto Sans KR', 'Gowun Batang'], zh: ['Noto Sans SC', 'Noto Serif SC'], ja: ['Noto Sans JP', 'Noto Serif JP'] } as Record<Lang, [string, string]>)[LANG];
/** 제목·숫자 강조용 붓글씨 느낌 세리프 */
export const FONT_TITLE = LANG_FONT_TITLE[LANG];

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

/** 절차 생성 UI 질감(칠기 나무결·한지). 장면 create 첫 줄에서 호출 */
export function ensureUiTextures(sc: Phaser.Scene) {
  if (!sc.textures.exists('ui_lacquer')) {
    const S = 256;
    const cv = sc.textures.createCanvas('ui_lacquer', S, S)!;
    const ctx = cv.getContext();
    ctx.fillStyle = '#211a14';
    ctx.fillRect(0, 0, S, S);
    // 나무결: 가로로 흐르는 물결 줄무늬(이음매 없게 가로 주기 = S)
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 70; k++) {
      const y0 = rnd() * S;
      const amp = 1 + rnd() * 4;
      const ph = rnd() * Math.PI * 2;
      const light = rnd() < 0.5;
      ctx.strokeStyle = light ? `rgba(120,86,52,${0.06 + rnd() * 0.08})` : `rgba(0,0,0,${0.1 + rnd() * 0.12})`;
      ctx.lineWidth = 0.6 + rnd() * 1.8;
      ctx.beginPath();
      for (let x = 0; x <= S; x += 4) {
        const y = y0 + Math.sin((x / S) * Math.PI * 2 * (1 + Math.floor(rnd() * 0.0 + 1)) + ph) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 미세 입자
    const img = ctx.getImageData(0, 0, S, S);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rnd() - 0.5) * 10;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    cv.refresh();
  }
  if (!sc.textures.exists('ui_paper')) {
    const S = 256;
    const cv = sc.textures.createCanvas('ui_paper', S, S)!;
    const ctx = cv.getContext();
    ctx.fillStyle = '#e9dcbc';
    ctx.fillRect(0, 0, S, S);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 160; k++) {
      ctx.strokeStyle = `rgba(150,120,70,${0.05 + rnd() * 0.08})`;
      ctx.lineWidth = 0.5 + rnd();
      const x = rnd() * S;
      const y = rnd() * S;
      const a = rnd() * Math.PI;
      const l = 6 + rnd() * 22;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    cv.refresh();
  }
}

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
  const a = o.alpha ?? 0.9;
  if (sc.textures.exists('ui_lacquer')) sc.add.tileSprite(x, y, w, h, 'ui_lacquer').setOrigin(0).setDepth(depth - 0.1).setAlpha(a);
  // bg: 상태색(호버·선택) 칠. 나무결이 비치도록 반투명
  const bg = sc.add.rectangle(x, y, w, h, o.fill ?? C.ink, a * 0.55).setOrigin(0).setDepth(depth);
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
  tile: Phaser.GameObjects.TileSprite | null = null;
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
    if (sc.textures.exists('ui_lacquer')) this.tile = sc.add.tileSprite(x, y, w, h, 'ui_lacquer').setOrigin(ox, 0.5).setDepth(depth - 0.1);
    this.bg = sc.add.rectangle(x, y, w, h, t.fill, 0.72).setOrigin(ox, 0.5).setStrokeStyle(1.2, t.line, 0.85).setDepth(depth).setInteractive({ useHandCursor: true });
    const cx = x + (0.5 - ox) * w;
    this.text = sc.add.text(cx, y, label, { fontFamily: FONT, fontSize: `${o.size ?? 14}px`, color: t.text, fontStyle: 'bold', align: 'center' }).setOrigin(0.5).setDepth(depth + 1);
    fitText(this.text, w - 10);
    this.bg.on('pointerover', () => this.enabled && this.bg.setFillStyle(TONE[this.tone].hover, 0.85));
    this.bg.on('pointerout', () => this.bg.setFillStyle(TONE[this.tone].fill, 0.72));
    this.bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev?.stopPropagation?.();
      if (!this.enabled) return;
      sfx(sc, 'ui_click');
      this.text.setY(y + 1);
      sc.time.delayedCall(90, () => this.text.setY(y));
      cb();
    });
  }
  setText(s: string) {
    this.text.setScale(1).setText(s);
    fitText(this.text, this.bg.width - 10);
    return this;
  }
  setTone(tone: Tone) {
    this.tone = tone;
    const t = TONE[tone];
    this.bg.setFillStyle(t.fill, 0.72).setStrokeStyle(1.2, t.line, 0.85);
    this.text.setColor(t.text);
    return this;
  }
  setEnabled(on: boolean) {
    this.enabled = on;
    this.bg.setAlpha(on ? 1 : 0.5);
    this.tile?.setAlpha(on ? 1 : 0.5);
    this.text.setAlpha(on ? 1 : 0.55);
    return this;
  }
  setVisible(v: boolean) {
    this.tile?.setVisible(v);
    this.bg.setVisible(v);
    this.text.setVisible(v);
    return this;
  }
  destroy() {
    this.tile?.destroy();
    this.bg.destroy();
    this.text.destroy();
  }
}

/** 지도 위 글자(먹 테두리) */
export function mapLabel(size: number, color: string = CSS.paper): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: 'bold', stroke: '#14110d', strokeThickness: Math.max(3, Math.round(size / 4)) };
}

/** 번역 문구가 칸보다 길면 글자를 줄여 맞춘다(최소 60%). 짧으면 그대로 */
export function fitText<T extends Phaser.GameObjects.Text>(t: T, maxW: number, min = 0.6): T {
  if (maxW > 0 && t.width > maxW) t.setScale(Math.max(min, maxW / t.width));
  return t;
}

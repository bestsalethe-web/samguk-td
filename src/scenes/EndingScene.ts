import Phaser from 'phaser';
import { bgm } from '../game/audio';
import { loadSave, writeSave } from '../game/save';
import { C, CSS, FONT, FONT_TITLE, ensureUiTextures } from '../ui/theme';

const W = 1280;
const H = 720;

/** 엔딩 크레딧 한 줄: 종류별로 글꼴·크기·색을 다르게 */
type Line =
  | { k: 'title'; t: string }
  | { k: 'en'; t: string }
  | { k: 'badge'; t: string }
  | { k: 'body'; t: string }
  | { k: 'head'; t: string }
  | { k: 'role'; t: string }
  | { k: 'name'; t: string }
  | { k: 'small'; t: string }
  | { k: 'rule' }
  | { k: 'gap'; h: number };

/**
 * 데모판 엔딩 크레딧(1장 도원결의 클리어). 문구는 여기 한 곳에서 관리.
 * 제작사 표기는 Jerry Game Studio 로 통일.
 */
export const ENDING_LINES: Line[] = [
  { k: 'title', t: '삼국 수성전 : 도원의 맹세' },
  { k: 'en', t: 'THREE KINGDOMS DEFENSE : OATH OF THE PEACH GARDEN' },
  { k: 'gap', h: 34 },
  { k: 'badge', t: 'PROLOGUE / DEMO CLEAR' },
  { k: 'gap', h: 120 },
  { k: 'body', t: '도원결의(桃園結義).' },
  { k: 'body', t: '복숭아꽃 아래 형제의 의를 맺은 세 사람은' },
  { k: 'body', t: '탁현에서 광종에 이르기까지 황건의 물결을 막아 내고' },
  { k: 'body', t: '천공장군 장각의 누런 깃발을 꺾었습니다.' },
  { k: 'gap', h: 30 },
  { k: 'body', t: '하지만 천하를 향한 거대한 소용돌이는' },
  { k: 'body', t: '이제 막 시작되었을 뿐입니다.' },
  { k: 'gap', h: 90 },
  { k: 'rule' },
  { k: 'gap', h: 90 },
  { k: 'head', t: '기획 · 개발 · 아트 · 연출' },
  { k: 'name', t: 'Jerry Game Studio' },
  { k: 'gap', h: 40 },
  { k: 'role', t: '시나리오 및 전술 시스템 설계' },
  { k: 'role', t: '2D 전장 그래픽 및 일기토 연출' },
  { k: 'role', t: 'UI/UX 및 밸런스 디자인' },
  { k: 'name', t: 'Jerry Game Studio' },
  { k: 'gap', h: 60 },
  { k: 'head', t: '음악 · 효과음' },
  { k: 'name', t: 'ElevenLabs Music · Sound Effects' },
  { k: 'gap', h: 40 },
  { k: 'head', t: '글꼴' },
  { k: 'name', t: 'Gowun Batang · Noto Sans KR' },
  { k: 'small', t: 'SIL Open Font License' },
  { k: 'gap', h: 90 },
  { k: 'rule' },
  { k: 'gap', h: 90 },
  { k: 'head', t: '감사의 말씀' },
  { k: 'gap', h: 10 },
  { k: 'body', t: '『삼국 수성전: 도원의 맹세』의 첫 여정을' },
  { k: 'body', t: '함께해 주신 모든 분들께 감사드립니다.' },
  { k: 'gap', h: 30 },
  { k: 'body', t: '이어지는 본편에서는 더욱 거대한 전장과' },
  { k: 'body', t: '새로운 동료들, 그리고 당신의 선택에 따라 달라지는' },
  { k: 'body', t: '운명의 갈림길이 기다리고 있습니다.' },
  { k: 'gap', h: 30 },
  { k: 'body', t: '다음 전장에서 다시 뵙겠습니다.' },
  { k: 'gap', h: 90 },
  { k: 'rule' },
  { k: 'gap', h: 90 },
  { k: 'small', t: 'Developed by' },
  { k: 'title', t: 'Jerry Game Studio' },
  { k: 'gap', h: 30 },
  { k: 'small', t: '© 2026 Jerry Game Studio. All Rights Reserved.' },
];

const STYLE: Record<string, Phaser.Types.GameObjects.Text.TextStyle> = {
  title: { fontFamily: FONT_TITLE, fontSize: '46px', color: CSS.gold, fontStyle: 'bold' },
  en: { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.dim },
  badge: { fontFamily: FONT, fontSize: '18px', color: '#fbf1dc', fontStyle: 'bold', backgroundColor: '#b23a2e', padding: { x: 16, y: 7 } },
  body: { fontFamily: FONT_TITLE, fontSize: '24px', color: CSS.paper },
  head: { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.gold, fontStyle: 'bold' },
  role: { fontFamily: FONT, fontSize: '18px', color: CSS.dim },
  name: { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.paper, fontStyle: 'bold' },
  small: { fontFamily: FONT, fontSize: '15px', color: CSS.mute },
};
const LH: Record<string, number> = { title: 62, en: 28, badge: 44, body: 42, head: 44, role: 32, name: 44, small: 26 };

/** 흐르는 속도(px/초). Space·클릭을 누르고 있으면 4배 */
const SPEED = 48;

export class EndingScene extends Phaser.Scene {
  private roll!: Phaser.GameObjects.Container;
  private rollH = 0;
  private fast = false;
  private done = false;
  private next: { key: string; data?: object } = { key: 'title' };

  constructor() {
    super('ending');
  }

  init(d: { next?: string; nextData?: object } = {}) {
    this.next = { key: d.next ?? 'title', data: d.nextData };
    this.done = false;
    this.fast = false;
    this.leaving = false;
    this.roll = undefined as unknown as Phaser.GameObjects.Container;
  }

  preload() {
    if (!this.textures.exists('title_bg')) this.load.image('title_bg', 'ui/title_bg.jpg');
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'title', 1200);
    // 엔딩을 본 기록(다음 1장 최종 승리부터는 결과 화면에서 직접 고름)
    const sv = loadSave();
    if (!sv.firsts['ending:demo']) {
      sv.firsts['ending:demo'] = true;
      writeSave();
    }
    this.drawBackground();
    // 웹 글꼴은 글자 묶음(subset)별로 내려받음 → 크레딧 문구에 쓰인 글자를 먼저 받아야 글꼴이 섞이지 않음
    const text = ENDING_LINES.map((l) => ('t' in l ? l.t : '')).join('');
    const want = ['400 24px "Gowun Batang"', '700 24px "Gowun Batang"', '400 16px "Noto Sans KR"', '700 16px "Noto Sans KR"'];
    Promise.race([Promise.all(want.map((f) => document.fonts.load(f, text))), new Promise((r) => setTimeout(r, 2500))])
      .catch(() => undefined)
      .then(() => this.sys.isActive() && this.buildRoll());
    this.petals();
    // 조작 안내
    const hint = this.add.text(W - 28, H - 24, '누르고 있기: 빠르게   ·   Esc: 건너뛰기', { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setOrigin(1, 1).setDepth(20).setAlpha(0);
    this.tweens.add({ targets: hint, alpha: 0.85, delay: 1500, duration: 800 });
    this.input.on('pointerdown', () => (this.fast = true));
    this.input.on('pointerup', () => (this.fast = false));
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') this.finish();
      else if (ev.key === ' ' || ev.key === 'Enter') this.fast = true;
    });
    this.input.keyboard?.on('keyup', (ev: KeyboardEvent) => {
      if (ev.key === ' ' || ev.key === 'Enter') this.fast = false;
    });
    this.cameras.main.fadeIn(1200, 10, 8, 6);
  }

  update(_t: number, dt: number) {
    if (this.done || !this.roll) return;
    const v = SPEED * (this.fast ? 4 : 1) * (dt / 1000);
    // 마지막 줄(©)이 화면 중앙 아래쪽에 오면 멈춤
    const stopY = H * 0.5 - this.rollH + 40;
    if (this.roll.y - v <= stopY) {
      this.roll.y = stopY;
      this.done = true;
      this.endPrompt();
      return;
    }
    this.roll.y -= v;
  }

  private drawBackground() {
    if (this.textures.exists('title_bg')) {
      const im = this.add.image(W / 2, H / 2, 'title_bg');
      const s = Math.max(W / im.width, H / im.height);
      im.setScale(s * 1.04).setAlpha(0.35);
      this.tweens.add({ targets: im, scale: s, duration: 90000, ease: 'Sine.Out' });
    }
    // 먹색 덮개 + 위·아래 번짐(글자가 스며 나오고 스며 들어가는 느낌)
    this.add.rectangle(W / 2, H / 2, W, H, 0x0d0b09, 0.62);
    const g = this.add.graphics().setDepth(10);
    for (let k = 0; k < 24; k++) {
      const a = 1 - k / 24;
      g.fillStyle(0x0d0b09, a).fillRect(0, k * 5, W, 5);
      g.fillStyle(0x0d0b09, a).fillRect(0, H - (k + 1) * 5, W, 5);
    }
    // 테두리
    const b = this.add.graphics().setDepth(11);
    b.lineStyle(1.5, C.gold, 0.45).strokeRect(10.5, 10.5, W - 21, H - 21);
    b.lineStyle(1, C.gold, 0.15).strokeRect(15.5, 15.5, W - 31, H - 31);
  }

  private buildRoll() {
    this.roll = this.add.container(0, H + 20).setDepth(5);
    let y = 0;
    for (const ln of ENDING_LINES) {
      if (ln.k === 'gap') {
        y += ln.h;
        continue;
      }
      if (ln.k === 'rule') {
        const g = this.add.graphics();
        g.lineStyle(1, C.gold, 0.55).lineBetween(W / 2 - 220, y, W / 2 - 24, y).lineBetween(W / 2 + 24, y, W / 2 + 220, y);
        g.fillStyle(C.verm, 1).fillRect(W / 2 - 5, y - 5, 10, 10);
        this.roll.add(g);
        y += 10;
        continue;
      }
      if (ln.k === 'head') {
        // 소제목: 양옆 금선
        const t = this.add.text(W / 2, y + LH.head / 2, ln.t, STYLE.head).setOrigin(0.5);
        const g = this.add.graphics();
        g.lineStyle(1, C.gold, 0.6).lineBetween(W / 2 - t.width / 2 - 90, y + LH.head / 2, W / 2 - t.width / 2 - 18, y + LH.head / 2);
        g.lineBetween(W / 2 + t.width / 2 + 18, y + LH.head / 2, W / 2 + t.width / 2 + 90, y + LH.head / 2);
        this.roll.add([g, t]);
        y += LH.head;
        continue;
      }
      const t = this.add.text(W / 2, y + LH[ln.k] / 2, ln.t, STYLE[ln.k]).setOrigin(0.5);
      if (ln.k === 'title') t.setShadow(0, 3, '#000', 8, true, true);
      this.roll.add(t);
      y += LH[ln.k];
    }
    // 끝에 桃園 인장
    const seal = this.add.container(W / 2, y + 70).setAngle(-6);
    seal.add(this.add.rectangle(0, 0, 58, 74, C.verm).setStrokeStyle(2, 0xf3e9d2, 0.75));
    seal.add(this.add.text(0, -14, '桃', { fontFamily: FONT_TITLE, fontSize: '24px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    seal.add(this.add.text(0, 15, '園', { fontFamily: FONT_TITLE, fontSize: '24px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    this.roll.add(seal);
    this.rollH = y + 110;
  }

  /** 복숭아꽃잎 흩날림 */
  private petals() {
    for (let i = 0; i < 18; i++) {
      const p = this.add.ellipse(Phaser.Math.Between(0, W), Phaser.Math.Between(-H, 0), 7, 4, 0xe8a0a8, 0.55).setDepth(12);
      const fall = () => {
        p.setPosition(Phaser.Math.Between(-40, W), -20).setAngle(Phaser.Math.Between(0, 360));
        this.tweens.add({ targets: p, y: H + 30, x: p.x + Phaser.Math.Between(60, 220), angle: p.angle + 540, duration: Phaser.Math.Between(9000, 15000), onComplete: fall });
      };
      this.tweens.add({ targets: p, y: H + 30, x: p.x + 140, angle: 360, duration: Phaser.Math.Between(6000, 14000), onComplete: fall });
    }
  }

  private endPrompt() {
    const t = this.add.text(W / 2, H - 70, '클릭하거나 아무 키나 눌러 계속', { fontFamily: FONT, fontSize: '15px', color: CSS.dim }).setOrigin(0.5).setDepth(20).setAlpha(0);
    this.tweens.add({ targets: t, alpha: 0.9, duration: 700, yoyo: true, repeat: -1, hold: 900, delay: 1200 });
    this.time.delayedCall(1200, () => {
      this.input.once('pointerdown', () => this.finish());
      this.input.keyboard?.once('keydown', () => this.finish());
    });
  }

  private leaving = false;
  private finish() {
    if (this.leaving) return;
    this.leaving = true;
    this.cameras.main.fadeOut(900, 10, 8, 6);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start(this.next.key, this.next.data));
  }
}

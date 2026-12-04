import Phaser from 'phaser';
import { bgm, sfx } from '../game/audio';
import { loadSave, writeSave } from '../game/save';
import { C, CSS, FONT, FONT_TITLE, ensureUiTextures } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const H = 720;
/** 위아래 영화 띠 높이 */
const BAR = 54;

interface Cut {
  img: string;
  /** 인장 한 글자 */
  seal: string;
  /** 시대·장소 표식 */
  chip: string;
  title: string;
  body: string[];
  /** 그림이 천천히 움직이는 방향(px) */
  pan: [number, number];
  fx: 'ash' | 'ember' | 'dust' | 'petal';
  cue?: 'wave_start' | 'boss_appear' | 'duel_gong';
  /** 컷 길이(ms) */
  ms: number;
}

const CUTS: Cut[] = [
  {
    img: 'intro_1',
    seal: '漢',
    chip: tl('中平 元年 · 184년'),
    title: tl('기울어 가는 한(漢)'),
    body: [tl('사백 년을 이어 온 한 왕실이 기울었다.'), tl('환관이 조정을 쥐고, 흉년과 역병이 들을 휩쓸어'), tl('백성은 기댈 곳을 잃었다.')],
    pan: [-40, 0],
    fx: 'ash',
    ms: 9500,
  },
  {
    img: 'intro_2',
    seal: '黃',
    chip: tl('기주 거록 · 태평도'),
    title: tl('황건의 난'),
    body: [tl('“창천은 이미 죽었으니, 황천이 일어서리라.”'), tl('대현량사 장각이 부르짖자'), tl('누런 두건을 두른 무리 수십만이 들고일어났다.')],
    pan: [40, -10],
    fx: 'ember',
    cue: 'boss_appear',
    ms: 10000,
  },
  {
    img: 'intro_3',
    seal: '榜',
    chip: tl('유주 탁군 탁현'),
    title: tl('의병을 모으는 방(榜)'),
    body: [tl('고을마다 의병을 모으는 방이 나붙던 날,'), tl('돗자리를 짜던 한실의 후예 유비 앞에'), tl('붉은 얼굴의 관우와 범 수염의 장비가 섰다.')],
    pan: [-36, 6],
    fx: 'dust',
    ms: 10000,
  },
  {
    img: 'intro_4',
    seal: '桃',
    chip: tl('장비의 집 뒤 복숭아 동산'),
    title: tl('도원결의'),
    body: [tl('검은 소와 흰 말을 잡아 하늘과 땅에 고하고'), tl('세 사람은 형제의 의를 맺었다.')],
    pan: [30, 0],
    fx: 'petal',
    cue: 'duel_gong',
    ms: 8500,
  },
];

const OATH = [tl('같은 해 같은 달 같은 날에 태어나지 못했으나'), tl('같은 해 같은 달 같은 날에 죽기를 원하노라')];

/**
 * 오프닝(최초 실행 1회): 수묵 컷 4장 + 자막 → 도원의 맹세 → 타이틀.
 * 클릭·Space·Enter = 다음 컷, Esc·「건너뛰기」 = 바로 타이틀. 타이틀의 「오프닝 다시 보기」로 재생.
 */
export class IntroScene extends Phaser.Scene {
  private idx = -1;
  private layer!: Phaser.GameObjects.Container;
  private caption!: Phaser.GameObjects.Container;
  private img: Phaser.GameObjects.Image | null = null;
  private fx: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private timer: Phaser.Time.TimerEvent | null = null;
  private dots: Phaser.GameObjects.Rectangle[] = [];
  private busy = false;
  private leaving = false;

  constructor() {
    super('intro');
  }

  preload() {
    for (const c of CUTS) if (!this.textures.exists(c.img)) this.load.image(c.img, `ui/${c.img}.jpg`);
    if (!this.textures.exists('title_bg')) this.load.image('title_bg', 'ui/title_bg.jpg');
  }

  create() {
    ensureUiTextures(this);
    this.idx = -1;
    this.busy = false;
    this.leaving = false;
    this.dots = [];
    this.makeTextures();
    this.cameras.main.setBackgroundColor('#0a0806');
    // 같은 곡이 타이틀까지 끊기지 않고 이어짐
    bgm(this, 'title', 1500);

    this.layer = this.add.container(0, 0).setDepth(0);
    this.caption = this.add.container(0, 0).setDepth(20);
    this.drawChrome();

    // 시작: 한지 위에 먹 한 방울 → 첫 컷
    this.prologue(() => this.next());

    this.input.on('pointerdown', (_p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length) return; // 건너뛰기 단추 등
      this.next();
    });
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') this.finish();
      else if (ev.key === ' ' || ev.key === 'Enter' || ev.key === 'ArrowRight') this.next();
    });
  }

  /** 영화 띠 + 금 테두리 + 진행 점 + 건너뛰기 */
  private drawChrome() {
    const g = this.add.graphics().setDepth(30);
    g.fillStyle(0x050403, 1).fillRect(0, 0, W, BAR).fillRect(0, H - BAR, W, BAR);
    g.lineStyle(1, C.gold, 0.45).lineBetween(0, BAR + 0.5, W, BAR + 0.5).lineBetween(0, H - BAR - 0.5, W, H - BAR - 0.5);
    g.lineStyle(1, C.gold, 0.15).lineBetween(0, BAR + 4.5, W, BAR + 4.5).lineBetween(0, H - BAR - 4.5, W, H - BAR - 4.5);
    this.add.text(36, BAR / 2, '序 章', { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(31);
    this.add.text(96, BAR / 2, tl('도원의 맹세'), { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(31);

    // 진행 점(컷 수만큼, 마름모)
    CUTS.forEach((_, i) => {
      const d = this.add.rectangle(W / 2 - ((CUTS.length - 1) * 22) / 2 + i * 22, H - BAR / 2, 8, 8, C.gold, 0.25).setAngle(45).setDepth(31);
      this.dots.push(d);
    });

    // 건너뛰기: 작은 칠기 단추 + 인장
    const bx = W - 36;
    const by = H - BAR / 2;
    const bw = 132;
    const bg = this.add.rectangle(bx, by, bw, 32, C.ink2, 0.85).setOrigin(1, 0.5).setStrokeStyle(1, C.gold, 0.7).setDepth(31).setInteractive({ useHandCursor: true });
    const t = this.add.text(bx - bw / 2 + 8, by, tl('건너뛰기  ▸▸'), { fontFamily: FONT, fontSize: '14px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(32);
    const s = this.add.rectangle(bx - bw + 16, by, 14, 14, C.verm).setAngle(45).setStrokeStyle(1, 0xf3e9d2, 0.6).setDepth(32);
    bg.on('pointerover', () => {
      bg.setFillStyle(C.ink3, 0.95);
      t.setColor(CSS.gold);
    });
    bg.on('pointerout', () => {
      bg.setFillStyle(C.ink2, 0.85);
      t.setColor(CSS.paper);
    });
    bg.on('pointerdown', () => {
      sfx(this, 'ui_click');
      this.finish();
    });
    this.tweens.add({ targets: s, angle: 405, duration: 6000, repeat: -1 });
    this.add.text(W - 36 - bw - 18, by, tl('클릭 · Space  다음     Esc  건너뛰기'), { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setOrigin(1, 0.5).setDepth(31);
  }

  /** 첫 화면: 먹 방울이 번지며 연호 표기 */
  private prologue(done: () => void) {
    this.busy = true;
    const blot = this.add.image(W / 2, H / 2, 'intro_blot').setDepth(1).setScale(0.05).setAlpha(0.9).setTint(0x14110d);
    const t1 = this.add.text(W / 2, H / 2 - 18, '後 漢 末', { fontFamily: FONT_TITLE, fontSize: '44px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2).setAlpha(0).setLetterSpacing?.(6);
    const t2 = this.add.text(W / 2, H / 2 + 36, tl('천하가 어지러우니, 영웅이 일어나다'), { fontFamily: FONT, fontSize: '17px', color: CSS.dim }).setOrigin(0.5).setDepth(2).setAlpha(0);
    this.tweens.add({ targets: blot, scale: 1.4, alpha: 0.75, duration: 1600, ease: 'Cubic.Out' });
    this.tweens.add({ targets: t1, alpha: 1, duration: 900, delay: 400 });
    this.tweens.add({ targets: t2, alpha: 1, duration: 900, delay: 900 });
    this.time.delayedCall(3000, () => {
      this.tweens.add({ targets: [blot, t1, t2], alpha: 0, duration: 700, onComplete: () => [blot, t1, t2].forEach((o) => o?.destroy()) });
      this.busy = false;
      done();
    });
  }

  private next() {
    if (this.leaving) return;
    if (this.busy) return;
    this.timer?.remove();
    this.idx++;
    if (this.idx >= CUTS.length) return this.oath();
    this.showCut(CUTS[this.idx]);
  }

  private showCut(c: Cut) {
    this.busy = true;
    this.time.delayedCall(700, () => (this.busy = false));
    this.dots.forEach((d, i) => d.setFillStyle(i <= this.idx ? C.goldHi : C.gold, i === this.idx ? 1 : i < this.idx ? 0.6 : 0.25).setScale(i === this.idx ? 1.4 : 1));

    // 그림: 새 그림이 먹 붓질 마스크로 왼쪽→오른쪽 쓸려 들어옴
    const prev = this.img;
    let im: Phaser.GameObjects.Image | null = null;
    if (this.textures.exists(c.img)) {
      im = this.add.image(W / 2, H / 2, c.img);
      const s = Math.max(W / im.width, H / im.height) * 1.08;
      im.setScale(s);
      im.setPosition(W / 2 - c.pan[0] / 2, H / 2 - c.pan[1] / 2);
      this.tweens.add({ targets: im, x: W / 2 + c.pan[0] / 2, y: H / 2 + c.pan[1] / 2, scale: s * 1.05, duration: c.ms + 2000, ease: 'Sine.InOut' });
    } else {
      im = this.add.image(W / 2, H / 2, 'intro_blot').setTint(0x2a2018).setScale(3);
    }
    this.layer.add(im);
    const mg = this.make.graphics({}, false);
    const mask = mg.createGeometryMask();
    im.setMask(mask);
    const sweep = { p: 0 };
    this.tweens.add({
      targets: sweep,
      p: 1,
      duration: 1300,
      ease: 'Sine.InOut',
      onUpdate: () => this.brushMask(mg, sweep.p),
      onComplete: () => {
        im?.clearMask(true);
        prev?.destroy();
      },
    });
    this.img = im;

    // 효과 입자
    this.fx?.stop();
    const oldFx = this.fx;
    this.time.delayedCall(3000, () => oldFx?.destroy());
    this.fx = this.particles(c.fx);

    if (c.cue) this.time.delayedCall(500, () => sfx(this, c.cue!));

    this.showCaption(c);
    this.timer = this.time.delayedCall(c.ms, () => this.next());
  }

  /** 붓질 경계(들쭉날쭉한 세로 획)로 진행 p(0~1)만큼 칠함 */
  private brushMask(g: Phaser.GameObjects.Graphics, p: number) {
    g.clear();
    g.fillStyle(0xffffff, 1);
    const edge = -160 + p * (W + 320);
    g.beginPath();
    g.moveTo(0, 0);
    for (let y = 0; y <= H; y += 24) {
      const wob = Math.sin(y * 0.031 + 1.3) * 46 + Math.sin(y * 0.11) * 18 + Math.sin(y * 0.007) * 70;
      g.lineTo(edge + wob, y);
    }
    g.lineTo(0, H);
    g.closePath();
    g.fillPath();
  }

  /** 왼쪽 자막: 먹 번짐 판 + 인장 + 표식 + 제목 + 한 줄씩 떠오르는 본문 */
  private showCaption(c: Cut) {
    const old = this.caption;
    this.tweens.add({ targets: old, alpha: 0, x: -20, duration: 400, onComplete: () => old.destroy() });
    const cap = this.add.container(0, 0).setDepth(20).setAlpha(0);
    this.caption = cap;
    const x = 84;
    const y = 228;
    // 먹 번짐 판(가독성)
    const shade = this.add.image(250, H / 2 + 10, 'intro_shade').setAlpha(0.92);
    cap.add(shade);
    // 인장
    const seal = this.add.container(x + 24, y - 6).setAngle(-6);
    seal.add(this.add.rectangle(0, 0, 50, 50, C.verm).setStrokeStyle(2, 0xf3e9d2, 0.75));
    seal.add(this.add.rectangle(0, 0, 42, 42).setStrokeStyle(1, 0xf3e9d2, 0.45));
    seal.add(this.add.text(0, 1, c.seal, { fontFamily: FONT_TITLE, fontSize: '28px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    cap.add(seal);
    seal.setScale(1.8).setAlpha(0);
    this.tweens.add({ targets: seal, scale: 1, alpha: 1, delay: 650, duration: 240, ease: 'Back.Out' });
    // 시대 표식
    const chip = this.add.text(x + 66, y - 6, c.chip, { fontFamily: FONT, fontSize: '14px', color: CSS.gold, backgroundColor: '#1b1713d0', padding: { x: 9, y: 4 } }).setOrigin(0, 0.5);
    cap.add(chip);
    // 제목 + 붓 선
    const tt = this.add.text(x, y + 50, c.title, { fontFamily: FONT_TITLE, fontSize: '44px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setShadow(0, 3, '#000', 8, true, true);
    cap.add(tt);
    const line = this.add.graphics();
    line.fillStyle(C.verm, 0.9).fillRect(x, y + 88, 6, 6);
    line.lineStyle(1.5, C.gold, 0.7).lineBetween(x + 14, y + 91, x + 14 + Math.max(120, tt.width - 14), y + 91);
    cap.add(line);
    // 본문: 줄마다 늦게 떠오름
    c.body.forEach((s, i) => {
      const quote = s.startsWith('“');
      const t = this.add
        .text(x, y + 126 + i * 36, s, { fontFamily: quote ? FONT_TITLE : FONT, fontSize: quote ? '21px' : '19px', color: quote ? CSS.gold : CSS.paper, fontStyle: quote ? 'bold' : 'normal' })
        .setOrigin(0, 0.5)
        .setShadow(0, 2, '#000', 6, true, true)
        .setAlpha(0);
      t.x = x - 10;
      cap.add(t);
      this.tweens.add({ targets: t, alpha: 1, x, delay: 1100 + i * 900, duration: 700, ease: 'Sine.Out' });
    });
    this.tweens.add({ targets: cap, alpha: 1, duration: 500, delay: 250 });
  }

  /** 마지막: 그림을 어둡게 누르고 맹세문을 가운데에 크게 → 타이틀 */
  private oath() {
    this.busy = true;
    this.timer?.remove();
    this.dots.forEach((d) => d.setFillStyle(C.goldHi, 0.6).setScale(1));
    const old = this.caption;
    this.tweens.add({ targets: old, alpha: 0, duration: 500, onComplete: () => old.destroy() });
    const veil = this.add.rectangle(0, 0, W, H, 0x0a0806, 0).setOrigin(0).setDepth(15);
    this.tweens.add({ targets: veil, fillAlpha: 0.45, duration: 900 });
    const cx = W / 2;
    // 글자 뒤 먹 번짐(그림은 살리고 글자만 또렷하게)
    const ink = this.add.image(cx, 360, 'intro_blot').setDepth(16).setTint(0x050403).setScale(2.4, 1.1).setAlpha(0);
    this.tweens.add({ targets: ink, alpha: 1, duration: 900 });
    const items: Phaser.GameObjects.GameObject[] = [veil, ink];
    const mark = this.add.text(cx, 236, '桃 園 結 義', { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.dim }).setOrigin(0.5).setDepth(21).setAlpha(0);
    items.push(mark);
    this.tweens.add({ targets: mark, alpha: 1, duration: 800, delay: 400 });
    OATH.forEach((s, i) => {
      const t = this.add
        .text(cx, 318 + i * 66, s, { fontFamily: FONT_TITLE, fontSize: '34px', color: i ? CSS.gold : CSS.paper, fontStyle: 'bold' })
        .setOrigin(0.5)
        .setShadow(0, 3, '#000', 10, true, true)
        .setDepth(21)
        .setAlpha(0)
        .setScale(1.06);
      items.push(t);
      this.tweens.add({ targets: t, alpha: 1, scale: 1, delay: 900 + i * 1500, duration: 1100, ease: 'Sine.Out' });
    });
    // 맹세 끝에 인장 쾅
    const seal = this.add.container(cx, 462).setDepth(21).setAlpha(0).setScale(2.2);
    seal.add(this.add.rectangle(0, 0, 64, 64, C.verm).setStrokeStyle(2, 0xf3e9d2, 0.8));
    seal.add(this.add.rectangle(0, 0, 54, 54).setStrokeStyle(1, 0xf3e9d2, 0.5));
    seal.add(this.add.text(0, 1, '義', { fontFamily: FONT_TITLE, fontSize: '36px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    items.push(seal);
    this.tweens.add({
      targets: seal,
      alpha: 1,
      scale: 1,
      angle: -5,
      delay: 3700,
      duration: 260,
      ease: 'Back.Out',
      onStart: () => sfx(this, 'duel_gong'),
      onComplete: () => this.cameras.main.shake(180, 0.004),
    });
    this.time.delayedCall(4300, () => (this.busy = false));
    this.timer = this.time.delayedCall(7200, () => this.finish());
    // 맹세 화면에서 다음 = 바로 타이틀
    this.idx = CUTS.length;
  }

  private finish() {
    if (this.leaving) return;
    this.leaving = true;
    this.timer?.remove();
    const sv = loadSave();
    if (!sv.introSeen) {
      sv.introSeen = true;
      writeSave();
    }
    this.cameras.main.fadeOut(900, 10, 8, 6);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start('title'));
  }

  private particles(kind: Cut['fx']) {
    const common = { lifespan: 9000, frequency: 120 };
    switch (kind) {
      case 'ash':
        return this.add
          .particles(0, 0, 'intro_mote', { ...common, x: { min: 0, max: W }, y: -10, speedX: { min: -20, max: 20 }, speedY: { min: 20, max: 55 }, scale: { min: 0.4, max: 1.1 }, alpha: { start: 0.55, end: 0 }, tint: 0x8a8070, frequency: 90 })
          .setDepth(5);
      case 'ember':
        return this.add
          .particles(0, 0, 'intro_mote', { ...common, x: { min: 300, max: W }, y: H + 10, speedX: { min: -30, max: 40 }, speedY: { min: -90, max: -40 }, scale: { start: 0.9, end: 0.2 }, alpha: { start: 1, end: 0 }, tint: [0xffb040, 0xff7a2a, 0xffd27a], blendMode: 'ADD', frequency: 50 })
          .setDepth(5);
      case 'dust':
        return this.add
          .particles(0, 0, 'intro_mote', { ...common, x: { min: 0, max: W }, y: { min: BAR, max: H - BAR }, speedX: { min: 6, max: 26 }, speedY: { min: -8, max: 8 }, scale: { min: 0.3, max: 0.8 }, alpha: { start: 0, end: 0.5, ease: 'Sine.InOut' }, tint: 0xe8d6a8, frequency: 140 })
          .setDepth(5);
      case 'petal':
        return this.add
          .particles(0, 0, 'petal', { lifespan: 9000, x: { min: 400, max: W + 60 }, y: -20, speedX: { min: -80, max: -30 }, speedY: { min: 30, max: 80 }, rotate: { start: 0, end: 360 }, scale: { min: 0.7, max: 1.5 }, alpha: { start: 0.95, end: 0.3 }, frequency: 110 })
          .setDepth(5);
    }
  }

  private makeTextures() {
    if (!this.textures.exists('intro_mote')) {
      const g = this.make.graphics({}, false);
      g.fillStyle(0xffffff, 0.35).fillCircle(6, 6, 6);
      g.fillStyle(0xffffff, 1).fillCircle(6, 6, 2.6);
      g.generateTexture('intro_mote', 12, 12);
      g.destroy();
    }
    if (!this.textures.exists('petal')) {
      const g = this.make.graphics({}, false);
      g.fillStyle(0xf2b8c0, 1).fillEllipse(6, 4, 12, 7);
      g.fillStyle(0xfbe0e4, 1).fillEllipse(5, 3, 5, 3);
      g.generateTexture('petal', 12, 8);
      g.destroy();
    }
    if (!this.textures.exists('intro_blot')) {
      // 먹 방울: 가장자리가 들쭉날쭉한 번짐
      const S = 512;
      const cv = this.textures.createCanvas('intro_blot', S, S)!;
      const ctx = cv.getContext();
      let seed = 3;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < 90; k++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * S * 0.26;
        const r = 30 + rnd() * 90;
        const x = S / 2 + Math.cos(a) * d;
        const y = S / 2 + Math.sin(a) * d;
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.16)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      cv.refresh();
    }
    if (!this.textures.exists('intro_shade')) {
      // 자막 뒤 먹 번짐 판: 왼쪽 짙고 오른쪽으로 부드럽게 사라짐
      const w = 760;
      const h = 560;
      const cv = this.textures.createCanvas('intro_shade', w, h)!;
      const ctx = cv.getContext();
      const gr = ctx.createRadialGradient(w * 0.3, h / 2, 30, w * 0.3, h / 2, w * 0.62);
      gr.addColorStop(0, 'rgba(10,8,6,0.88)');
      gr.addColorStop(0.55, 'rgba(10,8,6,0.62)');
      gr.addColorStop(1, 'rgba(10,8,6,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
      cv.refresh();
    }
  }
}

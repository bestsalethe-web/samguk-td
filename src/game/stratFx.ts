// 계책 연출: 화공(불화살 일제 사격 → 착화 폭발 → 화염 지대·연기·불티 → 그을음), 원군(인장 → 북소리 충격파 → 군기 꽂기·남은 시간 테)
// 수치(반경·지속·피해)는 stratagems.json 그대로. 여기서는 보이는 것만 다룬다.
import Phaser from 'phaser';
import type { Pt } from '../types';
import { FONT_TITLE } from '../ui/theme';
import { sfx } from './audio';

const ADD = Phaser.BlendModes.ADD;
const D_DECAL = 4; // 맵 위, 타워(10) 아래
const D_FIELD = 16; // 화염 바닥
const D_FLAME = 26; // 적(20) 위 불꽃
const D_SMOKE = 27;
const D_BURST = 36;
const D_SEAL = 140;

export function ensureStratTextures(sc: Phaser.Scene) {
  const tx = sc.textures;
  const mk = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
    if (tx.exists(key)) return;
    const g = sc.make.graphics({ x: 0, y: 0 }, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  mk('sx_glow', 64, 64, (g) => {
    for (let i = 16; i >= 1; i--) g.fillStyle(0xffffff, 0.06 + (16 - i) * 0.004).fillCircle(32, 32, i * 2);
  });
  // 불꽃 혀: 아래가 둥글고 위가 뾰족한 물방울
  mk('sx_tongue', 24, 36, (g) => {
    for (let i = 0; i < 8; i++) {
      const k = 1 - i / 8;
      g.fillStyle(0xffffff, 0.12 + i * 0.1);
      g.fillCircle(12, 26, 9 * k + 1);
      g.fillTriangle(12 - 8 * k, 26, 12 + 8 * k, 26, 12, 26 - 24 * k - 2);
    }
  });
  // 연기 뭉치(부드러운 원 여러 개)
  mk('sx_smoke', 48, 48, (g) => {
    const blobs: [number, number, number][] = [
      [24, 24, 16],
      [15, 27, 11],
      [33, 27, 11],
      [24, 15, 10],
    ];
    for (let s = 0; s < 6; s++) for (const [x, y, r] of blobs) g.fillStyle(0xffffff, 0.07).fillCircle(x, y, r * (1 - s * 0.12));
  });
  // 그을음 얼룩(먹 번짐)
  mk('sx_scorch', 128, 80, (g) => {
    const rnd = new Phaser.Math.RandomDataGenerator(['scorch']);
    for (let s = 0; s < 3; s++) {
      for (let i = 0; i < 26; i++) {
        const a = rnd.realInRange(0, Math.PI * 2);
        const d = rnd.realInRange(0, 44 - s * 10);
        g.fillStyle(0xffffff, 0.08 + s * 0.05).fillEllipse(64 + Math.cos(a) * d, 40 + Math.sin(a) * d * 0.55, rnd.realInRange(18, 34) - s * 4, rnd.realInRange(10, 20) - s * 2);
      }
    }
  });
  mk('sx_dot', 8, 8, (g) => {
    g.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
  });
  mk('sx_ember', 6, 10, (g) => {
    g.fillStyle(0xffffff, 1).fillEllipse(3, 5, 4, 9);
  });
  // 불화살(먹 화살대 + 촉)
  mk('sx_arrow', 40, 6, (g) => {
    g.fillStyle(0x2a1d14, 1).fillRect(0, 2, 32, 2);
    g.fillStyle(0x8a6a48, 1).fillTriangle(0, 0, 6, 3, 0, 6);
    g.fillStyle(0xd8d0c0, 1).fillTriangle(32, 0, 40, 3, 32, 6);
  });
}

/** 인장 낙관 연출: 큰 붉은(또는 비취) 인장이 찍히며 먹 튐 + 이름 */
export function sealStamp(sc: Phaser.Scene, x: number, y: number, ch: string, name: string, color: number, glow: number) {
  const c = sc.add.container(x, y).setDepth(D_SEAL);
  const S = 64;
  const shadow = sc.add.rectangle(4, 5, S, S, 0x000000, 0.35);
  const body = sc.add.rectangle(0, 0, S, S, color, 0.96).setStrokeStyle(3, 0xf3e9d2, 0.9);
  const inner = sc.add.rectangle(0, 0, S - 10, S - 10).setStrokeStyle(1.5, 0xf3e9d2, 0.7);
  const t = sc.add.text(0, 1, ch, { fontFamily: FONT_TITLE, fontSize: '42px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5);
  const nm = sc.add
    .text(0, S / 2 + 18, name, { fontFamily: FONT_TITLE, fontSize: '24px', color: '#fff1c8', fontStyle: 'bold', stroke: '#14110d', strokeThickness: 6 })
    .setOrigin(0.5)
    .setAlpha(0);
  c.add([shadow, body, inner, t, nm]);
  c.setScale(2.6).setAngle(-12).setAlpha(0);
  sc.tweens.add({
    targets: c,
    scale: 1,
    angle: -4,
    alpha: 1,
    duration: 190,
    ease: 'Cubic.In',
    onComplete: () => {
      // 찍히는 순간: 반동 + 먹 튐 + 광택
      sc.tweens.add({ targets: c, scale: 1.08, duration: 70, yoyo: true });
      const halo = sc.add.image(x, y, 'sx_glow').setTint(glow).setBlendMode(ADD).setDepth(D_SEAL - 1).setScale(1.2).setAlpha(0.9);
      sc.tweens.add({ targets: halo, scale: 4, alpha: 0, duration: 520, onComplete: () => halo.destroy() });
      const splash = sc.add.particles(x, y, 'sx_dot', {
        lifespan: { min: 260, max: 520 },
        speed: { min: 90, max: 260 },
        scale: { start: 1.1, end: 0.2 },
        alpha: { start: 0.9, end: 0 },
        tint: [color, 0x14110d],
        emitting: false,
      }).setDepth(D_SEAL - 1);
      splash.explode(18);
      sc.time.delayedCall(600, () => splash.destroy());
      sc.tweens.add({ targets: nm, alpha: 1, y: nm.y - 4, duration: 180 });
    },
  });
  sc.tweens.add({ targets: c, alpha: 0, y: y - 26, delay: 1250, duration: 420, onComplete: () => c.destroy() });
}

/** 충격파 테(바닥에 납작하게) */
function shockRing(sc: Phaser.Scene, p: Pt, r: number, color: number, delay = 0, width = 6, depth = D_BURST) {
  const g = sc.add.ellipse(p.x, p.y, r * 2, r * 1.2).setStrokeStyle(width, color, 1).setDepth(depth).setScale(0.15).setAlpha(0);
  sc.tweens.add({ targets: g, scale: 1, alpha: { from: 1, to: 0 }, delay, duration: 520, ease: 'Cubic.Out', onComplete: () => g.destroy() });
}

// ───────────────────────── 화공 ─────────────────────────
export interface FireLook {
  objs: Phaser.GameObjects.GameObject[];
  /** 매 틱 깜빡임 갱신 */
  update(k: number, t: number): void;
  /** 불길 잦아듦(남은 1초) */
  dying(): void;
  /** 불붙은 적 표시 */
  burn(p: Pt): void;
  end(): void;
}

export function fireVolley(sc: Phaser.Scene, p: Pt, r: number, onImpact: () => void) {
  sfx(sc, 'arrow_shot_3', { vol: 1 });
  const N = 12;
  const from = { x: p.x - 300, y: p.y - 380 };
  const trail = sc.add.particles(0, 0, 'sx_ember', {
    lifespan: { min: 220, max: 380 },
    speed: { min: 4, max: 18 },
    scale: { start: 1, end: 0.2 },
    alpha: { start: 1, end: 0 },
    tint: [0xffe066, 0xff8a2a],
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(D_BURST);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + Math.random() * 0.5;
    const d = r * Math.sqrt(Math.random()) * 0.85;
    const to = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.7 };
    const s = { x: from.x + (Math.random() - 0.5) * 160, y: from.y + (Math.random() - 0.5) * 60 };
    const ang = Math.atan2(to.y - s.y, to.x - s.x);
    const arrow = sc.add.container(s.x, s.y).setDepth(D_BURST).setRotation(ang).setScale(1.4);
    const head = sc.add.image(16, 0, 'sx_glow').setTint(0xff7a1a).setBlendMode(ADD).setScale(0.7, 0.45);
    arrow.add([sc.add.image(0, 0, 'sx_arrow'), head]);
    const delay = i * 12 + Math.random() * 20;
    sc.tweens.add({
      targets: arrow,
      x: to.x,
      y: to.y,
      delay,
      duration: 240,
      ease: 'Quad.In',
      onUpdate: () => trail.emitParticleAt(arrow.x, arrow.y, 1),
      onComplete: () => {
        arrow.destroy();
        const f = sc.add.image(to.x, to.y, 'sx_glow').setTint(0xffb040).setBlendMode(ADD).setDepth(D_BURST).setScale(0.3);
        sc.tweens.add({ targets: f, scale: 1.1, alpha: 0, duration: 260, onComplete: () => f.destroy() });
      },
    });
  }
  sc.time.delayedCall(N * 12 + 250, () => {
    onImpact();
    trail.stop();
    sc.time.delayedCall(500, () => trail.destroy());
  });
}

export function fireField(sc: Phaser.Scene, p: Pt, r: number): FireLook {
  // 착화: 번쩍 + 흔들림 + 충격파 2겹 + 불기둥 폭발
  sfx(sc, 'siege_boom', { vol: 1 });
  sc.cameras.main.shake(260, 0.009);
  // 화면 전체 약한 주황 번쩍(눈부심 방지: 최대 22%)
  const cam = sc.cameras.main;
  const fl = sc.add.rectangle(cam.scrollX, cam.scrollY, cam.width, cam.height, 0xff8a3a, 0.22).setOrigin(0).setDepth(D_SEAL - 2).setBlendMode(ADD);
  sc.tweens.add({ targets: fl, alpha: 0, duration: 240, onComplete: () => fl.destroy() });
  shockRing(sc, p, r * 1.15, 0xffd060, 0, 8);
  shockRing(sc, p, r * 1.4, 0xff6a2a, 90, 4);
  const blast = sc.add.image(p.x, p.y, 'sx_glow').setTint(0xffe080).setBlendMode(ADD).setDepth(D_BURST).setScale(0.5, 0.35);
  sc.tweens.add({ targets: blast, scaleX: (r * 3) / 64, scaleY: (r * 2) / 64, alpha: 0, duration: 520, ease: 'Cubic.Out', onComplete: () => blast.destroy() });
  const burst = sc.add.particles(p.x, p.y, 'sx_tongue', {
    lifespan: { min: 380, max: 700 },
    speed: { min: 80, max: 240 },
    angle: { min: 200, max: 340 },
    gravityY: 220,
    scale: { start: 1.3, end: 0.3 },
    alpha: { start: 0.85, end: 0 },
    tint: [0xffd070, 0xff8a2a, 0xe04a18],
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(D_FLAME);
  burst.explode(28);
  sc.time.delayedCall(800, () => burst.destroy());

  // 그을음 얼룩(타고 나면 남음)
  const scorch = sc.add.image(p.x, p.y + 4, 'sx_scorch').setTint(0x1a120c).setDepth(D_DECAL).setScale((r * 2.1) / 128, (r * 1.35) / 80).setAlpha(0);
  sc.tweens.add({ targets: scorch, alpha: 0.55, duration: 600 });

  // 바닥 열기: 타원(30° 부감) 붉은 빛 + 가장자리 테
  const heat = sc.add.image(p.x, p.y, 'sx_glow').setTint(0xff4a10).setBlendMode(ADD).setDepth(D_FIELD).setScale((r * 2.4) / 64, (r * 1.6) / 64).setAlpha(0.45);
  const core = sc.add.ellipse(p.x, p.y, r * 2, r * 1.3, 0xb8300e, 0.22).setDepth(D_FIELD);
  const ring = sc.add.ellipse(p.x, p.y, r * 2, r * 1.3).setStrokeStyle(3, 0xffb040, 0.9).setDepth(D_FIELD);
  const zone = new Phaser.Geom.Ellipse(0, 0, r * 1.9, r * 1.2);
  const edge = new Phaser.Geom.Ellipse(0, 0, r * 2, r * 1.3);

  // 불꽃 혀(안쪽 전체 + 가장자리 벽)
  const flames = sc.add.particles(p.x, p.y, 'sx_tongue', {
    emitZone: { type: 'random', source: zone, quantity: 1 } as Phaser.Types.GameObjects.Particles.EmitZoneData,
    lifespan: { min: 380, max: 700 },
    speedY: { min: -60, max: -25 },
    speedX: { min: -10, max: 10 },
    scaleX: { start: 0.85, end: 0.2 },
    scaleY: { start: 1.05, end: 0.3 },
    alpha: { start: 0.6, end: 0 },
    tint: [0xffc040, 0xff7a20, 0xe04a14, 0xc0300c],
    blendMode: 'ADD',
    frequency: 30,
    quantity: 1,
  }).setDepth(D_FLAME);
  const wall = sc.add.particles(p.x, p.y, 'sx_tongue', {
    emitZone: { type: 'edge', source: edge, quantity: 48 } as Phaser.Types.GameObjects.Particles.EmitZoneData,
    lifespan: { min: 280, max: 480 },
    speedY: { min: -70, max: -40 },
    scaleX: { start: 0.65, end: 0.15 },
    scaleY: { start: 1.15, end: 0.3 },
    alpha: { start: 0.65, end: 0 },
    tint: [0xffb040, 0xff6a1a, 0xd8401a],
    blendMode: 'ADD',
    frequency: 28,
    quantity: 1,
  }).setDepth(D_FLAME);
  const smoke = sc.add.particles(p.x, p.y - 10, 'sx_smoke', {
    emitZone: { type: 'random', source: zone, quantity: 1 } as Phaser.Types.GameObjects.Particles.EmitZoneData,
    lifespan: { min: 1400, max: 2200 },
    speedY: { min: -46, max: -22 },
    speedX: { min: 4, max: 18 },
    scale: { start: 0.7, end: 2.2 },
    alpha: { start: 0.4, end: 0 },
    tint: [0x2a2420, 0x3d342c, 0x524538],
    rotate: { min: 0, max: 360 },
    frequency: 90,
    quantity: 1,
  }).setDepth(D_SMOKE);
  const embers = sc.add.particles(p.x, p.y, 'sx_ember', {
    emitZone: { type: 'random', source: zone, quantity: 1 } as Phaser.Types.GameObjects.Particles.EmitZoneData,
    lifespan: { min: 900, max: 1600 },
    speedY: { min: -120, max: -50 },
    speedX: { min: -30, max: 30 },
    accelerationX: { min: -20, max: 20 },
    scale: { start: 0.9, end: 0.1 },
    alpha: { start: 1, end: 0 },
    tint: [0xfff0a0, 0xffb040],
    blendMode: 'ADD',
    frequency: 40,
    quantity: 1,
  }).setDepth(D_SMOKE + 1);
  // 불붙은 적: 공유 방출기 1개
  const burning = sc.add.particles(0, 0, 'sx_tongue', {
    lifespan: { min: 260, max: 440 },
    speedY: { min: -70, max: -40 },
    speedX: { min: -12, max: 12 },
    scale: { start: 0.6, end: 0.1 },
    alpha: { start: 0.85, end: 0 },
    tint: [0xffc040, 0xff6a1a],
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(D_FLAME + 1);

  const objs: Phaser.GameObjects.GameObject[] = [heat, core, ring, flames, wall, smoke, embers, burning];
  return {
    objs,
    update(k, t) {
      const flick = 0.5 + 0.5 * Math.sin(t * 17) * Math.sin(t * 7.3);
      heat.setAlpha((0.28 + 0.16 * flick) * (0.4 + 0.6 * k));
      core.setAlpha((0.2 + 0.08 * flick) * (0.5 + 0.5 * k));
      ring.setAlpha(0.35 + 0.6 * k);
    },
    dying() {
      flames.stop();
      wall.stop();
      embers.stop();
      smoke.frequency = 45; // 꺼지며 연기가 짙어짐
    },
    burn(q) {
      burning.emitParticleAt(q.x + (Math.random() - 0.5) * 10, q.y - 8 - Math.random() * 14, 1);
    },
    end() {
      smoke.stop();
      // 남은 연기·그을음은 천천히
      sc.time.delayedCall(2300, () => smoke.destroy());
      sc.tweens.add({ targets: scorch, alpha: 0, delay: 2500, duration: 2500, onComplete: () => scorch.destroy() });
      for (const o of [heat, core, ring]) sc.tweens.add({ targets: o, alpha: 0, duration: 400, onComplete: () => o.destroy() });
      for (const o of [flames, wall, embers, burning]) sc.time.delayedCall(900, () => o.destroy());
    },
  };
}

// ───────────────────────── 원군 ─────────────────────────
/** 북소리 충격파 + 흙먼지 + 군기 꽂기. 군기 아래 테가 남은 시간만큼 줄어듦 */
export function reinforceArrive(sc: Phaser.Scene, p: Pt, posts: Pt[]): { tick(k: number): void; end(): void } {
  sfx(sc, 'hero_rally', { vol: 1 });
  sc.cameras.main.shake(160, 0.004);
  shockRing(sc, p, 70, 0xbfe8a0, 0, 6, D_DECAL + 1);
  shockRing(sc, p, 95, 0xe8c872, 120, 3, D_DECAL + 1);
  const dust = sc.add.particles(p.x, p.y + 6, 'sx_smoke', {
    lifespan: { min: 500, max: 900 },
    speed: { min: 40, max: 110 },
    angle: { min: 160, max: 380 },
    scale: { start: 0.4, end: 1.2 },
    alpha: { start: 0.55, end: 0 },
    tint: [0xb8a07a, 0x8a7458],
    emitting: false,
  }).setDepth(18);
  dust.explode(16);
  // 병사마다 착지 흙먼지(살짝 시차)
  posts.forEach((q, i) =>
    sc.time.delayedCall(80 + i * 90, () => {
      dust.emitParticleAt(q.x, q.y + 8, 5);
      const f = sc.add.image(q.x, q.y + 6, 'sx_glow').setTint(0xbfe8a0).setBlendMode(ADD).setDepth(18).setScale(0.3, 0.15);
      sc.tweens.add({ targets: f, scaleX: 1.2, scaleY: 0.5, alpha: 0, duration: 380, onComplete: () => f.destroy() });
    }),
  );
  sc.time.delayedCall(1300, () => dust.destroy());

  // 군기: 장대 + 비취 깃발(援) + 금 테두리. 위에서 꽂힘
  const bx = p.x + 30;
  const by = p.y + 4;
  const flag = sc.add.container(bx, by).setDepth(18);
  const pole = sc.add.rectangle(0, -26, 3, 56, 0x3a2a1c).setStrokeStyle(1, 0x14110d);
  const tip = sc.add.triangle(0, -56, -3, 4, 3, 4, 0, -5, 0xe8c872);
  const cloth = sc.add.container(2, -50);
  const cl = sc.add.rectangle(0, 0, 22, 28, 0x3f6e45).setOrigin(0, 0).setStrokeStyle(1.5, 0xe8c872);
  const ch = sc.add.text(11, 14, '援', { fontFamily: FONT_TITLE, fontSize: '16px', color: '#f3e9d2', fontStyle: 'bold' }).setOrigin(0.5);
  const tail = sc.add.triangle(22, 0, 0, 0, 8, 6, 0, 12, 0x3f6e45).setOrigin(0, 0);
  cloth.add([cl, tail, ch]);
  // 남은 시간 테(발밑)
  const timer = sc.add.graphics();
  flag.add([timer, pole, tip, cloth]);
  flag.y = by - 70;
  flag.setAlpha(0);
  sc.tweens.add({ targets: flag, y: by, alpha: 1, duration: 230, ease: 'Quad.In', onComplete: () => sc.tweens.add({ targets: flag, scaleY: 0.9, duration: 70, yoyo: true }) });
  sc.tweens.add({ targets: cloth, scaleX: { from: 1, to: 0.82 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  const draw = (k: number) => {
    timer.clear();
    timer.lineStyle(3, 0x14110d, 0.45).strokeEllipse(0, 0, 30, 12);
    timer.lineStyle(2.5, k > 0.2 ? 0xbfe8a0 : 0xe0604f, 0.95);
    timer.beginPath();
    const n = Math.max(2, Math.ceil(40 * k));
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2 * k;
      const x = Math.cos(a) * 15;
      const y = Math.sin(a) * 6;
      if (i === 0) timer.moveTo(x, y);
      else timer.lineTo(x, y);
    }
    timer.strokePath();
  };
  draw(1);
  return {
    /** k = 남은 시간 비율(게임 시간 기준) */
    tick(k: number) {
      draw(Math.max(0, k));
    },
    end() {
      sc.tweens.killTweensOf(cloth);
      sc.tweens.add({ targets: flag, alpha: 0, y: by - 8, duration: 400, onComplete: () => flag.destroy() });
    },
  };
}

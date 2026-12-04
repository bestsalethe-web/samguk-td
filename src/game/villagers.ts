import Phaser from 'phaser';

/**
 * 맵 주민 생활 연출(전투와 무관한 배경 장식).
 * - 일꾼: 2프레임(준비·내리침) 그림을 '몰아치기 → 쉬기' 리듬으로 반복. 주민마다 박자·횟수·휴식이 달라 똑같이 움직이지 않음.
 *   내리칠 때 눌림 반동 + 흙먼지·불티·물보라·나뭇조각 등 효과, 쉴 때 숨쉬기·몸 기울이기.
 * - 걷는 주민: 4프레임 걸음 그림으로 길 밖 경로를 오가며 가끔 멈추고, 끝에서 쉬었다 돌아섬.
 * - 닭: 모이 주는 여인 곁을 종종걸음으로 돌아다니며 쪼음.
 * 그림: public/sprites/villagers/<kind>.png(2프레임 가로 띠), walk_<kind>.png(4프레임), hen.png — scripts/build_villagers.py
 * 배치: 스테이지 JSON `villagers: [{ kind, x, y, flip?, scale? }]`, `walkers: [{ kind, path: [[x,y],...], speed? }]`. 좌표는 발밑.
 */
export type VillagerKind = 'farmer' | 'fisher' | 'smith' | 'cowshed' | 'woodcutter' | 'plough' | 'well' | 'washer' | 'chickens';
export type WalkerKind = 'porter' | 'carrier';

export interface VillagerDef {
  kind: VillagerKind;
  x: number;
  y: number;
  flip?: boolean;
  scale?: number;
}

export interface WalkerDef {
  kind: WalkerKind;
  path: [number, number][];
  speed?: number;
}

type Fx = 'dust' | 'sparks' | 'chips' | 'splash' | 'hay' | 'drip' | 'grain';

interface Motion {
  /** 준비 자세 유지(ms), 내리친 자세 유지(ms) */
  wind: number;
  hit: number;
  /** 한 번에 몰아치는 횟수 범위, 쉬는 시간 범위(ms) */
  burst: [number, number];
  rest: [number, number];
  /** 내리칠 때 효과와 위치(저장 그림 px, 발밑 기준) */
  fx: Fx;
  at: [number, number];
  /** 쉴 때 보일 프레임 */
  restFrame: 0 | 1;
  /** 상시 효과(대장간 연기, 배 물결) */
  ambient?: { fx: 'smoke' | 'ripple'; at: [number, number]; every: number };
  walk?: number; // 쟁기질: 고랑 왕복 거리(px)
  bob?: number; // 배: 물 위 흔들림
  squash?: number; // 내리칠 때 눌림 정도
}

const M: Record<VillagerKind, Motion> = {
  farmer: { wind: 560, hit: 260, burst: [3, 7], rest: [1800, 4200], fx: 'dust', at: [22, -24], restFrame: 1, squash: 0.04 },
  smith: { wind: 300, hit: 170, burst: [4, 9], rest: [1500, 3500], fx: 'sparks', at: [-8, -42], restFrame: 0, squash: 0.035, ambient: { fx: 'smoke', at: [20, -40], every: 520 } },
  woodcutter: { wind: 820, hit: 360, burst: [2, 5], rest: [2200, 4800], fx: 'chips', at: [5, -45], restFrame: 1, squash: 0.05 },
  washer: { wind: 380, hit: 220, burst: [4, 8], rest: [1600, 3800], fx: 'splash', at: [-6, -18], restFrame: 1, squash: 0.03 },
  well: { wind: 1100, hit: 1000, burst: [2, 4], rest: [2500, 5000], fx: 'drip', at: [3, -32], restFrame: 1 },
  fisher: { wind: 1400, hit: 2600, burst: [1, 2], rest: [3000, 6000], fx: 'splash', at: [17, -25], restFrame: 1, bob: 1.6, ambient: { fx: 'ripple', at: [-13, -18], every: 1300 } },
  cowshed: { wind: 900, hit: 800, burst: [2, 4], rest: [2500, 5000], fx: 'hay', at: [20, -30], restFrame: 0 },
  plough: { wind: 430, hit: 430, burst: [6, 12], rest: [1500, 3000], fx: 'dust', at: [26, -36], restFrame: 0, walk: 46 },
  chickens: { wind: 900, hit: 700, burst: [2, 5], rest: [1500, 3500], fx: 'grain', at: [-17, -40], restFrame: 1 },
};

const VKINDS = Object.keys(M) as VillagerKind[];
const DISPLAY = 0.65; // 저장본(원본의 1/2) 표시 배율 — 병사(약 50px)보다 조금 작게
const DEPTH_FX = 0.9;
const rnd = Phaser.Math.FloatBetween;
const rint = Phaser.Math.Between;

export function preloadVillagers(scene: Phaser.Scene, defs: VillagerDef[] | undefined, walkers?: WalkerDef[]) {
  const need = new Set((defs ?? []).map((d) => d.kind));
  for (const k of VKINDS) if (need.has(k) && !scene.textures.exists(`vil_${k}`)) scene.load.image(`vil_${k}`, `sprites/villagers/${k}.png`);
  for (const k of new Set((walkers ?? []).map((w) => w.kind))) if (!scene.textures.exists(`vilw_${k}`)) scene.load.image(`vilw_${k}`, `sprites/villagers/walk_${k}.png`);
  if (need.has('chickens') && !scene.textures.exists('vil_hen')) scene.load.image('vil_hen', 'sprites/villagers/hen.png');
}

/** 가로 띠를 n등분해 프레임 등록(그림마다 크기가 달라 로드 후 나눔) */
function frames(scene: Phaser.Scene, key: string, n: number) {
  const tex = scene.textures.get(key);
  if (tex.has(`f${n - 1}`)) return;
  const src = tex.getSourceImage() as HTMLImageElement;
  const fw = Math.floor(src.width / n);
  for (let i = 0; i < n; i++) tex.add(`f${i}`, 0, fw * i, 0, fw, src.height);
}

function fxTextures(scene: Phaser.Scene) {
  if (scene.textures.exists('vfx_dot')) return;
  const mk = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  mk('vfx_dot', 6, 6, (g) => g.fillStyle(0xffffff, 1).fillCircle(3, 3, 3));
  mk('vfx_chip', 8, 3, (g) => g.fillStyle(0xffffff, 1).fillRect(0, 0, 8, 3));
  mk('vfx_puff', 24, 24, (g) => {
    for (let i = 12; i >= 1; i--) g.fillStyle(0xffffff, 0.06 + (12 - i) * 0.05).fillCircle(12, 12, i);
  });
}

export class Villagers {
  private objs: Phaser.GameObjects.GameObject[] = [];
  private em: Record<string, Phaser.GameObjects.Particles.ParticleEmitter> = {};

  constructor(private scene: Phaser.Scene, defs: VillagerDef[] | undefined, walkers?: WalkerDef[]) {
    if (!defs?.length && !walkers?.length) return;
    fxTextures(scene);
    this.makeEmitters();
    for (const d of defs ?? []) if (scene.textures.exists(`vil_${d.kind}`)) this.worker(d);
    for (const w of walkers ?? []) if (scene.textures.exists(`vilw_${w.kind}`)) this.walker(w);
  }

  private makeEmitters() {
    const sc = this.scene;
    const add = (key: string, tex: string, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig) => {
      const e = sc.add.particles(0, 0, tex, { ...cfg, emitting: false }).setDepth(DEPTH_FX);
      this.em[key] = e;
      this.objs.push(e);
    };
    add('dust', 'vfx_puff', { speed: { min: 6, max: 22 }, angle: { min: 200, max: 340 }, scale: { start: 0.35, end: 0.9 }, alpha: { start: 0.45, end: 0 }, tint: 0xb8a078, lifespan: 700, gravityY: -6 });
    add('sparks', 'vfx_dot', { speed: { min: 40, max: 110 }, angle: { min: 200, max: 340 }, scale: { start: 0.6, end: 0.1 }, alpha: { start: 1, end: 0 }, tint: [0xffe08a, 0xffb040, 0xff8030], lifespan: { min: 260, max: 520 }, gravityY: 260, blendMode: 'ADD' });
    add('chips', 'vfx_chip', { speed: { min: 50, max: 120 }, angle: { min: 200, max: 340 }, rotate: { min: 0, max: 360 }, scale: { start: 0.9, end: 0.6 }, alpha: { start: 1, end: 0 }, tint: [0xc89a62, 0xa8743e], lifespan: 600, gravityY: 300 });
    add('splash', 'vfx_dot', { speed: { min: 25, max: 70 }, angle: { min: 220, max: 320 }, scale: { start: 0.55, end: 0.15 }, alpha: { start: 0.9, end: 0 }, tint: [0xdff2ff, 0xa8d4ee], lifespan: 480, gravityY: 220 });
    add('hay', 'vfx_chip', { speed: { min: 10, max: 35 }, angle: { min: 200, max: 340 }, rotate: { min: 0, max: 360 }, scale: { start: 0.6, end: 0.4 }, alpha: { start: 0.9, end: 0 }, tint: 0xe2c66a, lifespan: 900, gravityY: 60 });
    add('drip', 'vfx_dot', { speedY: { min: 10, max: 30 }, speedX: { min: -6, max: 6 }, scale: { start: 0.45, end: 0.2 }, alpha: { start: 0.9, end: 0 }, tint: 0xbfe4ff, lifespan: 420, gravityY: 240 });
    add('grain', 'vfx_dot', { speed: { min: 20, max: 45 }, angle: { min: 160, max: 220 }, scale: { start: 0.3, end: 0.25 }, alpha: { start: 1, end: 0 }, tint: 0xf0dc9a, lifespan: 500, gravityY: 160 });
    add('smoke', 'vfx_puff', { speedY: { min: -18, max: -10 }, speedX: { min: -4, max: 6 }, scale: { start: 0.25, end: 0.9 }, alpha: { start: 0.35, end: 0 }, tint: 0x8a8278, lifespan: 1800 });
  }

  private puff(fx: Fx | 'smoke' | 'ripple', x: number, y: number) {
    if (fx === 'ripple') return this.ripple(x, y);
    const n = { dust: 3, sparks: rint(5, 9), chips: rint(2, 4), splash: rint(4, 7), hay: 2, drip: 2, grain: rint(3, 5), smoke: 1 }[fx];
    this.em[fx]?.emitParticleAt(x, y, n);
  }

  /** 물결 고리(배 둘레) */
  private ripple(x: number, y: number) {
    const g = this.scene.add.ellipse(x, y, 18, 7).setStrokeStyle(1.2, 0xe8f4ff, 0.7).setDepth(0.45);
    this.objs.push(g);
    this.scene.tweens.add({ targets: g, scaleX: 3.2, scaleY: 3.2, alpha: 0, duration: 1800, ease: 'Sine.easeOut', onComplete: () => g.destroy() });
  }

  private worker(d: VillagerDef) {
    const sc = this.scene;
    frames(sc, `vil_${d.kind}`, 2);
    const m = M[d.kind];
    const s = DISPLAY * (d.scale ?? 1);
    const img = sc.add.image(d.x, d.y, `vil_${d.kind}`, `f${m.restFrame}`).setOrigin(0.5, 1).setScale(s).setFlipX(!!d.flip).setDepth(0.5 + d.y / 10000);
    this.objs.push(img);
    const tempo = rnd(0.82, 1.2); // 주민마다 손 빠르기
    const at = (p: [number, number]) => ({ x: img.x + p[0] * s * (img.flipX ? -1 : 1), y: img.y + p[1] * s });

    // 쉬는 동안 숨쉬기(살짝 부풀었다 줄어듦)
    const breathe = sc.tweens.add({ targets: img, scaleY: s * 1.012, duration: rnd(900, 1300), yoyo: true, repeat: -1, ease: 'Sine.easeInOut', paused: true });

    let strikes = 0;
    const strike = (): void => {
      if (!img.active) return;
      if (strikes <= 0) return rest();
      // 준비 자세(들어 올림) — 매번 길이를 조금씩 다르게
      img.setFrame('f0');
      if (m.squash) sc.tweens.add({ targets: img, scaleY: s * (1 + m.squash * 0.5), duration: m.wind * tempo * 0.6, ease: 'Sine.easeOut' });
      sc.time.delayedCall(m.wind * tempo * rnd(0.85, 1.2), () => {
        if (!img.active) return;
        img.setFrame('f1');
        if (m.squash) sc.tweens.add({ targets: img, scaleY: { from: s * (1 - m.squash), to: s }, scaleX: { from: s * (1 + m.squash * 0.6), to: s }, duration: 160, ease: 'Back.easeOut' });
        const p = at(m.at);
        this.puff(m.fx, p.x + rnd(-2, 2), p.y + rnd(-2, 2));
        strikes--;
        sc.time.delayedCall(m.hit * tempo * rnd(0.85, 1.25), strike);
      });
    };
    const rest = (): void => {
      if (!img.active) return;
      img.setFrame(`f${m.restFrame}`);
      img.setScale(s);
      breathe.resume();
      // 쉬는 중 가끔 몸을 살짝 기울여 둘러봄
      if (Math.random() < 0.5) sc.tweens.add({ targets: img, angle: rnd(-2.2, 2.2), duration: 500, yoyo: true, hold: rnd(400, 1200), ease: 'Sine.easeInOut' });
      sc.time.delayedCall(rnd(m.rest[0], m.rest[1]), () => {
        breathe.pause();
        img.setScale(s);
        strikes = rint(m.burst[0], m.burst[1]);
        strike();
      });
    };
    // 시작 시점 흩뜨림: 일부는 쉬는 중, 일부는 일하는 중
    const startWork = () => {
      strikes = rint(m.burst[0], m.burst[1]);
      strike();
    };
    sc.time.delayedCall(rint(0, 2500), Math.random() < 0.5 ? rest : startWork);

    if (m.ambient) {
      const a = m.ambient;
      sc.time.addEvent({ delay: a.every, loop: true, callback: () => img.active && Math.random() < 0.8 && this.puff(a.fx, at(a.at).x + rnd(-2, 2), at(a.at).y) });
    }
    if (m.bob) sc.tweens.add({ targets: img, y: d.y + m.bob, angle: { from: -0.8, to: 0.8 }, duration: rnd(1300, 1700), yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    if (m.walk) {
      // 쟁기질: 고랑 따라 왕복, 끝에서 잠시 멈췄다 돌아섬
      const x0 = d.x;
      const far = x0 + m.walk * (d.flip ? -1 : 1);
      const go = (to: number) =>
        sc.tweens.add({
          targets: img,
          x: to,
          duration: Math.abs(to - img.x) * 110 * tempo,
          ease: 'Linear',
          onUpdate: () => (img.y = d.y - Math.abs(Math.sin(img.x * 0.25)) * 0.8),
          onComplete: () =>
            sc.time.delayedCall(rnd(900, 2200), () => {
              img.setFlipX(!img.flipX);
              go(to === far ? x0 : far);
            }),
        });
      go(far);
    }
    if (d.kind === 'chickens' && sc.textures.exists('vil_hen')) {
      for (let i = 0; i < 2; i++) this.hen(d.x + (i ? 26 : -30) * s, d.y + rnd(-4, 6), s);
    }
  }

  /** 닭: 근처를 종종걸음으로 돌아다니다 멈춰 쪼기 */
  private hen(x0: number, y0: number, s: number) {
    const sc = this.scene;
    const h = sc.add.image(x0, y0, 'vil_hen').setOrigin(0.5, 1).setScale(s).setDepth(0.5 + y0 / 10000);
    this.objs.push(h);
    const peck = (n: number, done: () => void): void => {
      if (!h.active) return;
      if (n <= 0) return done();
      sc.tweens.add({ targets: h, angle: h.flipX ? -24 : 24, duration: 90, yoyo: true, hold: 60, ease: 'Quad.easeIn', onComplete: () => sc.time.delayedCall(rnd(120, 420), () => peck(n - 1, done)) });
    };
    const wander = () => {
      if (!h.active) return;
      const tx = x0 + rnd(-26, 26);
      const ty = y0 + rnd(-8, 8);
      h.setFlipX(tx < h.x);
      const dist = Math.hypot(tx - h.x, ty - h.y);
      sc.tweens.add({
        targets: h,
        x: tx,
        y: ty,
        duration: Math.max(200, dist * rnd(45, 70)),
        ease: 'Linear',
        onUpdate: (tw) => (h.angle = Math.sin(tw.progress * Math.PI * 8) * 4),
        onComplete: () => {
          h.angle = 0;
          h.setDepth(0.5 + h.y / 10000);
          peck(rint(1, 4), () => sc.time.delayedCall(rnd(400, 1600), wander));
        },
      });
    };
    sc.time.delayedCall(rint(0, 1500), wander);
  }

  /** 걷는 주민: 경로를 따라 걸음 4프레임, 가끔 멈추고 끝에서 쉬었다 돌아섬 */
  private walker(w: WalkerDef) {
    const sc = this.scene;
    const key = `vilw_${w.kind}`;
    frames(sc, key, 4);
    const pts = w.path.map(([x, y]) => new Phaser.Math.Vector2(x, y));
    const img = sc.add.image(pts[0].x, pts[0].y, key, 'f0').setOrigin(0.5, 1).setScale(DISPLAY).setDepth(0.5 + pts[0].y / 10000);
    this.objs.push(img);
    const speed = (w.speed ?? 20) * rnd(0.85, 1.15); // px/초
    let f = 0;
    let stepT = 0;
    let i = 0;
    let dir = 1;
    let pause = rnd(0, 2000);
    const ev = sc.time.addEvent({
      delay: 33,
      loop: true,
      callback: () => {
        if (!img.active) return ev.remove();
        const dt = 33;
        if (pause > 0) {
          pause -= dt;
          img.setFrame('f0');
          return;
        }
        const target = pts[i + dir];
        if (!target) {
          dir = -dir;
          pause = rnd(1500, 4000);
          return;
        }
        const dx = target.x - img.x;
        const dy = target.y - img.y;
        const dist = Math.hypot(dx, dy);
        const step = (speed * dt) / 1000;
        if (dist <= step) {
          img.setPosition(target.x, target.y);
          i += dir;
          if (Math.random() < 0.15) pause = rnd(600, 1800); // 가끔 멈춰 섬
        } else {
          img.x += (dx / dist) * step;
          img.y += (dy / dist) * step;
        }
        if (Math.abs(dx) > 0.5) img.setFlipX(dx < 0);
        img.setDepth(0.5 + img.y / 10000);
        stepT += dt;
        if (stepT > 1000 / Math.max(5, speed / 3.2)) {
          stepT = 0;
          f = (f + 1) % 4;
          img.setFrame(`f${f}`);
        }
      },
    });
  }

  destroy() {
    for (const o of this.objs) o.destroy();
    this.objs = [];
  }
}

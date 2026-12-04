import Phaser from 'phaser';

/**
 * 맵 주민 생활 연출(전투와 무관한 배경 장식): 밭갈이·그물질·외양간·대장간·장작 패기·쟁기질·우물·빨래·닭 모이·도리깨질.
 * 그림: public/sprites/villagers/<kind>.png = 2프레임 가로 띠(scripts/build_villagers.py, Gemini 원본 art_ref/villagers/).
 * 배치: 스테이지 JSON `villagers: [{ kind, x, y, flip?, scale? }]` — (x, y)는 발밑(그림 아래 가운데).
 */
export type VillagerKind =
  | 'farmer' | 'fisher' | 'smith' | 'cowshed' | 'woodcutter' | 'plough'
  | 'well' | 'washer' | 'chickens' | 'thresher';

export interface VillagerDef {
  kind: VillagerKind;
  x: number;
  y: number;
  flip?: boolean;
  scale?: number;
}

/** 동작별 프레임 유지 시간(ms): [준비 자세, 내리치는 자세]. walk = 좌우 왕복 거리(px) */
const MOTION: Record<VillagerKind, { hold: [number, number]; walk?: number; bob?: number }> = {
  farmer: { hold: [520, 300] },
  fisher: { hold: [1300, 1600], bob: 1.5 },
  smith: { hold: [380, 220] },
  cowshed: { hold: [1200, 900] },
  woodcutter: { hold: [700, 380] },
  plough: { hold: [420, 420], walk: 46 },
  well: { hold: [900, 900] },
  washer: { hold: [420, 260] },
  chickens: { hold: [800, 700] },
  thresher: { hold: [450, 300] },
};

const KINDS = Object.keys(MOTION) as VillagerKind[];
const DISPLAY = 0.65; // 저장본(원본의 1/2) 표시 배율 — 병사(약 50px)보다 조금 작게

export function preloadVillagers(scene: Phaser.Scene, defs: VillagerDef[] | undefined) {
  const need = new Set((defs ?? []).map((d) => d.kind));
  for (const k of KINDS) {
    if (!need.has(k) || scene.textures.exists(`vil_${k}`)) continue;
    // 프레임 크기는 그림마다 달라 로드 후 나눈다(image로 받고 create에서 프레임 등록)
    scene.load.image(`vil_${k}`, `sprites/villagers/${k}.png`);
  }
}

function ensureFrames(scene: Phaser.Scene, kind: VillagerKind) {
  const tex = scene.textures.get(`vil_${kind}`);
  if (tex.has('f1')) return;
  const src = tex.getSourceImage() as HTMLImageElement;
  const fw = Math.floor(src.width / 2);
  tex.add('f0', 0, 0, 0, fw, src.height);
  tex.add('f1', 0, fw, 0, fw, src.height);
}

export class Villagers {
  private items: Phaser.GameObjects.Image[] = [];

  constructor(scene: Phaser.Scene, defs: VillagerDef[] | undefined) {
    for (const d of defs ?? []) {
      if (!scene.textures.exists(`vil_${d.kind}`)) continue;
      ensureFrames(scene, d.kind);
      const m = MOTION[d.kind];
      const img = scene.add
        .image(d.x, d.y, `vil_${d.kind}`, 'f0')
        .setOrigin(0.5, 1)
        .setScale(DISPLAY * (d.scale ?? 1))
        .setFlipX(!!d.flip)
        // 배경(0) 위, 길 표시·부지(1~4) 아래 — 위쪽 주민이 아래쪽 주민에 가려지게 y로 미세 정렬
        .setDepth(0.5 + d.y / 10000);
      this.items.push(img);
      // 프레임 교대(주민마다 시작 시점을 흩뜨림)
      let f = 0;
      const step = () => {
        if (!img.active) return;
        f = 1 - f;
        img.setFrame(`f${f}`);
        scene.time.delayedCall(m.hold[f] * Phaser.Math.FloatBetween(0.85, 1.15), step);
      };
      scene.time.delayedCall(Phaser.Math.Between(0, m.hold[0]), step);
      if (m.walk) {
        // 쟁기질: 밭고랑을 따라 천천히 왕복, 끝에서 방향 전환
        const dir = d.flip ? -1 : 1;
        scene.tweens.add({
          targets: img,
          x: d.x + m.walk * dir,
          duration: m.walk * 120,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
          onYoyo: () => img.setFlipX(!img.flipX),
          onRepeat: () => img.setFlipX(!img.flipX),
        });
      }
      if (m.bob) {
        scene.tweens.add({ targets: img, y: d.y + m.bob, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    }
  }

  destroy() {
    for (const i of this.items) i.destroy();
    this.items = [];
  }
}

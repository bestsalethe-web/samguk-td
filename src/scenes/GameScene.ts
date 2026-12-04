import Phaser from 'phaser';
import { bgm, sfx } from '../game/audio';
import { currentDiff, diffDef } from '../game/difficulty';
import type { GameData, Loadout, Pt, StageDef, TowerDef } from '../types';
import { PathLine, dist, rand } from '../game/path';
import { Blocker, DamageSource, Enemy, FONT, Projectile, Shell, Soldier, Tower, UNIT_META } from '../game/entities';
import { TowerFx } from '../game/towerFx';
import { Telemetry } from '../game/telemetry';
import { Hero, HeroSystem } from '../game/hero';
import { MoraleSystem, gradeOf } from '../game/morale';
import { DuelOffer, DuelResult, DuelSystem } from '../game/duel';
import { simulateManual } from '../game/duelRules';
import { RecruitPost } from '../game/mapObjects';
import { Villagers, preloadVillagers } from '../game/villagers';
import { StratagemSystem } from '../game/stratagems';
import { BossSystem } from '../game/boss';
import { ReportSystem } from '../game/report';
import { ScoutSystem } from '../game/scout';
import { PORTRAIT, Rect, TutStep, Tutorial, tutorialDone } from '../game/tutorial';
import { defaultLoadout, grantFirst, loadSave, settleWin, starsFor, writeSave } from '../game/save';
import { grantLoot, lootBonus } from '../game/loot';
import { itemIcon } from '../ui/itemIcons';
import { bannerOf, isSolo, leadDeploy, restBrothers } from '../game/deploy';
import { battleLevel, settleXp } from '../game/growth';
import type { LeadBanner } from '../types';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures, frame, fitText } from '../ui/theme';
import { tl } from '../i18n';

type Phase = 'prep' | 'spawning' | 'waiting' | 'clearing' | 'over';

interface QueuedSpawn {
  t: number;
  enemy: string;
  path: number;
}

const W = 1280;
const H = 720;
const HUD_H = 48;
const STEP = 1 / 60;

interface HeroCard {
  hero: Hero;
  bg: Phaser.GameObjects.Rectangle;
  title: Phaser.GameObjects.Text;
  status: Phaser.GameObjects.Text;
  hpBar: Phaser.GameObjects.Rectangle;
  btns: { bg: Phaser.GameObjects.Rectangle; text: Phaser.GameObjects.Text; skill: number }[];
  reinf: { bg: Phaser.GameObjects.Rectangle; text: Phaser.GameObjects.Text } | null;
}

const CARD_W = 176;
const CARD_H = 104;
/** 튜토리얼 말풍선 너비(src/game/tutorial.ts BW) */
const BUBBLE_W = 380;

export class GameScene extends Phaser.Scene {
  private gd!: GameData;
  private stage!: StageDef;
  private paths: PathLine[] = [];

  private gold = 0;
  private lives = 0;
  private now = 0; // 게임 시간(초)
  private speed = 1;
  /** 배속 사용 기록: 시뮬레이션이 돈 게임 시간·실제 시간과 그중 2배속 구간 */
  private speedLog = { sim: 0, real: 0, fastSim: 0, fastReal: 0 };
  private paused = false;
  private phase: Phase = 'prep';
  private waveIdx = -1; // 진행 중(또는 마지막 시작) 웨이브
  private waveClock = 0;
  private queue: QueuedSpawn[] = [];
  private countdown = 0;

  private enemies: Enemy[] = [];
  private towers: (Tower | null)[] = [];
  private projectiles: Projectile[] = [];
  private shells: Shell[] = [];
  private towerFx!: TowerFx;
  private tele!: Telemetry;
  private dmgMult = 1;
  private heroSys!: HeroSystem;
  private selHero: Hero | null = null;
  private placing: Hero | null = null; // 원군 배치 대기
  private noHeroes = false;
  /** 주전기(주전 출전 시) */
  private banner: LeadBanner | null = null;
  /** 일기토로 이긴 적장 key(1-3 셋째 합류 조건) */
  private duelWins = new Set<string>();
  /** 이번 판 일기토 경험치(장수 id → 추가 경험치) */
  private duelXp: Record<string, number> = {};
  private xpLines: import('../game/growth').XpLine[] | null = null;
  private cards: HeroCard[] = [];
  private autoBtn!: UiButton;
  private morale!: MoraleSystem;
  duel!: DuelSystem;
  private airPaths = new Set<number>();
  private rallyTower: Tower | null = null; // 집결지 이동 대기
  private recruits: RecruitPost[] = [];
  loadout!: Loadout;
  strat!: StratagemSystem;
  boss!: BossSystem;
  reports!: ReportSystem;
  scout!: ScoutSystem;
  /** 1-1 튜토리얼(처음 1회). 없으면 null */
  tut: Tutorial | null = null;
  /** create 완료(씬 객체가 재사용되므로 자동 실측은 이 값을 기다림) */
  ready = false;
  /** 적 정보 카드 등 전투 정지 화면 */
  private modal = false;
  /** 이번 판 병장기 획득 기록 */
  private rewardLines: string[] = [];

  // UI
  private hudLives!: Phaser.GameObjects.Text;
  private hudGold!: Phaser.GameObjects.Text;
  private hudWave!: Phaser.GameObjects.Text;
  private hudTime!: Phaser.GameObjects.Text;
  private speedBtn!: UiButton;
  private pauseBtn!: UiButton;
  private panel: Phaser.GameObjects.Container | null = null;
  private rangeCircle!: Phaser.GameObjects.Arc;
  private toastText!: Phaser.GameObjects.Text;
  private slotGfx: Phaser.GameObjects.Shape[] = [];

  constructor() {
    super('game');
  }

  init(params: { stageId: string; loadout?: Loadout }) {
    this.gd = this.registry.get('gameData') as GameData;
    this.stage = this.gd.stages.find((s) => s.id === params.stageId)!;
    this.loadout = params.loadout ?? defaultLoadout(this.gd, this.stage);
    this.ready = false;
    this.modal = false;
    this.rewardLines = [];
    this.paths = this.stage.paths.map((p) => new PathLine(p));
    this.gold = this.stage.startGold;
    // 주전 제도(기획안 v1.4 4-4): 단독 출전 시작 금 +100, 주전기
    this.banner = bannerOf(this.gd, this.stage, this.loadout)?.banner ?? null;
    this.duelWins = new Set();
    this.duelXp = {};
    this.xpLines = null;
    if (isSolo(this.stage, this.loadout)) this.gold += this.gd.heroRules.lead?.soloGold ?? 0;
    this.lives = this.stage.lives;
    this.now = 0;
    this.speed = Number(new URLSearchParams(location.search).get('speed')) || 1;
    this.speedLog = { sim: 0, real: 0, fastSim: 0, fastReal: 0 };
    this.paused = false;
    this.phase = 'prep';
    this.waveIdx = -1;
    this.waveClock = 0;
    this.queue = [];
    this.countdown = 0;
    this.enemies = [];
    this.towers = this.stage.slots.map(() => null);
    this.projectiles = [];
    this.shells = [];
    this.slotGfx = [];
    this.panel = null;
    this.tele = new Telemetry(this.stage.id);
    this.dmgMult = this.stage.heroStandInDamageMult ?? this.gd.rules.heroStandInDamageMult ?? 1;
    this.tele.damageMult = this.dmgMult;
    const q = new URLSearchParams(location.search);
    this.noHeroes = q.get('noheroes') === '1'; // 비교 실측용: 영웅 없이
    this.selHero = null;
    this.placing = null;
    this.cards = [];
    this.rallyTower = null;
    this.recruits = [];
    this.airPaths = new Set(this.stage.airPaths ?? []);
    this.tut = null;
    (window as unknown as { __td: unknown }).__td = this; // 자동 테스트·콘솔 디버그용
  }

  preload() {
    const bg = this.stage.background;
    if (bg && !this.textures.exists(`map_${this.stage.id}`)) this.load.image(`map_${this.stage.id}`, bg);
    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (meta.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
    // 적·적장·보스·병영 병사 동작 시트, 타워 건물 이미지
    for (const meta of Object.values(this.gd.unitSprites)) {
      if (meta.url && !this.textures.exists(`unit_${meta.key}`)) this.load.spritesheet(`unit_${meta.key}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
    for (const [k, url] of Object.entries(this.gd.towerImages)) {
      if (!this.textures.exists(`tower_${k}`)) this.load.image(`tower_${k}`, url);
    }
    // 맵 오브젝트 건물 그림(모병소, Gemini 원본)
    if (this.stage.objects?.length && !this.textures.exists('obj_recruit_post')) this.load.image('obj_recruit_post', 'sprites/objects/recruit_post.png');
    preloadVillagers(this, this.stage.villagers, this.stage.walkers);
    if (this.stage.id === '1-1' && !this.textures.exists(PORTRAIT)) this.load.image(PORTRAIT, 'ui/advisor_jian_yong.png'); // 튜토리얼 화자
  }

  /** 적·병사 애니메이션 등록(시트가 있을 때만) */
  private setupUnitAnims() {
    Object.assign(UNIT_META, this.gd.unitSprites);
    for (const meta of Object.values(this.gd.unitSprites)) {
      const tex = `unit_${meta.key}`;
      if (!this.textures.exists(tex)) continue;
      for (const a of meta.anims) {
        const key = `${tex}_${a.key.split('_').pop()}`;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(tex, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
      }
    }
  }

  create() {
    this.towerFx = new TowerFx(this);
    bgm(this, 'battle');
    ensureUiTextures(this);
    this.setupUnitAnims();
    this.drawMap();
    new Villagers(this, this.stage.villagers, this.stage.walkers);
    this.buildHud();
    this.setupHeroes();
    this.rangeCircle = this.add.circle(0, 0, 10, 0xf3e9d2, 0.1).setStrokeStyle(2, C.goldHi, 0.85).setDepth(5).setVisible(false);
    this.toastText = this.add
      .text(W / 2, HUD_H + 26, '', { fontFamily: FONT, fontSize: '17px', color: CSS.paper, fontStyle: 'bold', backgroundColor: '#1b1713e8', padding: { x: 16, y: 7 } })
      .setOrigin(0.5)
      .setDepth(100)
      .setVisible(false);
    this.setupMoraleDuel();
    this.setupObjects();
    this.setupSupport();
    this.setupTutorial();
    this.input.keyboard?.on('keydown-ENTER', () => this.tut?.holding && this.tut.next());
    this.input.keyboard?.on('keydown-SPACE', () => (this.tut?.holding ? this.tut.next() : this.reports.busy ? this.reports.close() : this.duel.busy ? this.duel.tap() : this.togglePause()));
    this.input.keyboard?.on('keydown-D', () => {
      if (this.tut?.holding) return;
      if (!this.paused && !this.modal && this.phase !== 'over') this.duel.openFirst();
    });
    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.tut?.holding) return;
      this.strat.cancel();
      this.rallyTower = null;
      this.closePanel();
      this.selectHero(null);
      this.placing = null;
    });
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => this.onKey(ev));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length > 0) return;
      const pt = { x: Phaser.Math.Clamp(p.worldX, 20, W - 20), y: Phaser.Math.Clamp(p.worldY, HUD_H + 20, H - 20) };
      if (this.strat.click(pt)) {
        this.closePanel();
        return;
      }
      if (this.rallyTower) {
        const t = this.rallyTower;
        this.rallyTower = null;
        if (t.moveRally({ x: p.worldX, y: p.worldY })) this.floatText(t.rally!, tl('집결'), '#7fd0ff');
        else this.toast(tl('집결지는 망루 반경 {0}px 안의 길만 가능합니다', [t.def.rallyRange ?? 150]), 2);
        this.rangeCircle.setVisible(false);
        return;
      }
      if (this.placing) {
        this.heroSys.summon(this.placing, pt);
        this.placing = null;
      } else if (this.selHero && !this.panel) {
        this.heroSys.moveHero(this.selHero, pt);
        this.showHeroRange(this.selHero);
      }
      this.closePanel();
    });
    this.ready = true;
    if (!this.tut) this.toast(
      this.heroSys.heroes.length
        ? tl('{0} {1} · 영웅을 눌러 위치 지정, 부지를 눌러 망루 건설, 척후 패의 「출진」으로 시작', [this.stage.id, this.stage.name])
        : tl('{0} {1} · 부지를 눌러 망루를 짓고, 척후 패의 「출진」을 눌러 시작', [this.stage.id, this.stage.name]),
    );
  }

  // ───────────────────────── 맵 ─────────────────────────
  private drawMap() {
    const painted = this.textures.exists(`map_${this.stage.id}`);
    if (painted) this.add.image(W / 2, H / 2, `map_${this.stage.id}`); // 정식 맵: 길·본진·부지 석축은 배경 그림(scripts/build_maps.py)
    else this.add.rectangle(W / 2, H / 2, W, H, 0x3b4a3a);
    const g = this.add.graphics().setDepth(1);
    this.stage.paths.forEach((p, idx) => {
      if (!this.airPaths.has(idx)) return;
      // 공중 경로: 길 없이 하늘색 점선
      for (let k = 0; k < p.length - 1; k++) {
        const a = p[k];
        const b = p[k + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        for (let d = 0; d < len; d += 26) {
          const t0 = d / len;
          const t1 = Math.min(1, (d + 14) / len);
          g.lineStyle(painted ? 3 : 4, painted ? 0x4f8f86 : 0x9fd8f0, painted ? 0.45 : 0.55);
          g.lineBetween(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
        }
      }
      this.add.text(Math.max(p[0].x, 0) + 20, p[0].y - 24, tl('공중 경로'), { fontFamily: FONT, fontSize: '13px', color: painted ? '#2f5f58' : '#9fd8f0', fontStyle: painted ? 'bold' : 'normal' }).setDepth(3);
    });
    for (const p of this.stage.paths.filter((_, idx) => !this.airPaths.has(idx))) {
      if (painted) break;
      g.lineStyle(52, 0x8c7a5b, 1);
      g.beginPath();
      g.moveTo(p[0].x, p[0].y);
      for (const q of p.slice(1)) g.lineTo(q.x, q.y);
      g.strokePath();
      for (const q of p) g.fillStyle(0x8c7a5b).fillCircle(q.x, q.y, 26);
    }
    // 본진(출구)
    const ends = new Map<string, Pt>();
    for (const p of this.stage.paths.filter((_, idx) => !this.airPaths.has(idx))) {
      const e = p[p.length - 1];
      ends.set(`${e.x},${e.y}`, e);
    }
    for (const e of ends.values()) {
      const x = Math.min(e.x, W - 36);
      if (painted) {
        const at = this.stage.baseLabel ?? { x: x - 20, y: e.y - 70 };
        this.add
          .text(at.x, at.y, tl('본진'), { fontFamily: FONT, fontSize: '15px', color: '#f4efe3', fontStyle: 'bold', backgroundColor: '#b23a2e', padding: { x: 6, y: 2 } })
          .setOrigin(0.5)
          .setDepth(3);
        continue;
      }
      this.add.rectangle(x, e.y, 56, 90, 0x6b3a2a).setStrokeStyle(3, 0x2a1a12).setDepth(2);
      this.add.text(x, e.y, tl('본진'), { fontFamily: FONT, fontSize: '15px', color: '#fff' }).setOrigin(0.5).setDepth(3);
    }
    // 부지
    this.stage.slots.forEach((s, i) => {
      // 정식 맵: 석축은 배경 그림, 빈 부지엔 인주 표식(테두리)만
      const r = painted
        ? this.add.ellipse(s.x, s.y, 60, 40, 0xb23a2e, 0.06).setStrokeStyle(2, 0xb23a2e, 0.85).setDepth(4).setInteractive({ useHandCursor: true, pixelPerfect: false })
        : this.add
            .rectangle(s.x, s.y, 48, 48, 0x000000, 0.18)
            .setStrokeStyle(2, 0xe8e2c8, 0.7)
            .setDepth(4)
            .setInteractive({ useHandCursor: true });
      r.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        this.onSlot(i);
      });
      // 빈 부지 호버: 금빛 테두리 + 살짝 커짐(건설 가능 표시)
      r.on('pointerover', () => {
        if (this.towers[i]) return;
        r.setStrokeStyle(3, C.goldHi, 1);
        this.tweens.add({ targets: r, scale: 1.08, duration: 100 });
      });
      r.on('pointerout', () => {
        if (this.towers[i]) return;
        r.setStrokeStyle(2, painted ? 0xb23a2e : 0xe8e2c8, painted ? 0.85 : 0.7);
        this.tweens.add({ targets: r, scale: 1, duration: 100 });
      });
      this.slotGfx.push(r as Phaser.GameObjects.Shape);
    });
    // 진입로 척후 깃발은 ScoutSystem(setupSupport)
  }

  // ───────────────────────── HUD ─────────────────────────
  private buildHud() {
    // 상단 바: 칠기 띠 + 금선. 왼쪽 인장 아이콘 수치, 가운데 사기 게이지(MoraleSystem), 오른쪽 버튼
    const g = this.add.graphics().setDepth(90);
    this.add.tileSprite(0, 0, W, HUD_H, 'ui_lacquer').setOrigin(0).setDepth(89.9);
    g.fillGradientStyle(0x3a2e22, 0x3a2e22, 0x0d0b09, 0x0d0b09, 0.55, 0.55, 0.8, 0.8).fillRect(0, 0, W, HUD_H);
    g.lineStyle(2, C.gold, 0.9).lineBetween(0, HUD_H - 1, W, HUD_H - 1);
    g.lineStyle(1, C.verm, 0.8).lineBetween(0, HUD_H - 4, W, HUD_H - 4);
    const chip = (x: number, seal: string, sealColor: number, w: number) => {
      g.fillStyle(sealColor, 1).fillRect(x, HUD_H / 2 - 13, 24, 24);
      g.lineStyle(1, 0xf3e9d2, 0.5).strokeRect(x + 2, HUD_H / 2 - 11, 20, 20);
      this.add.text(x + 12, HUD_H / 2 - 1, seal, { fontFamily: FONT_TITLE, fontSize: '16px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5).setDepth(91);
      void w;
      return this.add.text(x + 31, HUD_H / 2 - 1, '', { fontFamily: FONT, fontSize: '19px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(91);
    };
    this.hudLives = chip(12, '命', C.verm, 70);
    this.hudGold = chip(88, '金', 0x9a7a2a, 90);
    this.hudWave = chip(188, '波', 0x3d5a6e, 80);
    this.hudTime = this.add.text(278, HUD_H / 2 - 1, '', { fontFamily: FONT, fontSize: '15px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(91);
    this.add.text(336, HUD_H / 2 - 1, `${this.stage.id} ${this.stage.name}`, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(91);
    const by = HUD_H / 2 - 1;
    new UiButton(this, W - 10, by, 64, 32, tl('나가기'), () => this.endGame('quit'), { origin: 'right', tone: 'verm', size: 13 });
    new UiButton(this, W - 80, by, 48, 32, tl('기록'), () => this.downloadLog(), { origin: 'right', size: 13 });
    this.speedBtn = new UiButton(this, W - 134, by, 70, 32, tl('▶ {0}배속', [this.speed]), () => this.cycleSpeed(), { origin: 'right', size: 13 });
    this.pauseBtn = new UiButton(this, W - 210, by, 84, 32, tl('Ⅱ 일시정지'), () => this.togglePause(), { origin: 'right', size: 13 });
    this.autoBtn = new UiButton(this, W - 300, by, 80, 32, tl('스킬 수동'), () => this.toggleAutoSkill(), { origin: 'right', size: 13 });
  }

  /** 「스킬 자동」: 장수 스킬만 보수적으로 자동 사용(계책은 항상 수동) */
  private toggleAutoSkill() {
    this.heroSys.autoSkill = !this.heroSys.autoSkill;
    this.heroSys.autoConservative = true;
    this.autoBtn.setText(this.heroSys.autoSkill ? tl('스킬 자동') : tl('스킬 수동'));
  }

  private updateHud() {
    const total = this.stage.waves.length;
    const wave = Math.max(0, this.waveIdx + 1);
    const mm = Math.floor(this.now / 60);
    const ss = Math.floor(this.now % 60);
    this.hudLives.setText(String(this.lives)).setColor(this.lives <= 5 ? CSS.verm : CSS.paper);
    if (this.hudGold.text !== String(this.gold)) {
      const up = Number(this.hudGold.text || 0) < this.gold;
      this.hudGold.setText(String(this.gold)).setColor(up ? '#fff1c8' : CSS.paper);
      this.tweens.killTweensOf(this.hudGold);
      this.hudGold.setScale(up ? 1.12 : 0.94);
      this.tweens.add({ targets: this.hudGold, scale: 1, duration: 220, onComplete: () => this.hudGold.setColor(CSS.paper) });
    }
    this.hudWave.setText(`${wave}/${total}`);
    this.hudTime.setText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`);
    this.scout.update();
    this.strat.refresh();
  }

  /** 척후 깃발 아래 문구 */
  private scoutLabel(): string {
    if (this.phase === 'prep') return tl('W1 출진 대기');
    const bonus = this.earlyBonus();
    return tl('W{0} · {1}초{2}', [this.waveIdx + 2, Math.ceil(this.countdown), bonus > 0 ? tl(' · +{0}금', [bonus]) : '']);
  }

  /** 다음 웨이브에 적이 지나갈 경로 */
  nextPaths(): Set<number> {
    const idx = this.phase === 'prep' ? 0 : this.waveIdx + 1;
    const w = this.stage.waves[idx];
    return new Set((w?.spawns ?? []).map((sp) => Math.min(sp.path, this.paths.length - 1)));
  }

  /** 진입로 계열 아이콘(첩보 0단계 정보 = 계열) */
  private scoutIcons(paths: number[]): string {
    const idx = this.phase === 'prep' ? 0 : this.waveIdx + 1;
    const w = this.stage.waves[idx];
    const cats = new Set<string>();
    for (const sp of w?.spawns ?? []) if (paths.includes(Math.min(sp.path, this.paths.length - 1))) cats.add(this.enemyCategory(sp.enemy));
    return [...cats].join(' · ');
  }

  // ───────────────────────── 첩보 예고(기획안 3-9) ─────────────────────────
  /** 첩보 등급: 0 책사 없음 / 1 책사 1기 이상 / 2 군사부 1기 이상. 조건은 rules.intel */
  intelGrade(): number {
    const c = this.gd.rules.intel ?? { grade1: { family: 'mage', minTier: 1 }, grade2: { family: 'mage', minTier: 3 } };
    const has = (q: { family: string; minTier: number }) => this.towers.some((t) => t && t.def.family === q.family && t.def.tier >= q.minTier);
    return has(c.grade2) ? 2 : has(c.grade1) ? 1 : 0;
  }

  /** 다음 웨이브 예고 문구(대기 중에만). 등급별 공개 범위가 다름. only=진입로 경로만 */
  intelReport(only?: number[]): string {
    const idx = this.phase === 'prep' ? 0 : this.waveIdx + 1;
    const wave = this.stage.waves[idx];
    if (!wave) return '';
    const grade = this.intelGrade();
    const multi = this.paths.length > 1;
    const lines: string[] = [tl('척후 보고 · W{0} · 첩보 {1}단계{2}', [idx + 1, grade, grade === 0 ? tl(' (책사 없음)') : grade === 1 ? tl(' (책사)') : tl(' (군사부)')])];
    // 출현 순번 계산용 시간순 목록
    const order: { t: number; enemy: string; path: number }[] = [];
    for (const sp of wave.spawns) for (let k = 0; k < sp.count; k++) order.push({ t: sp.delay + k * sp.interval, enemy: sp.enemy, path: sp.path });
    order.sort((a, b) => a.t - b.t);
    const pathCount = Math.max(this.paths.length, ...order.map((o) => o.path + 1));
    for (let p = 0; p < Math.min(pathCount, this.paths.length); p++) {
      if (only && !only.includes(p)) continue;
      const here = order.filter((o) => Math.min(o.path, this.paths.length - 1) === p);
      const head = multi ? tl('경로 {0}: ', [p + 1]) : '';
      if (!here.length) {
        lines.push(tl('{0}적 없음', [head]));
        continue;
      }
      if (grade === 0) {
        const cats = new Set(here.map((o) => this.enemyCategory(o.enemy)));
        lines.push(`${head}${[...cats].join('·')}`);
      } else {
        const counts = new Map<string, number>();
        for (const o of here) if (this.gd.enemies[o.enemy]?.kind === '일반') counts.set(o.enemy, (counts.get(o.enemy) ?? 0) + 1);
        const list = [...counts].map(([k, n]) => `${this.gd.enemies[k]?.name ?? k}×${n}`).join(' · ');
        lines.push(`${head}${list || (grade >= 2 ? tl('일반 병력 없음') : tl('병력 정보 불명'))}`);
      }
    }
    if (grade < 2) lines.push(grade === 0 ? tl('※ 책사 망루를 지으면 종류·수량 공개') : tl('※ 군사부(책사 3단계)면 적장·사기 저항 공개'));
    if (grade >= 2) {
      const dist = new Map<string, number>();
      for (const o of order) {
        if (only && !only.includes(Math.min(o.path, this.paths.length - 1))) continue;
        const d = this.gd.enemies[o.enemy];
        if (!d || d.kind !== '일반') continue;
        const g = d.morale ?? '하';
        dist.set(g, (dist.get(g) ?? 0) + 1);
      }
      const ordered = ['하', '중', '상', '면역'].filter((g) => dist.has(g)).map((g) => `${tl(g)} ${dist.get(g)}`);
      if (ordered.length) lines.push(tl('사기 저항: {0}', [ordered.join(' · ')]));
      const leaders = order.map((o, i) => ({ ...o, i })).filter((o) => this.gd.enemies[o.enemy]?.kind !== '일반' && (!only || only.includes(Math.min(o.path, this.paths.length - 1))));
      lines.push(
        leaders.length
          ? tl('적장: {0}', [leaders.map((o) => tl('{0}({1}{2}번째 출현)', [this.gd.enemies[o.enemy].name, multi ? tl('경로 {0}, ', [o.path + 1]) : '', o.i + 1])).join(', ')])
          : tl('적장: 없음'),
      );
    }
    return lines.join('\n');
  }

  private enemyCategory(key: string): string {
    const d = this.gd.enemies[key];
    return d?.category ?? (d?.cavalry ? tl('기병') : tl('보병'));
  }

  /** 배속: 1배 ↔ 2배 */
  private cycleSpeed() {
    this.setSpeed(this.speed > 1 ? 1 : 2);
  }

  private setSpeed(v: number) {
    this.speed = v;
    this.speedBtn.setText(tl('{0} {1}배속', [this.speed > 1 ? '▶▶' : '▶', this.speed])).setTone(this.speed > 1 ? 'gold' : 'ink');
  }

  /** 일기토·적 정보 카드·보스 등장: 2배속이면 1배로 자동 복귀 */
  private slowDown() {
    if (this.speed <= 1) return;
    this.setSpeed(1);
    const t = this.speedBtn.text;
    this.tweens.killTweensOf(t);
    t.setScale(1.25).setColor('#fff1c8');
    this.tweens.add({ targets: t, scale: 1, duration: 320, onComplete: () => this.speedBtn.setTone(this.speed > 1 ? 'gold' : 'ink') });
  }

  private togglePause() {
    if (this.phase === 'over') return;
    this.paused = !this.paused;
    this.pauseBtn.setText(this.paused ? tl('▶ 계속') : tl('Ⅱ 일시정지')).setTone(this.paused ? 'jade' : 'ink');
    if (this.paused) this.toast(tl('일시정지 (스페이스: 계속)'), 99999);
    else this.toastText.setVisible(false);
  }

  private toast(msg: string, secs = 3) {
    this.toastText.setText(msg).setVisible(true);
    this.time.removeAllEvents();
    if (secs < 9999) this.time.delayedCall(secs * 1000, () => this.toastText.setVisible(false));
  }

  // ───────────────────────── 영웅 ─────────────────────────
  /** 1-3 셋째 형제 합류: 정해진 웨이브 시작 시(조건 적장을 일기토로 이겼으면 earlyWave) */
  private checkLateJoin(idx: number) {
    const wave = idx + 1;
    for (const h of this.heroSys.heroes) {
      const lj = h.lateJoin;
      if (!lj) continue;
      const early = lj.earlyWave && lj.duelLeader && this.duelWins.has(lj.duelLeader);
      if (wave < (early ? lj.earlyWave! : lj.wave)) continue;
      const lead = this.heroSys.heroes.find((o) => o.present && o.alive) ?? this.heroSys.heroes[0];
      const at = lead ? { x: lead.post.x + 40, y: lead.post.y + 30 } : h.post;
      this.heroSys.joinLate(h, at);
      this.burst(at, 0xf2d27a, 50);
      this.toast(early ? tl('{0} 합류! 장보 일기토 승리로 앞당겨 도착 — 3형제 결속', [h.name]) : tl('{0} 합류! 장각 결전에 3형제가 모였다', [h.name]), 4);
      sfx(this, 'wave_start');
      if (h.log) h.log.summons++;
    }
  }

  private setupHeroes() {
    // 스프라이트 애니메이션 등록(있을 때만)
    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (!this.textures.exists(`hero_${id}`)) continue;
      for (const a of meta.anims) {
        const name = a.key.split('_').pop();
        const key = `hero_${id}_${name}`;
        if (!this.anims.exists(key))
          this.anims.create({ key, frames: this.anims.generateFrameNumbers(`hero_${id}`, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
      }
    }
    this.heroSys = new HeroSystem({
      scene: this,
      gd: this.gd,
      paths: this.paths,
      enemies: () => this.enemies,
      towers: () => this.towers,
      waveNumber: () => this.waveIdx + 1,
      deal: (src, e, raw, opts) => this.dealDamage(src, e, opts?.ignoreArmor ? raw : raw * (1 - e.def.armor), !!opts?.skill),
      float: (p, t, c) => this.floatText(p, t, c),
      toast: (m, secs) => this.toast(m, secs),
      onRoar: (feared) => {
        for (const w of new Set(feared.filter((e) => gradeOf(e) !== '면역').map((e) => e.wave))) this.morale.roar(w);
      },
    });
    const q = new URLSearchParams(location.search);
    if (q.get('autoskill') === '1') this.heroSys.autoSkill = true;
    this.autoBtn.setText(this.heroSys.autoSkill ? tl('스킬 자동') : tl('스킬 수동'));
    if (this.noHeroes || !this.stage.heroes?.length) return;
    const mid = this.paths[0].pointAt(this.paths[0].length * 0.55);
    const spots = this.stage.heroSpots?.length ? this.stage.heroSpots : [mid];
    const ld = leadDeploy(this.gd, this.stage);
    if (ld) {
      // 주전 제도: 주전 + 자유 슬롯, 남은 형제는 원군 또는 조건부 합류
      const lr = this.gd.heroRules.lead;
      const heroes = this.loadout.heroes;
      const rest = restBrothers(this.gd, heroes);
      const lvl = this.stage.heroLevel ?? 1;
      const mult: Record<string, { atk?: number; hp?: number }> = {};
      if (isSolo(this.stage, this.loadout) && lr) mult[heroes[0]] = { atk: lr.soloAtk[heroes[0]] ?? 1, hp: lr.soloHp };
      if (this.banner?.hpMult) mult[heroes[0]] = { ...(mult[heroes[0]] ?? {}), hp: (mult[heroes[0]]?.hp ?? 1) * this.banner.hpMult };
      const d = ld.d;
      const reinf = d.reinforce ? rest.map((hero) => ({ hero, ...d.reinforce!, level: d.reinforce!.level ?? lvl })) : [];
      const late = d.lateJoin && rest.length ? { ids: rest, ...d.lateJoin } : null;
      // 시작 위치: 스테이지 기본 편성(heroes)에 있던 장수는 원래 자리, 나머지는 남은 자리 순서대로
      const base = this.stage.heroes ?? [];
      const free = spots.filter((_, k) => !heroes.some((h) => base.indexOf(h) === k));
      let fi = 0;
      const heroSpots = heroes.map((h) => (base.indexOf(h) >= 0 && spots[base.indexOf(h)] ? spots[base.indexOf(h)] : free[fi++] ?? spots[0]));
      // 장수 성장(기획안 v1.4 4-5): 장수별 레벨 = 누적 레벨(장별 상한) ↑ 권장 하한
      const levels: Record<string, number> = {};
      for (const id of [...heroes, ...rest]) levels[id] = battleLevel(this.gd, this.stage, id).level;
      this.heroSys.setup(heroes, heroSpots, lvl, reinf, { mult, levels, lead: ld.lead, late });
      this.tele.lead = { lead: ld.lead, solo: isSolo(this.stage, this.loadout), heroes: [...heroes], rest };
    } else this.heroSys.setup(this.loadout.heroes, spots, this.stage.heroLevel ?? 1, this.stage.reinforcements ?? []);
    if (this.stage.gear) this.applyGear();
    // 일기토 전리품: 모든 스테이지(봇은 기존 밸런스 유지를 위해 제외)
    if (!this.botMode) for (const h of this.heroSys.heroes) h.applyLoot(lootBonus(this.gd, h.id));
    this.tele.heroes = this.heroSys.heroes.map((h) => h.log);
    for (const h of this.heroSys.heroes) {
      h.gfx.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        this.selectHero(this.selHero === h ? null : h);
      });
    }
    this.buildCards();
  }

  /** 영웅 장비(기획안 v1.1 4-3): 저장된 무기 단련 단계 + 출진 준비에서 고른 갑옷. gear=true 스테이지만 */
  private applyGear() {
    const sv = loadSave();
    for (const h of this.heroSys.heroes) {
      const w = this.gd.gear.weapons[h.id];
      const lvl = sv.forge[h.id] ?? 0;
      const wl = w && lvl > 0 ? w.levels[lvl - 1] : null;
      const armorId = this.loadout.armor[h.id];
      const armor = armorId ? this.gd.gear.armors[armorId] ?? null : null;
      h.equip(w?.name ?? null, wl, armor);
    }
  }

  private selectHero(h: Hero | null) {
    this.selHero?.setSelected(false);
    this.selHero = h && h.present ? h : null;
    this.selHero?.setSelected(true);
    if (this.selHero) {
      this.closePanel();
      this.showHeroRange(this.selHero);
      this.toast(tl('{0} 선택 · 이동할 곳을 클릭 (ESC 취소)', [this.selHero.name]), 2);
    } else this.rangeCircle.setVisible(false);
  }

  private showHeroRange(h: Hero) {
    this.rangeCircle.setPosition(h.post.x, h.post.y).setRadius(this.gd.heroRules.engageRange).setVisible(true);
  }

  private onKey(ev: KeyboardEvent) {
    if (this.tut?.holding) return;
    const heroes = this.heroSys.heroes;
    const n = Number(ev.key);
    if (n >= 1 && n <= heroes.length) {
      const h = heroes[n - 1];
      if (h.present) this.selectHero(this.selHero === h ? null : h);
      else if (h.reinforcement) this.beginReinforce(h);
      return;
    }
    const k = ev.key.toLowerCase();
    if ((k === 'z' || k === 'x' || k === 'c') && !this.modal && !this.duel.busy) {
      this.selectHero(null);
      this.strat.key(k);
      return;
    }
    if ((k === 'q' || k === 'w') && this.selHero) this.castSkill(this.selHero, k === 'q' ? 0 : 1);
  }

  private castSkill(h: Hero, idx: number) {
    const s = h.actives[idx];
    if (!s || this.phase === 'over') return;
    const why = this.heroSys.cast(h, s);
    if (why) this.toast(`${s.def.name}: ${why}`, 1.5);
  }

  private beginReinforce(h: Hero) {
    const st = this.heroSys.reinforceState(h);
    if (!st.ok) {
      this.toast(st.label, 1.5);
      return;
    }
    this.selectHero(null);
    this.placing = h;
    this.toast(tl('{0} 원군: 배치할 곳을 클릭', [h.name]), 3);
  }

  /** 영웅 카드: 화면 오른쪽 위 세로 배치(기획안 1-3 차용 금지: 좌하단 영웅+주문 바 배치 회피) */
  private buildCards() {
    const x0 = W - CARD_W - 10;
    this.heroSys.heroes.forEach((h, i) => {
      const y0 = HUD_H + 8 + i * (CARD_H + 6);
      const color = typeof h.def.color === 'number' ? h.def.color : parseInt(h.def.color.replace('#', ''), 16);
      const { bg } = frame(this, x0, y0, CARD_W, CARD_H, { depth: 85, accent: C.gold, alpha: 0.92 });
      bg.setInteractive({ useHandCursor: true });
      this.add.rectangle(x0 + 4, y0 + 4, 4, CARD_H - 8, color, 1).setOrigin(0).setDepth(86);
      bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        if (h.present) this.selectHero(this.selHero === h ? null : h);
        else if (h.reinforcement) this.beginReinforce(h);
      });
      const title = this.add.text(x0 + 14, y0 + 6, '', { fontFamily: FONT_TITLE, fontSize: '15px', color: CSS.gold, fontStyle: 'bold' }).setDepth(86);
      const status = this.add.text(x0 + 14, y0 + 25, '', { fontFamily: FONT, fontSize: '11px', color: CSS.dim }).setDepth(86);
      this.add.rectangle(x0 + 14, y0 + 43, CARD_W - 22, 6, C.hpBg, 1).setOrigin(0, 0.5).setStrokeStyle(1, C.gold, 0.4).setDepth(86);
      const hpBar = this.add.rectangle(x0 + 15, y0 + 43, CARD_W - 24, 4, C.hp).setOrigin(0, 0.5).setDepth(86);
      const btns: HeroCard['btns'] = [];
      h.actives.forEach((sk, k) => {
        const bx = x0 + 12 + k * ((CARD_W - 18) / 2);
        const bw = (CARD_W - 18) / 2 - 4;
        const b = this.add.rectangle(bx, y0 + 52, bw, 26, C.ink2).setOrigin(0).setStrokeStyle(1, C.gold, 0.5).setDepth(86).setInteractive({ useHandCursor: true });
        const t = this.add.text(bx + bw / 2, y0 + 65, '', { fontFamily: FONT, fontSize: '11px', color: CSS.paper, align: 'center', fontStyle: 'bold' }).setOrigin(0.5).setDepth(87);
        b.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
          ev.stopPropagation();
          this.castSkill(h, k);
        });
        btns.push({ bg: b, text: t, skill: k });
        void sk;
      });
      const passives = h.skills.filter((sk) => !sk.def.active).map((sk) => sk.def.name).join('·');
      this.add.text(x0 + 14, y0 + 84, h.gearNames.length ? tl('장비 {0}', [h.gearNames.join('·')]) : tl('패시브 {0}', [passives]), { fontFamily: FONT, fontSize: '10px', color: CSS.mute }).setDepth(86);
      let reinf: HeroCard['reinf'] = null;
      if (h.reinforcement) {
        const rb = this.add.rectangle(x0 + 12, y0 + 52, CARD_W - 22, 26, 0x5a4520).setOrigin(0).setStrokeStyle(1, C.goldHi, 0.8).setDepth(88).setInteractive({ useHandCursor: true });
        const rt = this.add.text(x0 + 12 + (CARD_W - 22) / 2, y0 + 65, '', { fontFamily: FONT, fontSize: '12px', color: '#fff1c8', fontStyle: 'bold' }).setOrigin(0.5).setDepth(89);
        rb.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
          ev.stopPropagation();
          this.beginReinforce(h);
        });
        reinf = { bg: rb, text: rt };
      }
      this.cards.push({ hero: h, bg, title, status, hpBar, btns, reinf });
    });
  }

  private updateCards() {
    for (const c of this.cards) {
      const h = c.hero;
      const bondTxt = h.present && h.alive && h.bond >= 2 ? tl(' · 결속 {0}인', [h.bond]) : '';
      c.title.setScale(1).setText(`${h.isLead ? '主 ' : ''}${h.name} Lv${h.level}${h.reinforcement ? tl(' (원군)') : ''}${bondTxt}`);
      fitText(c.title, CARD_W - 24);
      let st: string;
      if (h.lateJoin) {
        const lj = h.lateJoin;
        st = lj.earlyWave && lj.duelLeader ? tl('W{0} 합류 (일기토 승리 W{1})', [lj.wave, lj.earlyWave]) : tl('W{0} 합류', [lj.wave]);
        if (lj.earlyWave && lj.duelLeader && this.duelWins.has(lj.duelLeader)) st = tl('W{0} 시작 때 합류', [lj.earlyWave]);
      } else if (h.benched) st = tl('일기토 패배 · 다음 웨이브 복귀');
      else if (!h.present) st = tl('대기 중');
      else if (!h.alive) st = h.reinforcement ? tl('전사(귀환)') : tl('부활 {0}초', [Math.ceil(h.respawnT)]);
      else st = `HP ${Math.ceil(h.hp)}/${h.maxHp} · ${h.ordered ? tl('이동') : h.inContact ? tl('교전') : tl('대기')}`;
      if (h.warGod > 0) st += tl(' · 무신 +{0}%', [Math.round(h.warGod * 100)]);
      c.status.setText(st);
      const hpR = h.present ? Math.max(0, h.hp / h.maxHp) : 0;
      c.hpBar.width = (CARD_W - 24) * hpR;
      c.hpBar.setFillStyle(hpR < 0.3 ? 0xd9563f : hpR < 0.6 ? 0xd9b04a : C.hp);
      c.bg.setFillStyle(this.selHero === h ? 0x5a4428 : C.ink, this.selHero === h ? 0.6 : 0.5);
      const keys = ['Q', 'W'];
      for (const b of c.btns) {
        const sk = h.actives[b.skill];
        const why = this.heroSys.canCast(h, sk);
        const ready = !why;
        b.bg.setFillStyle(ready ? 0x2f4a32 : C.ink2).setStrokeStyle(1, ready ? C.jadeHi : C.gold, ready ? 0.9 : 0.4);
        b.text.setText(`${sk.def.name}\n${sk.cd > 0 ? tl('{0}초', [Math.ceil(sk.cd)]) : ready ? tl('준비({0})', [keys[b.skill]]) : why}`);
        b.text.setFontSize(10).setScale(1);
        fitText(b.text, b.bg.width - 4);
        b.bg.setVisible(!c.reinf || h.present);
        b.text.setVisible(!c.reinf || h.present);
      }
      if (c.reinf) {
        const rs = this.heroSys.reinforceState(h);
        c.reinf.bg.setVisible(!h.present);
        c.reinf.text.setVisible(!h.present);
        c.reinf.bg.setFillStyle(rs.ok ? 0x6e5428 : 0x2a231c);
        c.reinf.text.setText(this.placing === h ? tl('배치할 곳 클릭') : rs.label);
      }
    }
  }

  // ───────────────────────── 건설 패널 ─────────────────────────
  private closePanel() {
    this.panel?.destroy();
    this.panel = null;
    if (!this.rallyTower) this.rangeCircle.setVisible(false);
  }

  private onSlot(i: number) {
    if (this.phase === 'over') return;
    this.rallyTower = null;
    this.closePanel();
    this.selectHero(null);
    this.placing = null;
    const s = this.stage.slots[i];
    const tower = this.towers[i];
    type Row = { title: string; desc?: string; cost?: number; refund?: number; icon?: string; enabled: boolean; cb: () => void; hover?: () => void };
    const rows: Row[] = [];
    if (!tower) {
      for (const fam of this.stage.families) {
        const key = `${fam}_1`;
        const def = this.gd.towers[key];
        if (!def) continue;
        rows.push({ title: def.name, cost: def.cost, desc: this.describe(def), icon: `tower_${key}`, enabled: this.gold >= def.cost, cb: () => this.build(i, key), hover: () => this.showRange(s, def) });
      }
    } else {
      const nextKey = tower.def.next;
      const next = nextKey ? this.gd.towers[nextKey] : undefined;
      if (next && nextKey && next.tier <= this.stage.towerTierCap) {
        rows.push({ title: tl('강화 → {0}', [next.name]), cost: next.cost, desc: this.describe(next), icon: `tower_${nextKey}`, enabled: this.gold >= next.cost, cb: () => this.upgrade(i), hover: () => this.showRange(s, next) });
      } else {
        rows.push({ title: next ? tl('이 스테이지 최대 단계({0})', [this.stage.towerTierCap]) : tl('최종 단계'), enabled: false, cb: () => {} });
      }
      const m = tower.def.mastery;
      if (m) {
        const cost = tower.masteryNextCost;
        const lvl = tower.masteryLevel;
        rows.push(
          cost != null
            ? { title: tl('숙련 「{0}」 Lv{1}', [m.name, lvl + 1]), cost, desc: m.desc[lvl] ?? '', enabled: this.gold >= cost, cb: () => this.buyMastery(i) }
            : { title: tl('숙련 「{0}」 최대(Lv{1})', [m.name, lvl]), desc: m.desc[lvl - 1] ?? '', enabled: false, cb: () => {} },
        );
      }
      if (tower.def.family === 'barracks') rows.push({ title: tl('집결지 이동'), desc: tl('반경 {0}px 안의 길 클릭', [tower.def.rallyRange ?? 150]), enabled: true, cb: () => this.beginRally(tower) });
      rows.push({ title: tl('판매'), refund: this.refundOf(tower), enabled: true, cb: () => this.sell(i) });
      this.showRange(s, tower.def);
    }
    const head = tower ? tower.def.name : tl('부지 {0} · 건설', [i + 1]);
    const sub = tower ? tl('투자 {0}금', [tower.invested]) : tl('보유 {0}금', [this.gold]);
    const items: Phaser.GameObjects.GameObject[] = [];
    const pw = 400;
    const rowH = (r: Row) => (r.desc ? 48 : 36);
    const ph = 44 + rows.reduce((t, r) => t + rowH(r) + 4, 0) + 6;
    const tile = this.add.tileSprite(0, 0, pw, ph, 'ui_lacquer').setOrigin(0);
    const bg = this.add.rectangle(0, 0, pw, ph, C.ink, 0.45).setOrigin(0);
    const deco = this.add.graphics();
    drawFrame(deco, 0, 0, pw, ph, C.gold);
    items.push(tile, bg, deco);
    items.push(this.add.text(14, 12, head, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }));
    items.push(this.add.text(pw - 14, 14, sub, { fontFamily: FONT, fontSize: '12px', color: CSS.dim }).setOrigin(1, 0));
    let y = 42;
    for (const r of rows) {
      const h = rowH(r);
      const sell = r.refund != null;
      const base = r.enabled ? (sell ? 0x4a1d18 : C.ink2) : 0x1f1a15;
      const hover = sell ? 0x6a231c : C.ink3;
      const rb = this.add.rectangle(8, y, pw - 16, h, base, 1).setOrigin(0).setStrokeStyle(1, sell ? C.vermHi : C.gold, r.enabled ? 0.55 : 0.2);
      items.push(rb);
      let tx = 18;
      if (r.icon && this.textures.exists(r.icon)) {
        const im = this.add.image(8 + 26, y + h / 2 + 2, r.icon).setOrigin(0.5);
        im.setScale(Math.min((h - 6) / im.height, 44 / im.width));
        if (!r.enabled) im.setAlpha(0.4);
        items.push(im);
        tx = 62;
      }
      const tc = r.enabled ? CSS.paper : '#6f6656';
      items.push(this.add.text(tx, y + (r.desc ? 7 : h / 2), r.title, { fontFamily: FONT, fontSize: '14px', color: tc, fontStyle: 'bold' }).setOrigin(0, r.desc ? 0 : 0.5));
      if (r.desc) items.push(this.add.text(tx, y + 27, r.desc, { fontFamily: FONT, fontSize: '11px', color: r.enabled ? CSS.dim : '#5f574a', wordWrap: { width: pw - tx - 90 } }));
      if (r.cost != null || sell) {
        const label = sell ? `+${r.refund}` : `${r.cost}`;
        const col = sell ? '#ffb4a6' : r.enabled ? CSS.gold : '#8a5a4a';
        items.push(this.add.text(pw - 20, y + h / 2, tl('{0}금', [label]), { fontFamily: FONT_TITLE, fontSize: '16px', color: col, fontStyle: 'bold' }).setOrigin(1, 0.5));
      }
      if (r.enabled) {
        rb.setInteractive({ useHandCursor: true });
        rb.on('pointerover', () => {
          rb.fillColor = hover;
          r.hover?.();
        });
        rb.on('pointerout', () => (rb.fillColor = base));
        rb.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
          ev.stopPropagation();
          r.cb();
          this.closePanel();
        });
      }
      y += h + 4;
    }
    const px = Phaser.Math.Clamp(s.x + 40, 8, W - pw - 8);
    const py = Phaser.Math.Clamp(s.y - ph / 2, HUD_H + 8, H - ph - 8);
    const finalX = s.x + 40 + pw > W - (CARD_W + 16) ? Math.max(8, s.x - 40 - pw) : px;
    this.panel = this.add.container(finalX, py, items).setDepth(96);
    bg.setInteractive(); // 패널 클릭이 배경 클릭으로 새지 않게
    this.panel.setAlpha(0).setScale(0.97);
    this.tweens.add({ targets: this.panel, alpha: 1, scale: 1, duration: 110, ease: 'Quad.Out' });
  }

  private beginRally(t: Tower) {
    this.selectHero(null);
    this.placing = null;
    this.rallyTower = t;
    this.rangeCircle.setPosition(t.pos.x, t.pos.y).setRadius(t.def.rallyRange ?? 150).setVisible(true);
    this.toast(tl('병사 집결지: 원 안의 길을 클릭 (ESC 취소)'), 3);
  }

  private describe(def: TowerDef): string {
    const base = tl('피해 {0}~{1} / {2}초 · 사거리 {3}', [def.dmgMin, def.dmgMax, def.attackSpeed, def.range]);
    if (def.family === 'archer') return base;
    if (def.family === 'mage') return tl('{0} · 술법', [base]);
    if (def.family === 'siege') return tl('{0} · 광역 {1}', [base, def.splashRadius]);
    return tl('병사 {0}명 HP {1}{2}', [def.soldierCount, def.soldierHp, def.soldierArmor ? tl(' 방어 {0}%', [Math.round(def.soldierArmor * 100)]) : '']);
  }

  private showRange(p: Pt, def: TowerDef) {
    const r = def.family === 'barracks' ? def.rallyRange ?? 0 : def.range ?? 0;
    this.rangeCircle.setPosition(p.x, p.y).setRadius(r).setVisible(true);
  }

  private refundOf(t: Tower): number {
    const rate = t.builtWaveCounter === this.waveIdx + 1 ? this.gd.rules.sellRefundBeforeWave : this.gd.rules.sellRefund;
    return Math.floor(t.invested * rate);
  }

  build(i: number, key: string): boolean {
    const def = this.gd.towers[key];
    if (!def || this.towers[i] || this.gold < def.cost) return false;
    this.gold -= def.cost;
    this.tele.goldSpent += def.cost;
    const t = new Tower(this, i, this.stage.slots[i], key, def, this.waveIdx + 1, this.now, this.paths.filter((_, k) => !this.airPaths.has(k)));
    t.fx = this.towerFx;
    t.refreshAura();
    this.towers[i] = t;
    this.tele.towers.push(t.log);
    this.slotGfx[i].setFillStyle(0x000000, 0.01);
    sfx(this, 'tower_build');
    return true;
  }

  upgrade(i: number): boolean {
    const t = this.towers[i];
    if (!t || !t.def.next) return false;
    const def = this.gd.towers[t.def.next];
    if (!def || def.tier > this.stage.towerTierCap || this.gold < def.cost) return false;
    this.gold -= def.cost;
    this.tele.goldSpent += def.cost;
    t.upgrade(t.def.next, def);
    this.towerFx.upgrade(t.def.family, t.base, t.muzzle, ['', '一', '二', '三'][def.tier] ?? '強', false);
    return true;
  }

  buyMastery(i: number): boolean {
    const t = this.towers[i];
    const cost = t?.masteryNextCost;
    if (!t || cost == null || this.gold < cost) return false;
    this.gold -= cost;
    this.tele.goldSpent += cost;
    t.buyMastery();
    this.towerFx.upgrade(t.def.family, t.base, t.muzzle, '練', true);
    this.floatText(t.pos, tl('숙련 Lv{0}', [t.masteryLevel]), '#f2d27a');
    return true;
  }

  sell(i: number) {
    const t = this.towers[i];
    if (!t) return;
    const refund = this.refundOf(t);
    this.gold += refund;
    this.tele.goldSpent -= refund;
    t.log.removedT = this.now;
    this.boss.dropTower(t);
    t.destroy();
    this.towers[i] = null;
    this.slotGfx[i].setFillStyle(0x000000, 0.18);
    sfx(this, 'tower_sell');
  }

  // ───────────────────────── 웨이브 ─────────────────────────
  private earlyBonus(): number {
    const next = this.stage.waves[this.waveIdx + 1];
    if (!next || this.phase !== 'waiting') return 0;
    return Math.min(next.earlyCallMax ?? 40, Math.floor(this.countdown) * this.gd.rules.earlyCallPerSec);
  }

  callWave() {
    if (this.phase === 'prep') this.startWave(0, 0);
    else if (this.phase === 'waiting') {
      const bonus = this.earlyBonus();
      this.gold += bonus;
      this.strat.reduceCooldowns(Math.floor(this.countdown));
      this.startWave(this.waveIdx + 1, bonus);
      if (bonus > 0) this.toast(tl('조기 출진 +{0}금', [bonus]), 2);
    }
  }

  private startWave(idx: number, bonus: number) {
    this.waveIdx = idx;
    this.morale.ensure(idx);
    this.heroSys.returnBenched();
    this.checkLateJoin(idx);
    this.phase = 'spawning';
    this.waveClock = 0;
    this.queue = [];
    for (const sp of this.stage.waves[idx].spawns) {
      for (let k = 0; k < sp.count; k++) this.queue.push({ t: sp.delay + k * sp.interval, enemy: sp.enemy, path: sp.path });
    }
    this.queue.sort((a, b) => a.t - b.t);
    this.reports.onWave(this.stage.waves[idx].spawns);
    this.waveBanner(idx);
    sfx(this, 'wave_start');
    this.tele.waves.push({
      wave: idx + 1,
      startT: this.now,
      endT: null,
      spawned: 0,
      killed: 0,
      leaked: 0,
      livesLost: 0,
      killGold: 0,
      earlyCallBonus: bonus,
      goldAtStart: this.gold,
      towerDamage: 0,
      heroDamage: 0,
    });
  }

  /** 웨이브 시작 띠: 화면 위쪽에 먹 띠 + 「第N波」 */
  private waveBanner(idx: number) {
    const total = this.stage.waves.length;
    const last = idx === total - 1;
    const y = HUD_H + 70;
    const band = this.add.rectangle(W / 2, y, 520, 54, 0x14110d, 0.82).setStrokeStyle(1, C.gold, 0.8).setDepth(97);
    const NUM = '一二三四五六七八九十';
    const han = idx < 10 ? NUM[idx] : String(idx + 1);
    const t1 = this.add.text(W / 2 - 110, y, `第${han}波`, { fontFamily: FONT_TITLE, fontSize: '28px', color: last ? CSS.verm : CSS.gold, fontStyle: 'bold' }).setOrigin(0.5).setDepth(98);
    const t2 = this.add.text(W / 2 + 60, y, last ? tl('마지막 웨이브 {0}/{1}', [idx + 1, total]) : tl('웨이브 {0}/{1} 진격', [idx + 1, total]), { fontFamily: FONT, fontSize: '18px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(98);
    const all = [band, t1, t2];
    for (const o of all) o.setAlpha(0);
    band.setScale(0.6, 1);
    this.tweens.add({ targets: all, alpha: 1, duration: 180 });
    this.tweens.add({ targets: band, scaleX: 1, duration: 220, ease: 'Quad.Out' });
    this.tweens.add({ targets: all, alpha: 0, delay: 1500, duration: 400, onComplete: () => all.forEach((o) => o.destroy()) });
  }

  private spawn(key: string, pathIdx: number) {
    const def = this.gd.enemies[key];
    if (!def) {
      console.warn(tl('알 수 없는 적'), key);
      return;
    }
    const path = this.paths[Math.min(pathIdx, this.paths.length - 1)];
    const hpMult = def.kind === '일반' ? (1 + this.gd.rules.hpGrowthPerWave * this.waveIdx) * (this.stage.enemyHpMult ?? 1) : 1;
    const e = new Enemy(this, key, def, path, this.waveIdx, hpMult * this.diff.enemyHp, this.now, def.sprite ? this.gd.unitSprites[def.sprite] : undefined);
    e.diffAtk = this.diff.enemyAtk;
    this.enemies.push(e);
    this.tele.type(key, def.name).spawned++;
    this.tele.waves[this.waveIdx].spawned++;
    const intro = this.reports.onSpawn(e);
    if (def.kind !== '일반') {
      e.log = { key, name: def.name, kind: def.kind, hp: e.maxHp, wave: this.waveIdx + 1, spawnT: this.now, firstHitT: null, endT: null, result: 'alive', dwell: 0 };
      this.tele.units.push(e.log);
      if (def.bossSkills) this.boss.add(e);
      if (def.kind === '보스') {
        this.slowDown();
        sfx(this, 'boss_appear');
        bgm(this, 'boss', 1200);
      }
      if (this.duel.canOffer(e)) {
        this.duel.offer(e);
        // 적장 첫 등장: 적 정보 카드. 일기토 신청 창은 영웅 공격 범위에 들어올 때 자동으로 뜸
        if (intro) this.reports.show(intro.key, intro.def, intro.extra, tl('일기토: 영웅 공격 범위에 들어오면 신청 창이 뜹니다 (남은 {0}회)', [this.duel.left]));
      } else {
        if (intro) this.reports.show(intro.key, intro.def, intro.extra, def.kind === '보스' ? tl('일기토 불가: 술사(장각)는 일기토를 받지 않습니다') : tl('이번 스테이지 일기토 횟수를 모두 썼습니다'));
        this.toast(tl('{0} 등장: {1} (HP {2})', [tl(def.kind), def.name, e.maxHp]), 3);
      }
    }
  }

  /** 장각 소환: 보스 위치에서 같은 경로를 따라 이동 */
  private summonAt(key: string, boss: Enemy): Enemy | null {
    const def = this.gd.enemies[key];
    if (!def) return null;
    const hpMult = def.kind === '일반' ? (1 + this.gd.rules.hpGrowthPerWave * boss.wave) * (this.stage.enemyHpMult ?? 1) : 1;
    const e = new Enemy(this, key, def, boss.path, boss.wave, hpMult * this.diff.enemyHp, this.now);
    e.diffAtk = this.diff.enemyAtk;
    e.d = boss.d;
    e.pos = boss.path.pointAt(e.d);
    e.sync();
    this.enemies.push(e);
    this.tele.type(key, def.name).spawned++;
    const w = this.tele.waves[boss.wave];
    if (w) w.spawned++;
    return e;
  }

  // ───────────────────────── 루프 ─────────────────────────
  update(_time: number, deltaMs: number) {
    if (this.speed > 1 && (this.duel.busy || this.reports.busy)) this.slowDown();
    if (this.duel.busy) this.duel.update(deltaMs); // 일기토 중: 본 전투 정지
    else if (this.phase !== 'over' && !this.paused && !this.modal && !this.tut?.holding) {
      let simDt = Math.min(deltaMs / 1000, 0.1) * this.speed;
      // 배속 사용 기록(게임 시간·실제 시간)
      this.speedLog.sim += simDt;
      this.speedLog.real += simDt / this.speed;
      if (this.speed > 1) {
        this.speedLog.fastSim += simDt;
        this.speedLog.fastReal += simDt / this.speed;
      }
      while (simDt > 1e-6) {
        const dt = Math.min(STEP, simDt);
        this.tick(dt);
        simDt -= dt;
        if ((this.phase as Phase) === 'over' || this.duel.busy || this.modal) break;
      }
    }
    for (const t of this.towers) t?.fxTick(deltaMs);
    this.tut?.update();
    this.updateHud();
    this.updateCards();
  }

  /** 고정 스텝 시뮬레이션 1회 */
  tick(dt: number) {
    this.now += dt;
    this.tele.totalTime += dt;

    // 스폰
    if (this.phase === 'spawning') {
      this.waveClock += dt;
      while (this.queue.length && this.queue[0].t <= this.waveClock) {
        const q = this.queue.shift()!;
        this.spawn(q.enemy, q.path);
      }
      if (!this.queue.length) {
        if (this.waveIdx < this.stage.waves.length - 1) {
          this.phase = 'waiting';
          this.countdown = this.gd.rules.waveWait;
        } else this.phase = 'clearing';
      }
    } else if (this.phase === 'waiting') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.startWave(this.waveIdx + 1, 0);
    }

    const combat = this.enemies.length > 0;
    if (combat) this.tele.combatTime += dt;

    this.tickAuras();
    this.tickEnemies(dt);
    this.tickTowers(dt, combat);
    this.heroSys.tick(dt, combat);
    if (this.heroSys.autoSkill) this.heroSys.autoReinforce();
    this.tickProjectiles(dt);
    this.tickShells(dt);
    this.morale.tick(dt);
    this.duel.tick(dt);
    this.strat.tick(dt);
    this.boss.tick(dt);
    for (const r of this.recruits) r.update(dt, this.gold);
    this.cleanup();

    if (this.lives <= 0) this.endGame('lose');
    else if (this.phase === 'clearing' && this.enemies.length === 0) this.endGame('win');
  }

  private tickEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive || e.done) continue;
      if (e.unblockableFor > 0) e.unblockableFor -= dt;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.atkBuffT > 0) e.atkBuffT -= dt;
      if (e.bleedT > 0) {
        e.bleedT -= dt;
        if (e.bleedSrc) this.dealDamage(e.bleedSrc, e, e.bleedDps * dt, true);
        if (!e.alive) continue;
      }
      // 사기 도주: 경로 역주행, 입구 밖으로 나가면 처치 판정(금 30%)
      if (e.fleeing) {
        e.d -= e.moveSpeed * dt;
        e.pos = e.path.pointAt(Math.max(0, e.d));
        e.sync();
        if (e.d <= 0) this.escape(e);
        continue;
      }
      // 장비 일갈: 공포 → 경로 역주행, 저지·공격 불가
      if (e.fearT > 0) {
        e.fearT -= dt;
        if (e.blockers.length) e.releaseBlockers();
        e.d = Math.max(0, e.d - e.moveSpeed * dt);
        e.pos = e.path.pointAt(e.d);
        e.sync();
        continue;
      }

      // 태평도 도사: 주변 아군 회복
      if (e.def.healAura) {
        for (const o of this.enemies) {
          if (o !== e && o.alive && dist(o.pos, e.pos) <= e.def.healAura.radius) o.heal(e.def.healAura.perSec * dt);
        }
      }

      const contact = e.blockers.filter((s) => s.alive && s.inContact);
      if (contact.length > 0) {
        // 저지당함: 정지 후 근접전
        e.blockedTime += dt;
        e.setMoving(false);
        e.meleeCd -= dt;
        if (e.meleeCd <= 0) {
          e.meleeCd = e.def.meleeInterval;
          const b = contact[0];
          e.playAttack(b.pos.x);
          b.takeDamage(rand(e.def.meleeMin, e.def.meleeMax) * e.atkMult * (b.isHero ? 1 : e.def.vsSoldierMult ?? 1));
        }
        if (e.def.breakBlockAfter && e.blockedTime >= e.def.breakBlockAfter) {
          e.unblockableFor = 4;
          e.blockedTime = 0;
          e.releaseBlockers();
        }
      } else {
        e.setMoving(true);
        e.d += e.moveSpeed * dt;
        e.pos = e.path.pointAt(e.d);
        // 투석병: 이동하며 사거리 내 병사 공격
        if (e.def.ranged) {
          e.rangedCd -= dt;
          if (e.rangedCd <= 0) {
            const s = this.nearestBlocker(e.pos, e.def.ranged.range);
            if (s) {
              e.rangedCd = e.def.meleeInterval;
              e.playAttack(s.pos.x);
              s.takeDamage(rand(e.def.meleeMin, e.def.meleeMax) * e.atkMult);
            }
          }
        }
        if (e.d >= e.path.length) this.leak(e);
      }
      e.sync();
    }
  }

  /** 투석병 원거리 대상: 병사·영웅·의용병 중 가장 가까운 대상 */
  private nearestBlocker(p: Pt, range: number): Blocker | null {
    let best: Blocker | null = null;
    let bd = range;
    const all: Blocker[] = [...this.heroSys.blockers()];
    for (const t of this.towers) if (t) all.push(...t.soldiers);
    for (const s of all) {
      if (!s.alive) continue;
      const d = dist(s.pos, p);
      if (d <= bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  private tickTowers(dt: number, combat: boolean) {
    const covered = new Set<Enemy>();
    for (const t of this.towers) {
      if (!t) continue;
      if (combat) t.log.activeTime += dt;
      if (t.hasteT > 0) t.hasteT -= dt;
      if (t.stunT > 0 && t.def.family !== 'barracks') {
        // 장각 낙뢰: 기능 정지(병영은 아래 병사 공격만 정지)
        t.target = null;
        continue;
      }
      if (t.def.family === 'siege') {
        this.tickSiege(t, dt, combat, covered);
      } else if (t.def.family !== 'barracks') {
        // 궁병·책사: 단일 대상 투사체, 가장 앞선 적 우선
        const range = t.def.range ?? 0;
        let target: Enemy | null = null;
        for (const e of this.enemies) {
          if (!e.alive || e.done) continue;
          if (dist(e.pos, t.pos) <= range) {
            covered.add(e);
            if (e.pending >= e.hp) continue; // 이미 치사량 투사체가 날아가는 적은 건너뜀
            if (!target || e.path.length - e.d < target.path.length - target.d) target = e; // 본진까지 남은 거리가 가장 짧은 적(경로 길이가 달라도 공정)
          }
        }
        t.target = target;
        t.cd -= dt;
        if (target) {
          if (combat) t.log.busyTime += dt;
          if (t.cd <= 0) {
            t.cd = t.interval;
            const speed = this.gd.rules.projectileSpeed * (t.def.family === 'mage' ? 0.75 : 1);
            t.shots++;
            const pierce = !!t.def.pierceEvery && t.shots % t.def.pierceEvery === 0;
            const pr = new Projectile(this, t, target, t.rollDamage() * this.dmgMult, speed, pierce);
            t.onFire(target.pos);
            target.pending += this.towerHitDamage(t, pr.damage, target);
            this.projectiles.push(pr);
          }
        }
      } else {
        let busy = false;
        for (const s of t.soldiers) {
          this.tickSoldier(t, s, dt);
          if (s.alive && s.inContact && s.target) {
            busy = true;
            covered.add(s.target);
          }
        }
        if (busy && combat) t.log.busyTime += dt;
      }
    }
    for (const e of covered) {
      e.dwell += dt;
    }
  }

  /** 공성: 사거리 내 적 밀집 지점을 예측 조준해 투석, 착탄 시 광역 피해 */
  private tickSiege(t: Tower, dt: number, combat: boolean, covered: Set<Enemy>) {
    const range = t.def.range ?? 0;
    const rad = t.splashRadius;
    const inRange = this.enemies.filter((e) => e.alive && !e.done && !e.flying && dist(e.pos, t.pos) <= range);
    for (const e of inRange) covered.add(e);
    t.cd -= dt;
    if (!inRange.length) {
      t.target = null;
      return;
    }
    if (combat) t.log.busyTime += dt;
    if (t.cd > 0) return;
    // 반경 안 적이 가장 많은 대상(동률이면 앞선 적)
    let best = inRange[0];
    let bestN = -1;
    for (const e of inRange) {
      let n = 0;
      for (const o of inRange) if (dist(o.pos, e.pos) <= rad) n++;
      if (n > bestN || (n === bestN && e.d > best.d)) {
        best = e;
        bestN = n;
      }
    }
    t.target = best;
    t.cd = t.interval;
    const flight = this.gd.rules.siegeFlightTime ?? 0.9;
    const moving = !best.blocked && best.fearT <= 0;
    const aim = moving ? best.path.pointAt(Math.min(best.path.length, best.d + best.moveSpeed * flight)) : { ...best.pos };
    this.shells.push(new Shell(this, t, aim, t.rollDamage() * this.dmgMult, flight));
    t.onFire(aim);
  }

  private tickShells(dt: number) {
    for (const sh of this.shells) {
      if (sh.done || !sh.step(dt)) continue;
      sh.done = true;
      const t = sh.tower;
      const rad = t.splashRadius;
      for (const e of this.enemies) {
        if (!e.alive || e.done || e.flying || dist(e.pos, sh.to) > rad) continue;
        if (t.def.slowPct && t.slowDur > 0) {
          e.slowPct = Math.max(e.slowT > 0 ? e.slowPct : 0, t.def.slowPct);
          e.slowT = Math.max(e.slowT, t.slowDur);
        }
        this.dealDamage(t, e, this.towerHitDamage(t, sh.damage, e));
      }
      // 착탄 연출(반경 원 = 실제 판정 범위, 단계별 먼지·파편·화염)
      this.towerFx.hitSiege(t.power, sh.to, rad);
    }
  }

  private tickSoldier(t: Tower, s: Soldier, dt: number) {
    const sp = this.gd.rules.soldierSpeed;
    if (!s.alive) {
      s.respawnT -= dt;
      if (s.respawnT <= 0) {
        s.alive = true;
        s.hp = s.maxHp;
        s.updateBar();
        s.pos = { ...t.pos };
        s.gfx.setVisible(true);
      }
      return;
    }
    const rally = t.rally!;
    const block = t.def.blockRange ?? 70;
    // 대상 유효성
    if (s.target && (!s.target.alive || s.target.done || !s.target.blockable || dist(s.target.pos, rally) > block * 1.6)) {
      s.target.blockers = s.target.blockers.filter((x) => x !== s);
      s.target = null;
    }
    // 대상 탐색: 아직 저지되지 않은 적 중 가장 앞선 적, 없으면 병사 적은 적
    if (!s.target) {
      let best: Enemy | null = null;
      for (const e of this.enemies) {
        if (!e.alive || e.done || !e.blockable) continue;
        if (dist(e.pos, rally) > block) continue;
        if (!best) best = e;
        else if (e.blockers.length < best.blockers.length) best = e;
        else if (e.blockers.length === best.blockers.length && e.d > best.d) best = e;
      }
      if (best && best.blockers.length < 3) {
        s.target = best;
        best.blockers.push(s);
      }
    }
    s.inContact = false;
    if (s.target) {
      const d = dist(s.pos, s.target.pos);
      if (d > 20) this.moveToward(s, s.target.pos, sp * dt, 18);
      else {
        s.inContact = true;
        s.atkCd -= dt;
        if (s.atkCd <= 0 && t.stunT <= 0) {
          s.atkCd = t.interval;
          s.playAttack(s.target.pos.x);
          this.towerFx.hitMelee(t.power, s.pos, s.target.pos);
          let dmg = t.rollDamage() * this.dmgMult * (1 - s.target.def.armor);
          if (s.target.def.cavalry && t.def.cavalryBonus) dmg *= 1 + t.def.cavalryBonus;
          this.dealDamage(t, s.target, dmg);
        }
      }
    } else {
      this.moveToward(s, s.post, sp * dt, 0);
    }
    s.sync();
  }

  private moveToward(s: Soldier, to: Pt, step: number, stopAt: number) {
    const d = dist(s.pos, to);
    if (d <= stopAt + 0.5) return;
    const k = Math.min(step, d - stopAt) / d;
    s.pos = { x: s.pos.x + (to.x - s.pos.x) * k, y: s.pos.y + (to.y - s.pos.y) * k };
  }

  private tickProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (p.done) continue;
      if (!p.target.alive || p.target.done) {
        p.done = true;
        continue;
      }
      if (p.step(dt)) {
        p.done = true;
        const e = p.target;
        const t = p.tower;
        const dmg = this.towerHitDamage(t, p.damage, e);
        e.pending = Math.max(0, e.pending - dmg);
        this.dealDamage(t, e, dmg);
        if (t.def.magicResistShred) e.mrShred = Math.max(e.mrShred, t.def.magicResistShred);
        if (t.def.family === 'mage') this.towerFx.hitMage(t.power, e.pos);
        else this.towerFx.hitArrow(t.power, e.pos, p.pierce);
        if (p.pierce) {
          // 관통: 맞은 적 뒤쪽(경로상 더 뒤) 60px 이내 가장 가까운 적 1명
          let next: Enemy | null = null;
          let nd = 60;
          for (const o of this.enemies) {
            if (o === e || !o.alive || o.done) continue;
            const d = dist(o.pos, e.pos);
            if (d <= nd) {
              nd = d;
              next = o;
            }
          }
          if (next) this.dealDamage(t, next, this.towerHitDamage(t, p.damage, next));
        }
      }
    }
  }

  /** 타워 피해 계산: 술법은 술법저항, 물리는 방어(+궁병은 목패병 화살 감소) */
  private towerHitDamage(t: Tower, raw: number, e: Enemy): number {
    if (t.def.damageType === 'magic') return raw * (1 - e.magicResist);
    const shield = t.def.family === 'archer' ? 1 - (e.def.archerReduction ?? 0) : 1;
    return raw * (1 - e.def.armor) * shield;
  }

  private burst(p: Pt, color: number, r: number) {
    const c = this.add.circle(p.x, p.y, r, color, 0.35).setStrokeStyle(2, color, 0.9).setDepth(29);
    c.setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, alpha: 0, duration: 260, onComplete: () => c.destroy() });
  }

  /** 피해 적용(방어 반영 후 값) + 출처별 기록 */
  private dealDamage(src: DamageSource, e: Enemy, amount: number, skill = false): number {
    // 관우 주전기: 영웅의 적장·보스 피해 +10%
    if (this.banner?.leaderDmg && src instanceof Hero && (e.def.kind === '적장' || e.def.kind === '보스')) amount *= 1 + this.banner.leaderDmg;
    const dealt = e.takeDamage(amount, this.now);
    src.log.damage += dealt;
    const w = this.tele.waves[e.wave];
    if (w) {
      if (src.sourceKind === 'hero') w.heroDamage += dealt;
      else w.towerDamage += dealt;
    }
    if (src instanceof Hero && skill) src.log.skillDamage += dealt;
    if (!e.alive && !e.done) {
      if (src instanceof Hero) this.heroSys.onKill(src);
      else src.log.kills++;
      this.kill(e);
    }
    return dealt;
  }

  private kill(e: Enemy, escaped = false) {
    e.done = true;
    if (!escaped) sfx(this, 'enemy_die');
    const wasFleeing = e.fleeing;
    const gold = Math.round(this.morale.goldFor(e, escaped) * (this.banner?.goldMult ?? 1));
    this.gold += gold;
    if (!escaped) this.morale.onKill(e);
    const wl = this.tele.waves[e.wave];
    if (wasFleeing) wl.routKilled = (wl.routKilled ?? 0) + (escaped ? 0 : 1);
    const w = this.tele.waves[e.wave];
    w.killed++;
    w.killGold += gold;
    const ta = this.tele.type(e.key, e.def.name);
    ta.killed++;
    ta.dwellSum += e.dwell;
    ta.lifeSum += this.now - e.spawnT;
    if (e.log) {
      e.log.result = 'killed';
      e.log.endT = this.now;
      e.log.firstHitT = e.firstHitT;
      e.log.dwell = e.dwell;
      if (!e.duelKilled) this.toast(tl('{0} 처치 (+{1}금, 첫 피격부터 {2}초)', [e.def.name, e.def.gold, (this.now - (e.firstHitT ?? this.now)).toFixed(1)]), 3);
      if (e.def.kind === '적장' && !escaped) this.reward(`leaderKill:${e.key}`, this.gd.gear.rewards.leaderKill, tl('적장 {0} 첫 격파', [e.def.name]));
    }
    this.floatText(e.pos, `+${gold}`, wasFleeing ? '#cfc9b8' : '#f2d27a');
  }

  /** 도주 적이 입구 밖으로 이탈: 처치 판정 + 금 30% */
  private escape(e: Enemy) {
    this.kill(e, true);
  }

  // ───────────────────────── 사기·일기토 ─────────────────────────
  private setupMoraleDuel() {
    this.morale = new MoraleSystem({
      scene: this,
      rules: this.gd.rules.morale,
      enemies: () => this.enemies,
      now: () => this.now,
      gold: (n) => (this.gold += n),
      float: (x, y, t, c) => this.floatText({ x, y }, t, c),
    });
    this.duel = new DuelSystem(
      {
        scene: this,
        rules: this.gd.rules.duel,
        heroes: () => this.heroSys.heroes,
        onResult: (r) => this.onDuelResult(r),
        toast: (m, secs) => this.toast(m, secs),
        heroRange: () => this.gd.heroRules.engageRange,
        canOpen: () => !this.modal && !this.reports.busy && this.phase !== 'over',
        perfectBonus: (h) => (this.banner?.perfectMs && h.isLead ? this.banner.perfectMs : 0),
      },
      this.stage.duels ?? 0,
    );
    if (this.banner?.moraleMult) this.morale.lossMult = this.banner.moraleMult;
  }

  /** 북잡이 이속 오라·장보 피해 감소 오라(중첩 없음, 가장 큰 값) */
  private tickAuras() {
    const sources = this.enemies.filter((e) => e.alive && !e.done && !e.fleeing && (e.def.speedAura || e.def.guardAura));
    for (const e of this.enemies) {
      e.auraSpeed = 1;
      e.dmgReduce = 0;
      for (const src of sources) {
        if (src === e) continue;
        const d = dist(src.pos, e.pos);
        if (src.def.speedAura && d <= src.def.speedAura.radius) e.auraSpeed = Math.max(e.auraSpeed, 1 + src.def.speedAura.pct);
        if (src.def.guardAura && d <= src.def.guardAura.radius) e.dmgReduce = Math.max(e.dmgReduce, src.def.guardAura.pct);
      }
    }
  }

  private onDuelResult(r: DuelResult) {
    const mr = this.gd.rules.morale;
    const e = r.enemy;
    this.tele.duels.push({
      wave: e.wave + 1,
      leader: e.def.name,
      hero: r.hero.name,
      auto: r.auto,
      outcome: r.outcome,
      score: r.score,
      diff: r.params.diff,
      perfectMs: Math.round(r.params.perfectMs),
    });
    if (!e.alive || e.done) return; // 결투 중 사망(일시정지라 정상적으로는 없음)
    if (r.outcome === 'lose') {
      e.atkBuffT = this.gd.rules.duel.loseAtkSecs;
      e.atkBuffPct = this.gd.rules.duel.loseAtkBuff;
      this.morale.change(e.wave, mr.duelLose, tl('일기토 패배'));
      this.heroSys.bench(r.hero);
      if (this.selHero === r.hero) this.selectHero(null);
      this.toast(tl('일기토 패배: {0} 이탈(다음 웨이브 복귀), {1} 공격 +{2}% · 적 사기 +{3}', [r.hero.name, e.def.name, Math.round(this.gd.rules.duel.loseAtkBuff * 100), mr.duelLose]), 4);
      return;
    }
    e.duelKilled = true;
    this.duelWins.add(e.key);
    e.alive = false;
    if (e.log) e.log.result = 'killed';
    r.hero.log.kills++;
    this.kill(e);
    if (r.outcome === 'perfect') this.reward(`duelPerfect:${e.key}`, this.gd.gear.rewards.duelPerfect, tl('{0} 일기토 첫 대승', [e.def.name]));
    const gr = this.gd.heroRules.growth;
    if (gr) this.duelXp[r.hero.id] = (this.duelXp[r.hero.id] ?? 0) + (r.outcome === 'perfect' ? gr.duelPerfect : gr.duelWin);
    // 일기토 전리품: 적장 고유 장비 1회 획득 → 출진 준비에서 장착
    const loot = this.stage.test || this.botMode ? null : grantLoot(this.gd, e.key);
    if (loot) {
      this.rewardLines.push(tl('전리품 「{0}」({1} · {2}) 획득 → 출진 준비에서 장착', [loot.item.name, this.gd.loot.slots[loot.item.slot], loot.item.desc]));
      this.lootBanner(loot.id, loot.item.name, loot.item.hanja, this.gd.loot.slots[loot.item.slot], loot.item.desc);
    }
    const loss = r.auto ? mr.duelAutoWin : r.outcome === 'perfect' ? mr.duelPerfect : mr.duelWin;
    this.morale.change(e.wave, -loss, r.outcome === 'perfect' ? tl('일기토 대승') : tl('일기토 승리'));
    this.burst(e.pos, 0xffe066, 60);
    this.toast(tl('일기토 {0}: {1}, {2} 처치 · 적 사기 -{3}', [r.outcome === 'perfect' ? tl('대승') : tl('승리'), r.hero.name, e.def.name, loss]), 4);
  }

  // ───────────────────────── 맵 오브젝트(기획안 3-10) ─────────────────────────
  private setupObjects() {
    for (const o of this.stage.objects ?? []) {
      if (o.type !== 'recruit') continue;
      const idx = this.recruits.length;
      this.recruits.push(new RecruitPost(this, o, () => this.useRecruit(idx)));
    }
  }

  /** 모병소 사용: 금 지불 → 의용병이 집결지로 합류(유비 출전 시 증원) */
  useRecruit(i = 0): boolean {
    const r = this.recruits[i];
    if (!r || this.phase === 'over') return false;
    if (r.cd > 0) {
      this.toast(tl('{0}: 재사용까지 {1}초', [r.def.name, Math.ceil(r.cd)]), 1.5);
      return false;
    }
    if (this.gold < r.def.cost) {
      this.toast(tl('{0}: 금 {1} 필요', [r.def.name, r.def.cost]), 1.5);
      return false;
    }
    this.gold -= r.def.cost;
    this.tele.goldSpent += r.def.cost;
    r.cd = r.def.cooldown;
    r.uses++;
    const bonus = r.def.bonusHero && this.heroSys.heroes.some((h) => h.id === r.def.bonusHero && h.present && h.alive);
    const n = (bonus ? r.def.militiaBonus ?? r.def.militia : r.def.militia) + (this.banner?.militiaAdd ?? 0);
    this.heroSys.spawnMilitia(r.pos, r.def.rally, n, r.def.duration, r);
    this.floatText(r.def.rally, tl('의용병 {0}명 합류', [n]), '#bfe8a0');
    this.toast(tl('{0}: 의용병 {1}명 {2}초 합류{3} · -{4}금', [r.def.name, n, r.def.duration, bonus ? tl(' (유비 출전 +2)') : '', r.def.cost]), 2);
    return true;
  }

  /** 자동 실측용 */
  recruitReady(i = 0): boolean {
    const r = this.recruits[i];
    return !!r && r.cd <= 0 && this.gold >= r.def.cost && this.phase !== 'prep' && this.phase !== 'over';
  }

  recruitPos(i = 0): Pt | null {
    return this.recruits[i]?.def.rally ?? null;
  }

  get recruitUses(): number {
    return this.recruits.reduce((s, r) => s + r.uses, 0);
  }

  /** 자동 실측용: 화면 없이 즉시 일기토. mode = auto | manual:시그마:편향 */
  botDuel(o: DuelOffer, mode: string) {
    const heroes = this.duel.candidates().sort((a, b) => b.def.might - a.def.might);
    if (!heroes.length) return null;
    const r = this.duel.resolveInstant(o, heroes[0], mode, (p, sg, bs) => simulateManual(p, sg, bs));
    return { leader: r.enemy.def.name, hero: r.hero.name, outcome: r.outcome, score: r.score };
  }

  /** 병장기 첫 회 보상(기획안 8-5). 실측 스테이지는 없음 */
  private reward(key: string, amount: number, why: string) {
    if (this.stage.test || this.botMode) return;
    const got = grantFirst(key, amount);
    if (!got) return;
    this.rewardLines.push(tl('{0} 병장기 +{1}', [why, got]));
    this.floatText({ x: W / 2, y: HUD_H + 60 }, tl('병장기 +{0} ({1})', [got, why]), '#ffe066');
    // 병장기 아이콘이 튀어 올랐다 사라짐
    const ic = itemIcon(this, W / 2, HUD_H + 34, 'armament', 44, { frame: false, depth: 158 });
    if (ic) {
      const im = ic[0] as Phaser.GameObjects.Image;
      const s0 = im.scale;
      im.setScale(0);
      this.tweens.add({ targets: im, scale: s0, duration: 220, ease: 'Back.Out' });
      this.tweens.add({ targets: im, y: '-=26', alpha: 0, delay: 1100, duration: 600, onComplete: () => im.destroy() });
    }
  }

  /** 전리품 획득 알림: 화면 위쪽 인장 + 이름 */
  private lootBanner(id: string, name: string, hanja: string, slot: string, desc: string) {
    const y = H - 130; // 사기 단계 문구(화면 위쪽)와 겹치지 않게 아래쪽
    const band = this.add.rectangle(W / 2 + 60, y, 640, 78, C.ink, 0.88).setStrokeStyle(1.5, C.gold, 0.9).setDepth(159);
    // 장비 그림(없으면 한자 인장)
    const pic = itemIcon(this, 0, 0, id, 64, { active: true });
    const seal = pic ? this.add.container(W / 2 - 190, y, pic).setDepth(160) : this.add.rectangle(W / 2 - 190, y, 54, 54, C.verm).setStrokeStyle(2, C.goldHi).setAngle(-6).setDepth(160);
    const sh = pic ? this.add.zone(0, 0, 1, 1) : this.add.text(W / 2 - 190, y, hanja, { fontFamily: FONT_TITLE, fontSize: '34px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(161).setAngle(-6);
    const t1 = this.add.text(W / 2 - 150, y - 14, tl('전리품 획득 · {0}', [slot]), { fontFamily: FONT, fontSize: '14px', color: CSS.gold, fontStyle: 'bold', stroke: '#000', strokeThickness: 4 }).setOrigin(0, 0.5).setDepth(161);
    const t2 = this.add.text(W / 2 - 150, y + 12, `「${name}」  ${desc}`, { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.paper, fontStyle: 'bold', stroke: '#000', strokeThickness: 5 }).setOrigin(0, 0.5).setDepth(161);
    const all = [band, seal, sh, t1, t2];
    this.tweens.add({ targets: [seal, sh], scale: { from: 2.4, to: 1 }, duration: 260, ease: 'Back.Out' });
    this.tweens.add({ targets: [t1, t2], alpha: { from: 0, to: 1 }, x: '+=20', duration: 300, delay: 120 });
    this.tweens.add({ targets: all, alpha: 0, delay: 3600, duration: 500, onComplete: () => all.forEach((o) => o.destroy()) });
  }

  /** 자동 실측 봇: 저장 진행(병장기·도감)을 건드리지 않음 */
  botMode = false;

  /** 난이도 배율(봇은 항상 보통 = 기존 밸런스) */
  private get diff() {
    return diffDef(this.gd, this.botMode ? 'normal' : currentDiff());
  }

  // ───────────────────────── 보조 시스템(MVP 5번) ─────────────────────────
  private setupSupport() {
    this.strat = new StratagemSystem(
      {
        scene: this,
        gd: this.gd,
        militiaAdd: this.banner?.militiaAdd ?? 0,
        groundPaths: this.paths.filter((_, k) => !this.airPaths.has(k)),
        enemies: () => this.enemies,
        heroSys: this.heroSys,
        deal: (src, e, amount) => {
          this.dealDamage(src, e, amount);
        },
        moraleChange: (w, d, why) => this.morale.change(w, d, why),
        toast: (m, secs) => this.toast(m, secs),
        float: (p, t, c) => this.floatText(p, t, c),
        canAct: () => this.phase !== 'over' && !this.duel.busy && !this.modal && !this.tut?.holding,
      },
      this.loadout.stratagems.filter((id) => (this.stage.stratagems ?? []).includes(id)),
    );
    this.boss = new BossSystem({
      scene: this,
      enemies: () => this.enemies,
      towers: () => this.towers,
      summonAt: (k, b) => this.summonAt(k, b),
      float: (p, t, c) => this.floatText(p, t, c),
      toast: (m, secs) => this.toast(m, secs),
    });
    this.reports = new ReportSystem({
      scene: this,
      gd: this.gd,
      stage: this.stage,
      setModal: (on) => (this.modal = on),
      toast: (m, secs) => this.toast(m, secs),
    });
    this.scout = new ScoutSystem({
      scene: this,
      paths: this.paths,
      airPaths: this.airPaths,
      active: () => this.phase === 'prep' || this.phase === 'waiting',
      label: () => this.scoutLabel(),
      intel: (ps) => this.intelReport(ps).split('\n'),
      nextPaths: () => this.nextPaths(),
      icons: (ps) => this.scoutIcons(ps),
      callWave: () => this.callWave(),
      blocked: () => this.duel.busy || this.modal || this.paused || !!this.tut?.holding,
      avoid: [...this.stage.slots.map((q) => ({ x: q.x, y: q.y })), ...(this.stage.objects ?? []).map((o) => ({ x: o.x, y: o.y })), ...(this.stage.villagers ?? []).map((v) => ({ x: v.x, y: v.y - 20 }))],
    });
  }

  // ───────────────────────── 튜토리얼(1-1 처음 1회) ─────────────────────────
  private setupTutorial() {
    const q = new URLSearchParams(location.search);
    const force = q.get('tutorial') === '1'; // 확인용: 본 적 있어도 표시
    if (this.stage.id !== '1-1' || this.stage.test || this.botMode || (tutorialDone() && !force)) return;
    const lead = () => this.heroSys.heroes.find((h) => h.isLead) ?? this.heroSys.heroes[0] ?? null;
    const lead0 = lead();
    const post0 = lead0 ? { ...lead0.post } : null;
    const slotRect = (i: number): Rect => ({ x: this.stage.slots[i].x - 36, y: this.stage.slots[i].y - 26, w: 72, h: 52 });
    // 추천 부지: 첫 굽이 안쪽(길 2구간을 덮음). 없으면 0번
    const rec = this.stage.slots.length > 1 ? 1 : 0;
    const flag = (): Rect | null => {
      const e = this.scout.entries[0];
      return e ? { x: e.flag.x - 56, y: e.flag.y - 54, w: 112, h: 96 } : null;
    };
    const bounds = (o: { getBounds(): Phaser.Geom.Rectangle } | undefined): Rect | null => {
      if (!o) return null;
      const b = o.getBounds();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    };
    const built = () => this.towers.findIndex((t) => t != null);
    const strat0 = this.strat.slots[0];
    const r = this.gd.rules;
    const wave0 = this.stage.waves[1] ?? this.stage.waves[0];
    const earlyMax = wave0?.earlyCallMax ?? 40;
    const mr = r.morale;
    const name = lead0?.name ?? tl('장수');
    const steps: TutStep[] = [
      {
        id: 'intro',
        kind: 'info',
        title: tl('탁현을 지켜라'),
        target: () => {
          const b = this.stage.baseLabel ?? { x: W - 60, y: H / 2 };
          return { x: b.x - 70, y: b.y - 24, w: 140, h: 120 };
        },
        text: () =>
          tl('황건적이 길을 따라 이 본진(탁현 마을 문)으로 몰려옵니다.\n적이 본진에 닿을 때마다 생명이 줄고, 0이 되면 패배입니다. {0}개 웨이브를 모두 막아 내면 승리입니다.', [this.stage.waves.length]),
      },
      {
        id: 'hud',
        kind: 'info',
        title: tl('생명 · 군자금 · 웨이브'),
        target: () => ({ x: 6, y: 4, w: 324, h: 40 }),
        text: () => tl('命 = 남은 생명, 金 = 군자금, 波 = 웨이브 진행입니다.\n금으로 망루를 짓고 강화합니다. 적을 쓰러뜨리면 금이 들어옵니다.'),
      },
      {
        id: 'build',
        kind: 'act',
        title: tl('망루 짓기'),
        target: () => (built() >= 0 ? slotRect(built()) : slotRect(rec)),
        text: () => tl('빛나는 부지를 눌러 망루를 지으십시오. (다른 빈 부지도 됩니다)\n궁수 망루는 멀리서 활을 쏘고, 의용병 막사는 병사가 길을 막아 섭니다.'),
        done: () => built() >= 0,
      },
      {
        id: 'upgrade',
        kind: 'act',
        optional: true,
        title: tl('망루 강화'),
        target: () => slotRect(Math.max(0, built())),
        text: () => tl('지은 망루를 다시 누르면 강화·판매 메뉴가 열립니다.\n「강화」로 한 단계 올려 보십시오. 이 스테이지는 {0}단계까지 올릴 수 있습니다.', [this.stage.towerTierCap]),
        done: () => this.towers.some((t) => t != null && t.def.tier >= 2),
      },
      {
        id: 'hero',
        kind: 'act',
        optional: true,
        title: tl('장수 이동 · 주둔'),
        skipIf: () => !lead0,
        target: () => {
          const h = lead();
          return h ? { x: h.pos.x - 30, y: h.pos.y - 62, w: 60, h: 76 } : null;
        },
        text: () => tl('주전 {0}입니다. 장수를 누르면 선택되고 둘레에 교전 범위(원)가 보입니다.\n그다음 맵을 누르면 그 자리로 가서 주둔합니다. 길목으로 옮겨 보십시오.', [name]),
        done: () => {
          const h = lead();
          return !!h && !!post0 && Math.hypot(h.post.x - post0.x, h.post.y - post0.y) > 12;
        },
      },
      {
        id: 'card',
        kind: 'info',
        title: tl('장수 카드 · 스킬'),
        skipIf: () => !this.cards.length,
        target: () => bounds(this.cards[0]?.bg),
        text: () => tl('장수의 체력과 스킬 상태입니다.\n스킬 단추를 누르거나, 장수를 선택한 뒤 Q·W 키로 씁니다. 위쪽 「스킬 수동」을 누르면 자동 사용으로 바뀝니다.'),
      },
      {
        id: 'strat',
        kind: 'info',
        title: tl('계책 「{0}」', [strat0?.def.name ?? '']),
        skipIf: () => !strat0,
        target: () => bounds(strat0?.bg),
        text: () => tl('카드를 누른 뒤 맵을 누르면 그 자리에 계책이 발동합니다(단축키 Z).\n쓰고 나면 재사용 대기 시간이 돌고, 조기 출진하면 대기 시간이 줄어듭니다.'),
      },
      {
        id: 'scout',
        kind: 'act',
        title: tl('척후 패 · 출진'),
        target: flag,
        text: () => tl('윗부분(斥)을 누르면 다음 웨이브의 적과 진격로를 미리 봅니다.\n준비가 끝나면 아래 「출진」 단추를 눌러 첫 웨이브를 시작하십시오.'),
        done: () => this.phase !== 'prep',
      },
      {
        id: 'morale',
        kind: 'info',
        title: tl('황건 사기'),
        after: ['scout'],
        trigger: () => this.morale.waves.length > 0 && this.now - (this.tele.waves[0]?.startT ?? this.now) >= 4,
        target: () => ({ x: 488, y: 2, w: 404, h: 44 }),
        text: () =>
          tl('적을 빨리 쓰러뜨릴수록 웨이브의 사기가 꺾입니다. {0} 이하 동요, {1} 이하 혼란, {2} 이하 붕괴 — 붕괴하면 적이 달아납니다.\n적이 본진에 닿으면 사기가 오릅니다.', [mr.shaken, mr.confused, mr.collapse]),
      },
      {
        id: 'speed',
        kind: 'info',
        title: tl('일시정지 · 배속'),
        after: ['morale'],
        target: () => ({ x: W - 384, y: 6, w: 254, h: 36 }),
        text: () => tl('「Ⅱ 일시정지」(스페이스)로 멈춘 채 생각하고, 「▶ 1배속」을 누르면 2배속으로 빨라집니다. 일기토·적 정보 카드·보스 등장 때는 1배속으로 돌아옵니다.\n「스킬 수동/자동」은 장수 스킬 자동 사용 전환입니다. 자동은 적이 몰렸을 때만 쓰니 직접 쓰는 편이 더 효율적입니다. 계책은 언제나 직접 씁니다.'),
      },
      {
        id: 'early',
        kind: 'info',
        title: tl('조기 출진'),
        after: ['speed'],
        trigger: () => this.phase === 'waiting',
        target: flag,
        text: () => tl('다음 웨이브까지 {0}초를 기다립니다.\n그 전에 「출진」을 누르면 남은 1초당 {1}금(최대 {2}금)을 더 받습니다. 방어가 단단하면 앞당기십시오.', [r.waveWait, r.earlyCallPerSec, earlyMax]),
      },
      {
        id: 'keys',
        kind: 'info',
        title: tl('조작 요약'),
        after: ['early', 'speed'],
        text: () =>
          tl('부지 클릭: 건설·강화·판매\n1: 주전 선택 → 맵 클릭: 이동\nQ·W: 장수 스킬   Z: 계책   D: 일기토 신청 창\n스페이스: 일시정지   ESC: 선택 취소\n새 적과 적장이 나타나면 그때 다시 알려 드리겠습니다.'),
      },
      {
        id: 'report',
        kind: 'note',
        title: tl('적 정보 카드'),
        after: ['scout'],
        skipIf: () => !this.reports.enabled,
        trigger: () => this.reports.busy,
        at: () => ({ x: W - BUBBLE_W - 10, y: HUD_H + 10 }),
        text: () => tl('처음 만난 적의 특징·약점입니다. 확인하면 도감에 등록됩니다.\n카드 왼쪽 아래 「다시 보지 않기」에 체크하면 앞으로 카드를 띄우지 않습니다(설정에서 다시 켬).'),
        done: () => !this.reports.busy,
      },
      {
        id: 'duel',
        kind: 'info',
        title: tl('적장 출현 · 일기토'),
        after: ['scout'],
        skipIf: () => !(this.stage.duels ?? 0),
        trigger: () => this.duel.offers.length > 0,
        target: () => {
          const o = this.duel.offers[0];
          return o ? { x: o.flag.x - 62, y: o.flag.y - 22, w: 124, h: 104 } : null;
        },
        text: () => {
          const e = this.duel.offers[0]?.enemy;
          return tl('적장 {0}{1}이 나타났습니다. 머리 위 「⚔ 일기토 대기」 깃발이 표시입니다.\n적장이 장수의 교전 범위(원)에 들어오면 전투가 멈추고 일기토 신청 창이 뜹니다. 주전을 적장의 진로 앞에 세우십시오.', [e?.def.name ?? '', e?.def.power != null ? tl('(무력 {0})', [e.def.power]) : '']);
        },
      },
      {
        id: 'duelPick',
        kind: 'note',
        title: tl('일기토 신청'),
        after: ['duel'],
        trigger: () => this.duel.picking,
        at: () => ({ x: W / 2 - BUBBLE_W / 2, y: 6 }), // 신청 창(화면 가운데) 위쪽
        text: () =>
          tl('「결투(타이밍)」: 좁아지는 고리가 표식에 겹칠 때 스페이스·클릭. 「자동 결투」: 표시된 승률로 판정.\n{0}초 안에 고르지 않으면 자동 결투. 이기면 적장을 즉시 베고 적 사기가 크게 꺾입니다.', [r.duel.pickSecs]),
        done: () => !this.duel.picking,
      },
    ];
    this.tut = new Tutorial(
      {
        scene: this,
        canBlock: () => !this.modal && !this.reports.busy && !this.duel.busy && this.phase !== 'over',
        toast: (m, secs) => this.toast(m, secs),
        bot: () => this.botMode,
        avoid: () => {
          if (!this.panel) return [];
          const b = this.panel.getBounds();
          return [{ x: b.x, y: b.y, w: b.width, h: b.height }];
        },
      },
      steps,
    );
    this.closePanel();
  }

  private leak(e: Enemy) {
    e.done = true;
    this.morale.onLeak(e);
    this.lives = Math.max(0, this.lives - e.def.livesCost);
    const w = this.tele.waves[e.wave];
    w.leaked++;
    w.livesLost += e.def.livesCost;
    const ta = this.tele.type(e.key, e.def.name);
    ta.leaked++;
    ta.dwellSum += e.dwell;
    ta.lifeSum += this.now - e.spawnT;
    if (e.log) {
      e.log.result = 'leaked';
      e.log.endT = this.now;
      e.log.firstHitT = e.firstHitT;
      e.log.dwell = e.dwell;
    }
    this.cameras.main.flash(120, 120, 0, 0);
    sfx(this, 'life_lost');
  }

  private floatText(p: Pt, s: string, color: string) {
    const t = this.add.text(p.x, p.y - 14, s, { fontFamily: FONT, fontSize: '14px', color, fontStyle: 'bold', stroke: '#14110d', strokeThickness: 4 }).setOrigin(0.5).setDepth(60).setScale(0.6);
    this.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Back.Out' });
    this.tweens.add({ targets: t, y: p.y - 44, alpha: 0, delay: 250, duration: 750, ease: 'Quad.In', onComplete: () => t.destroy() });
  }

  private cleanup() {
    if (this.enemies.some((e) => e.done)) {
      for (const e of this.enemies) {
        if (e.done) {
          e.destroy();
          // 웨이브 종료 시각 기록
          const w = this.tele.waves[e.wave];
          const stillAlive = this.enemies.some((o) => !o.done && o.wave === e.wave);
          const allSpawned = e.wave < this.waveIdx || this.phase !== 'spawning';
          if (!stillAlive && allSpawned && w.endT == null) w.endT = this.now;
        }
      }
      this.enemies = this.enemies.filter((e) => !e.done);
    }
    if (this.shells.some((p) => p.done)) {
      for (const p of this.shells) if (p.done) p.destroy();
      this.shells = this.shells.filter((p) => !p.done);
    }
    if (this.projectiles.some((p) => p.done)) {
      for (const p of this.projectiles) if (p.done) p.gfx.destroy();
      this.projectiles = this.projectiles.filter((p) => !p.done);
    }
  }

  // ───────────────────────── 종료·기록 ─────────────────────────
  /** 배속 사용 비율: fastPct = 게임 시간 중 2배속 비율, realSeconds = 전투 진행 중 실제 경과(일시정지·카드·일기토 제외) */
  private speedSummary() {
    const L = this.speedLog;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      fastPct: L.sim > 0 ? Math.round((L.fastSim / L.sim) * 100) : 0,
      fastRealPct: L.real > 0 ? Math.round((L.fastReal / L.real) * 100) : 0,
      gameSeconds: r1(L.sim),
      realSeconds: r1(L.real),
      fastGameSeconds: r1(L.fastSim),
      fastRealSeconds: r1(L.fastReal),
    };
  }

  private finalizeTelemetry() {
    this.tele.morale = this.morale.waves.map((m) => ({
      wave: m.wave + 1,
      min: Math.round(m.min),
      end: Math.round(m.value),
      collapsed: m.collapsed,
      routed: m.routed,
      escaped: m.escaped,
      routGold: m.routGold,
    }));
    this.tele.objects = this.recruits.map((r) => ({ name: r.def.name, uses: r.uses, damage: Math.round(r.log.damage), kills: r.log.kills }));
    this.tele.killZonePass = this.killZonePass();
    this.tele.extra = {
      ...this.tele.extra,
      difficulty: this.botMode ? 'normal' : currentDiff(),
      loadout: { heroes: this.loadout.heroes, stratagems: this.strat.slots.map((x) => x.id), armor: this.loadout.armor, gear: this.heroSys.heroes.map((h) => ({ id: h.id, gear: h.gearNames })) },
      stratagems: this.strat.logs.map((l) => ({ ...l, damage: Math.round(l.damage) })),
      boss: this.boss.logs,
      reports: { cards: this.reports.shown, registered: this.reports.registered },
      scout: { peeks: this.scout.peeks, flagCalls: this.scout.flagCalls },
      speed: this.speedSummary(),
      rewards: this.rewardLines,
    };
    this.tele.livesLeft = this.lives;
    this.tele.goldLeft = this.gold;
    for (const e of this.enemies) {
      if (e.log) {
        e.log.firstHitT = e.firstHitT;
        e.log.dwell = e.dwell;
      }
    }
  }

  /** 킬존 체류(설계 기준): 현재 타워 배치에서 잡병(70px/s)이 죽지 않고 지나갈 때 사거리(병영은 집결지 60px) 안에 머무는 시간, 경로별(초) */
  killZonePass(speed = 70): number[] {
    return this.paths.map((L, k) => {
      const air = this.airPaths.has(k);
      let inside = 0;
      for (let d = 0; d < L.length; d += 7) {
        const q = L.pointAt(d);
        if (q.x < 0 || q.x > W) continue;
        const hit = this.towers.some((t) => {
          if (!t) return false;
          if (t.def.family === 'barracks') return !air && dist(q, t.rally ?? t.pos) <= 60;
          if (air && t.def.family === 'siege') return false;
          return dist(q, t.pos) <= (t.def.range ?? 0);
        });
        if (hit) inside += 7 / speed;
      }
      return Math.round(inside * 10) / 10;
    });
  }

  getSummary() {
    this.finalizeTelemetry();
    return this.tele.summary();
  }

  downloadLog() {
    const s = this.getSummary();
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `samguk_td_log_${this.stage.id}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.saveLocal(s);
  }

  private saveLocal(s: ReturnType<Telemetry['summary']>) {
    try {
      const k = 'samguk_td_logs';
      const arr = JSON.parse(localStorage.getItem(k) || '[]') as unknown[];
      arr.push(s);
      localStorage.setItem(k, JSON.stringify(arr.slice(-30)));
    } catch {
      /* 저장소 없음: 무시 */
    }
  }

  endGame(result: 'win' | 'lose' | 'quit') {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.tele.result = result;
    this.closePanel();
    this.strat.cancel();
    this.scout.closeTip();
    if (result !== 'quit') this.tut?.end();
    this.tut = null;
    if (result === 'win' && !this.botMode) {
      // 경험치는 별 기록 전에 정산(첫 클리어 판정)
      this.xpLines = settleXp(this.gd, this.stage, this.loadout, starsFor(this.gd, this.lives), this.duelXp);
      const st = settleWin(this.gd, this.stage, this.lives);
      this.rewardLines.push(...st.lines);
      this.tele.extra.stars = st.stars;
    }
    if (!this.botMode && !this.stage.test) {
      loadSave().loadouts[this.stage.id] = this.loadout;
      writeSave();
    }
    const s = this.getSummary();
    this.saveLocal(s);
    if (result === 'quit') {
      this.scene.start('menu');
      return;
    }
    this.scene.launch('result', { summary: s, stageId: this.stage.id, loadout: this.loadout, rewards: this.rewardLines, xp: this.xpLines });
  }
}

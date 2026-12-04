import Phaser from 'phaser';
import type { EnemyDef, MasteryLevel, Pt, SpriteMeta, TowerDef, TowerFamily } from '../types';

/** 스프라이트 발 위치: 길 중심선에서 아래로(px). 30° 부감에서 길 폭 안에 발이 오도록 */
const FOOT = 8;
/** 병영 병사 스프라이트 메타(경로 → 메타). GameScene이 로드 후 채움 */
export const UNIT_META: Record<string, SpriteMeta> = {};
/** 타워 기단 바닥: 부지 중심에서 아래로(px). 부지 사각형(44px) 하단 근처 */
const TOWER_FOOT = 18;
/** 건물 표시 배율(2배 해상도 원본 기준): 단계가 오를수록 크게 */
const TOWER_TIER_SCALE = [0.5, 0.46, 0.5, 0.53];
import { PathLine, dist, rand } from './path';
import { TowerFx, fxPower } from './towerFx';
import type { TowerLog, UnitLog } from './telemetry';

let uidSeq = 1;

/** 적을 길막기하는 아군(병사·영웅·의용병) 공통 */
export interface Blocker {
  pos: Pt;
  alive: boolean;
  inContact: boolean;
  target: Enemy | null;
  /** 근접 공격 피해 (vsSoldier=적의 대 병사 배율 적용 대상 여부) */
  takeDamage(amount: number): void;
  readonly isHero?: boolean;
}

/** 피해 출처(타워·영웅·의용병) 기록 */
export interface DamageSource {
  log: { damage: number; kills: number };
  readonly sourceKind: 'tower' | 'hero';
}

// ───────────────────────── 적 ─────────────────────────
export class Enemy {
  /** 적장·보스 이름표(일기토 배지가 옆에 붙음) */
  nameTag: Phaser.GameObjects.Text | null = null;
  readonly uid = uidSeq++;
  readonly key: string;
  readonly def: EnemyDef;
  readonly path: PathLine;
  readonly wave: number;
  readonly maxHp: number;
  hp: number;
  d = 0;
  pos: Pt;
  alive = true;
  done = false; // 처치 또는 이탈
  blockers: Blocker[] = [];
  blockedTime = 0;
  unblockableFor = 0;
  meleeCd = 0;
  rangedCd = 0;
  spawnT: number;
  dwell = 0;
  firstHitT: number | null = null;
  pending = 0; // 비행 중인 화살 피해(과잉 타격 방지)
  // 영웅 스킬 상태이상
  fearT = 0; // 공포: 경로 역주행
  slowT = 0;
  slowPct = 0;
  bleedT = 0;
  bleedDps = 0;
  bleedSrc: DamageSource | null = null;
  /** 군사부 피격: 술법저항 감소(%p, 가장 큰 값 1개만) */
  mrShred = 0;
  // 사기(기획안 3-5)
  fleeing = false;
  routRolled = false;
  moraleSpeed = 1;
  moraleAtk = 1;
  /** 북잡이 이속 오라 배율(매 틱 갱신) */
  auraSpeed = 1;
  /** 장보 오라: 받는 피해 감소(매 틱 갱신) */
  dmgReduce = 0;
  /** 일기토 패배 후 공격 증가 남은 시간 */
  atkBuffT = 0;
  atkBuffPct = 0;
  /** 일기토로 처치(사기 -30 대신 일기토 결과 적용) */
  duelKilled = false;
  log: UnitLog | null = null;
  gfx: Phaser.GameObjects.Container;
  private body: Phaser.GameObjects.Shape | Phaser.GameObjects.Sprite;
  /** 동작 스프라이트(없으면 null → 임시 도형) */
  sprite: Phaser.GameObjects.Sprite | null = null;
  faceLeft = false;
  /** 진행 방향이 왼쪽인지(경로 기준) */
  private travelLeft = false;
  private lastD = -1;
  private aura: Phaser.GameObjects.Arc | Phaser.GameObjects.Ellipse | null = null;
  private flag: Phaser.GameObjects.Container;
  private hpBar: Phaser.GameObjects.Rectangle;
  private barW: number;

  constructor(scene: Phaser.Scene, key: string, def: EnemyDef, path: PathLine, wave: number, hpMult: number, now: number, meta?: SpriteMeta) {
    this.key = key;
    this.def = def;
    this.path = path;
    this.wave = wave;
    this.maxHp = Math.round(def.hp * hpMult);
    this.hp = this.maxHp;
    this.spawnT = now;
    this.pos = path.pointAt(0);

    const boss = def.kind === '보스';
    const leader = def.kind === '적장';
    let r = boss ? 22 : leader ? 18 : def.hp >= 150 ? 12 : 9;
    const color = boss ? 0x7a1f1f : leader ? 0xc0392b : ENEMY_COLORS[key] ?? 0xc9b458;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const tex = meta ? `unit_${meta.key}` : '';
    let top: number; // HP 바 높이
    if (meta && scene.textures.exists(tex)) {
      // 동작 스프라이트(걷기·공격): 발 기준점을 길 중심 +FOOT px에 맞춤, 그림자는 엔진 공통 타원
      const scale = meta.displayScale ?? 0.4;
      const h = (meta.displayHeightPx ?? 52);
      const air = def.flying ? 18 : 0;
      r = Math.max(10, Math.round(h * 0.28));
      if (leader || boss) {
        // 적장·보스: 발밑 금색(보스는 붉은) 고리 + 맥동(일반 적과 한눈에 구분)
        this.aura = scene.add.ellipse(0, FOOT, r * 3.2, r * 1.25, leader ? 0xf2d27a : 0xb23a2e, 0.16).setStrokeStyle(3, leader ? 0xf2d27a : 0xe0b53a, 0.9);
        parts.push(this.aura);
        scene.tweens.add({ targets: this.aura, scale: { from: 0.9, to: 1.15 }, alpha: { from: 1, to: 0.45 }, duration: 800, yoyo: true, repeat: -1 });
      }
      parts.push(scene.add.ellipse(0, FOOT, r * 2.4, r * 0.85, 0x000000, def.flying ? 0.18 : 0.3));
      const spr = scene.add.sprite(0, FOOT - air, tex, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(scale);
      if (scene.anims.exists(`${tex}_walk`)) spr.play({ key: `${tex}_walk`, startFrame: Math.floor(Math.random() * 4) });
      if (def.flying) scene.tweens.add({ targets: spr, y: { from: FOOT - air - 3, to: FOOT - air + 3 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      this.faceLeft = !!meta.faceLeft;
      this.sprite = spr;
      this.body = spr;
      parts.push(spr);
      top = FOOT - air - h - 6;
    } else {
      if (leader) {
        // 적장: 금색 고리 + 육각 몸체 + 이름 깃발(일반 적과 한눈에 구분)
        this.aura = scene.add.circle(0, 0, r + 10, 0xf2d27a, 0.18).setStrokeStyle(3, 0xf2d27a, 0.9);
        parts.push(this.aura);
        scene.tweens.add({ targets: this.aura, scale: { from: 0.9, to: 1.25 }, alpha: { from: 1, to: 0.35 }, duration: 800, yoyo: true, repeat: -1 });
      }
      let shape: Phaser.GameObjects.Shape;
      if (def.flying) {
        parts.push(scene.add.ellipse(0, r + 10, r * 1.8, r * 0.7, 0x000000, 0.3));
        shape = scene.add.polygon(0, 0, [0, -r - 3, r, 0, 0, r + 3, -r, 0], color, 0.85).setStrokeStyle(2, 0xffffff, 0.9);
        scene.tweens.add({ targets: shape, y: { from: -3, to: 3 }, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      } else if (leader) {
        const pts: number[] = [];
        for (let k = 0; k < 6; k++) pts.push(Math.cos((Math.PI / 3) * k) * r, Math.sin((Math.PI / 3) * k) * r);
        shape = scene.add.polygon(0, 0, pts, color).setStrokeStyle(3, 0xf2d27a);
      } else if (def.cavalry) {
        shape = scene.add.triangle(0, 0, -r, r, r, r, 0, -r, color).setStrokeStyle(2, 0x222222);
      } else if (def.archerReduction) {
        shape = scene.add.rectangle(0, 0, r * 2, r * 2, color).setStrokeStyle(3, 0x4a3a20); // 목패병: 방패(사각)
      } else {
        shape = scene.add.circle(0, 0, r, color).setStrokeStyle(2, 0x222222);
      }
      this.body = shape;
      parts.push(shape);
      if (boss || leader) parts.push(scene.add.text(0, 0, def.name[0], { fontFamily: FONT, fontSize: `${r}px`, color: leader ? '#fff4d0' : '#1b1b1b', fontStyle: 'bold' }).setOrigin(0.5));
      else if (def.speedAura) parts.push(scene.add.text(0, 0, tl('북'), { fontFamily: FONT, fontSize: '13px', color: '#2a0f1a', fontStyle: 'bold' }).setOrigin(0.5));
      top = -r - 7;
    }
    this.barW = Math.min(44, r * 2 + 6);
    const barBg = scene.add.rectangle(0, top, this.barW + 2, 6, 0x14110d, 0.85).setStrokeStyle(1, leader || boss ? 0xe8c872 : 0x14110d, leader || boss ? 0.9 : 0.6);
    this.hpBar = scene.add.rectangle(-this.barW / 2, top, this.barW, 4, 0x8fcf6a).setOrigin(0, 0.5);
    parts.push(barBg, this.hpBar);
    if (leader || (boss && this.sprite)) {
      const tag = scene.add
        .text(0, top - 14, `${leader ? tl('적장') : tl('대현량사')} ${def.name}`, { fontFamily: FONT, fontSize: '12px', color: boss ? '#fff4d0' : '#e8c872', fontStyle: 'bold', backgroundColor: boss ? '#8a1f1ae8' : '#1b1713e8', padding: { x: 6, y: 2 } })
        .setOrigin(0.5);
      parts.push(tag);
      this.nameTag = tag;
    }
    // 도주 표시(흰 깃발)
    this.flag = scene.add.container(this.sprite ? 14 : 0, this.sprite ? top + 2 : -r - 16, [
      scene.add.rectangle(0, 4, 2, 16, 0xdddddd),
      scene.add.triangle(8, -1, 0, -5, 0, 5, 12, 0, 0xffffff).setStrokeStyle(1, 0x555555),
    ]);
    this.flag.setVisible(false);
    parts.push(this.flag);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, parts).setDepth(def.flying ? 24 : 20);
  }

  get moveSpeed(): number {
    if (this.fleeing) return this.def.speed * this.fleeMult;
    return this.def.speed * (this.slowT > 0 ? 1 - this.slowPct : 1) * this.moraleSpeed * this.auraSpeed;
  }

  fleeMult = 1;

  /** 근접·원거리 공격 배율(사기 동요 -10%, 일기토 패배 +30%) */
  /** 난이도 공격 배율(GameScene 이 생성 직후 지정) */
  diffAtk = 1;

  get atkMult(): number {
    return this.diffAtk * this.moraleAtk * (this.atkBuffT > 0 ? 1 + this.atkBuffPct : 1);
  }

  get flying(): boolean {
    return !!this.def.flying;
  }

  /** 길막기 가능 여부(병사·영웅·의용병) */
  get blockable(): boolean {
    return !this.flying && !this.fleeing && this.unblockableFor <= 0 && this.fearT <= 0;
  }

  /** 사기 붕괴·혼란: 경로 역주행 도주(목숨 피해 없음) */
  startFlee() {
    if (this.fleeing) return;
    this.fleeing = true;
    this.releaseBlockers();
    this.body.setAlpha(0.55);
    this.flag.setVisible(true);
  }

  /** 술법 피해에 적용할 술법저항 */
  get magicResist(): number {
    return Math.max(0, this.def.magicResist - this.mrShred);
  }

  get blocked(): boolean {
    return this.blockers.some((s) => s.alive && s.inContact);
  }

  takeDamage(amount: number, now: number): number {
    if (!this.alive) return 0;
    if (this.dmgReduce > 0) amount *= 1 - this.dmgReduce;
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    if (this.firstHitT == null) this.firstHitT = now;
    this.hpBar.width = this.barW * Math.max(0, this.hp / this.maxHp);
    this.hpBar.fillColor = this.hp / this.maxHp > 0.5 ? 0x8fcf6a : this.hp / this.maxHp > 0.25 ? 0xd9b04a : 0xd9563f;
    if (this.hp <= 0) this.alive = false;
    return dealt;
  }

  heal(amount: number) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
    this.hpBar.width = this.barW * (this.hp / this.maxHp);
  }

  releaseBlockers() {
    for (const s of this.blockers) s.target = null;
    this.blockers = [];
  }

  /** 진행 방향(경로 접선)으로 좌우 결정. 이동 중엔 공격 동작 중에도 진행 방향을 봄 */
  sync() {
    if (this.sprite) {
      const dd = this.d - this.lastD;
      if (Math.abs(dd) > 1e-4) {
        // 경로 앞(또는 뒤, 도주·공포) 12px 지점과 비교 → 세로 구간·저속에서도 흔들리지 않음
        const dir = Math.sign(dd);
        const a = this.path.pointAt(Math.max(0, Math.min(this.path.length, this.d)));
        for (const look of [12, 40]) {
          const b = this.path.pointAt(Math.max(0, Math.min(this.path.length, this.d + dir * look)));
          if (Math.abs(b.x - a.x) > 1.5) {
            this.travelLeft = b.x < a.x;
            break;
          }
        }
        this.sprite.setFlipX(this.travelLeft !== this.faceLeft);
      }
      this.lastD = this.d;
    }
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }

  private moving = true;

  /** 공격 동작 1회(근접·투석) 후 이동 중이면 걷기, 저지 중이면 정지 자세 */
  playAttack(targetX?: number) {
    const spr = this.sprite;
    if (!spr) return;
    const key = `${spr.texture.key}_attack`;
    if (!spr.scene.anims.exists(key)) return;
    // 저지당해 멈춘 상태에서만 대상 쪽으로 돌아섬(이동 중 투석은 진행 방향 유지)
    if (!this.moving && targetX != null && Math.abs(targetX - this.pos.x) > 2) spr.setFlipX((targetX < this.pos.x) !== this.faceLeft);
    spr.play(key, true);
    spr.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      if (!this.alive || !spr.active) return;
      if (this.moving || this.flying) spr.play(`${spr.texture.key}_walk`, true);
      else spr.stop().setFrame(0);
    });
  }

  /** 이동/정지 전환: 저지당하면 걷기 정지(공격 동작 중엔 유지) */
  setMoving(on: boolean) {
    if (on === this.moving) return;
    this.moving = on;
    const spr = this.sprite;
    if (!spr || this.flying) return;
    const walk = `${spr.texture.key}_walk`;
    const cur = spr.anims.currentAnim?.key;
    if (on && !(spr.anims.isPlaying && cur === walk) && !(spr.anims.isPlaying && cur?.endsWith('_attack'))) spr.play(walk, true);
    if (!on && cur === walk) spr.stop().setFrame(0);
  }

  destroy() {
    this.releaseBlockers();
    this.gfx.destroy();
  }
}

export const ENEMY_COLORS: Record<string, number> = {
  yellow_turban: 0xd9c45a,
  yt_brute: 0xc98b3a,
  taoist: 0x9b7fd1,
  yt_slinger: 0xa8b85a,
  yt_raider: 0xd98a5a,
  yt_drummer: 0xc96a8a,
  yt_shield: 0x8a7a5a,
  talisman_ghost: 0x9fd8f0,
};

// ───────────────────────── 병사 ─────────────────────────
export class Soldier implements Blocker {
  readonly tower: Tower;
  post: Pt;
  pos: Pt;
  hp = 0;
  maxHp = 0;
  armor = 0;
  alive = true;
  respawnT = 0;
  target: Enemy | null = null;
  inContact = false;
  atkCd = 0;
  gfx: Phaser.GameObjects.Container;
  private hpBar: Phaser.GameObjects.Rectangle;
  sprite: Phaser.GameObjects.Sprite | null = null;
  faceLeft = false;
  private lastX = 0;
  private shadow: Phaser.GameObjects.Ellipse | null = null;
  private barBg: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, tower: Tower, post: Pt) {
    this.tower = tower;
    this.post = post;
    this.pos = { ...tower.pos };
    const meta = tower.def.soldierSprite ? UNIT_META[tower.def.soldierSprite] : undefined;
    const tex = meta ? `unit_${meta.key}` : '';
    let top = -11;
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (meta && scene.textures.exists(tex)) {
      const h = meta.displayHeightPx ?? 44;
      this.shadow = scene.add.ellipse(0, FOOT, 20, 7, 0x000000, 0.3);
      parts.push(this.shadow);
      this.faceLeft = !!meta.faceLeft;
      this.sprite = scene.add.sprite(0, FOOT, tex, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(meta.displayScale ?? 0.3);
      parts.push(this.sprite);
      top = FOOT - h - 4;
    } else {
      parts.push(scene.add.rectangle(0, 0, 12, 12, 0x4a8fd9).setStrokeStyle(2, 0x1b2b44));
    }
    this.barBg = scene.add.rectangle(0, top, 18, 5, 0x14110d, 0.85).setStrokeStyle(1, 0x14110d, 0.6);
    this.hpBar = scene.add.rectangle(-8, top, 16, 3, 0x7fc8e8).setOrigin(0, 0.5);
    parts.push(this.barBg, this.hpBar);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, parts).setDepth(19);
    this.applyStats();
    this.hp = this.maxHp;
  }

  applyStats() {
    const def = this.tower.def;
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = (def.soldierHp ?? 50) * (1 + (this.tower.mast.soldierHpPct ?? 0));
    this.armor = def.soldierArmor ?? 0;
    this.hp = this.maxHp * ratio;
    this.updateBar();
    this.refreshLook();
  }

  /** 단계별 병사 그림(towers.json soldierSprite) 교체 + 숙련 시 발밑 금테 */
  private refreshLook() {
    const spr = this.sprite;
    const def = this.tower.def;
    if (!spr) return;
    const meta = def.soldierSprite ? UNIT_META[def.soldierSprite] : undefined;
    const tex = meta ? `unit_${meta.key}` : '';
    if (meta && spr.texture.key !== tex && spr.scene.textures.exists(tex)) {
      spr.stop();
      spr.setTexture(tex, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(meta.displayScale ?? 0.3);
      this.faceLeft = !!meta.faceLeft;
      const top = FOOT - (meta.displayHeightPx ?? 44) - 4;
      this.barBg.y = top;
      this.hpBar.y = top;
    }
    const m = this.tower.masteryLevel;
    if (this.shadow) {
      if (m > 0) this.shadow.setFillStyle(0xe8c872, 0.18 + m * 0.08).setStrokeStyle(1.5, 0xe8c872, 0.6 + m * 0.1).setSize(22 + m * 2, 8);
      else this.shadow.setFillStyle(0x000000, 0.3).setStrokeStyle();
    }
  }

  takeDamage(amount: number) {
    if (!this.alive) return;
    this.hp -= amount * (1 - this.armor);
    this.updateBar();
    if (this.hp <= 0) this.die();
  }

  die() {
    this.alive = false;
    this.inContact = false;
    this.respawnT = this.tower.def.respawn ?? 10;
    if (this.target) {
      this.target.blockers = this.target.blockers.filter((s) => s !== this);
      this.target = null;
    }
    this.gfx.setVisible(false);
  }

  updateBar() {
    this.hpBar.width = 16 * Math.max(0, this.hp / this.maxHp);
  }

  /** 공격 1회 동작 */
  playAttack(targetX: number) {
    const spr = this.sprite;
    if (!spr) return;
    const key = `${spr.texture.key}_attack`;
    if (!spr.scene.anims.exists(key)) return;
    if (Math.abs(targetX - this.pos.x) > 2) spr.setFlipX((targetX < this.pos.x) !== this.faceLeft);
    spr.play(key, true);
    spr.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => spr.active && spr.stop().setFrame(0));
  }

  sync() {
    const spr = this.sprite;
    if (spr) {
      const dx = this.pos.x - this.lastX;
      const walk = `${spr.texture.key}_walk`;
      const attacking = spr.anims.isPlaying && spr.anims.currentAnim?.key.endsWith('_attack');
      if (Math.abs(dx) > 0.2) {
        spr.setFlipX((dx < 0) !== this.faceLeft);
        if (!attacking && !(spr.anims.isPlaying && spr.anims.currentAnim?.key === walk) && spr.scene.anims.exists(walk)) spr.play(walk, true);
      } else if (!attacking && spr.anims.isPlaying) {
        spr.stop().setFrame(0);
      }
      this.lastX = this.pos.x;
    }
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }

  destroy() {
    if (this.target) this.target.blockers = this.target.blockers.filter((s) => s !== this);
    this.gfx.destroy();
  }
}

// ───────────────────────── 타워 ─────────────────────────
export class Tower implements DamageSource {
  readonly uid = uidSeq++;
  readonly sourceKind = 'tower' as const;
  hasteT = 0; // 유비 격문: 공속 증가
  hastePct = 0;
  /** 장각 낙뢰: 기능 정지 남은 시간 */
  stunT = 0;
  readonly slot: number;
  readonly pos: Pt;
  key: string;
  def: TowerDef;
  invested: number;
  builtWaveCounter: number; // 건설 시점까지 시작된 웨이브 수(환급율 판단)
  cd = 0;
  target: Enemy | null = null;
  soldiers: Soldier[] = [];
  rally: Pt | null = null;
  private groundPaths: PathLine[] = [];
  private rallyMarker: Phaser.GameObjects.Container | null = null;
  /** 숙련 스킬 레벨(0 = 미구매) */
  masteryLevel = 0;
  shots = 0; // 관통 주기 계산용
  log: TowerLog;
  gfx: Phaser.GameObjects.Container;
  private scene: Phaser.Scene;
  private label: Phaser.GameObjects.Text;
  private baseRect: Phaser.GameObjects.Rectangle;
  private img: Phaser.GameObjects.Image;
  private imgShadow: Phaser.GameObjects.Ellipse;
  /** 공격 연출(GameScene이 건설 직후 연결). 없으면 기본 도형 */
  fx: TowerFx | null = null;
  private auraImg: Phaser.GameObjects.Container | null = null;
  private emberT = 0;

  constructor(scene: Phaser.Scene, slot: number, pos: Pt, key: string, def: TowerDef, wavesStarted: number, now: number, paths: PathLine[]) {
    this.scene = scene;
    this.slot = slot;
    this.pos = pos;
    this.key = key;
    this.def = def;
    this.invested = def.cost;
    this.builtWaveCounter = wavesStarted;
    this.baseRect = scene.add.rectangle(0, 0, 44, 44, FAMILY_STYLE[def.family].color).setStrokeStyle(3, 0x1d1f22);
    this.label = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#ffffff', fontStyle: 'bold', align: 'center' })
      .setOrigin(0.5);
    // 건물 이미지(있으면): 기단 바닥을 부지 중심 +TOWER_FOOT에 맞춤, 2배 해상도 원본을 0.5배 표시
    this.img = scene.add.image(0, TOWER_FOOT, '__DEFAULT').setOrigin(0.5, 1).setScale(0.5).setVisible(false);
    this.imgShadow = scene.add.ellipse(0, TOWER_FOOT - 6, 64, 20, 0x000000, 0.28).setVisible(false);
    this.gfx = scene.add.container(pos.x, pos.y, [this.imgShadow, this.baseRect, this.img, this.label]).setDepth(10);
    this.applyLook();
    this.refreshLabel();
    this.log = {
      uid: this.uid,
      slot,
      family: def.family,
      name: def.name,
      tier: def.tier,
      invested: def.cost,
      builtT: now,
      removedT: null,
      activeTime: 0,
      busyTime: 0,
      damage: 0,
      kills: 0,
    };

    if (def.family === 'barracks') {
      // 집결지: 가장 가까운 지상 경로 위 지점(항상 길 안). 공중 경로는 GameScene에서 제외해 넘김
      this.groundPaths = paths;
      this.rallyMarker = scene.add.container(0, 0, [
        scene.add.rectangle(0, -8, 2, 18, 0xdddddd),
        scene.add.triangle(6, -14, 0, -5, 0, 5, 11, 0, 0x4a8fd9).setStrokeStyle(1, 0x1b2b44),
      ]).setDepth(8).setAlpha(0.85);
      const posts = this.computeRally(pos);
      for (let i = 0; i < (def.soldierCount ?? 3); i++) this.soldiers.push(new Soldier(scene, this, posts[i % posts.length]));
    }
  }

  /** 지정 지점에서 가장 가까운 지상 경로 위로 집결지를 정하고 병사 대기 위치(길 방향으로 나란히) 반환 */
  computeRally(near: Pt): Pt[] {
    let best: { path: PathLine; d: number; pt: Pt; dist: number } | null = null;
    for (const p of this.groundPaths) {
      const n = p.nearest(near);
      if (!best || n.dist < best.dist) best = { path: p, d: n.d, pt: n.pt, dist: n.dist };
    }
    if (!best) {
      this.rally = { ...this.pos };
      return [this.rally];
    }
    this.rally = best.pt;
    this.rallyMarker?.setPosition(best.pt.x, best.pt.y);
    // 길을 따라 앞뒤 18px 간격, 길 중심에서 좌우 최대 8px(길 폭 52px 안)
    const path = best.path;
    const offs = [0, -20, 20, -40];
    const side = [0, 8, -8, 0];
    return offs.map((o, i) => {
      const d = Math.max(0, Math.min(path.length, best!.d + o));
      const a = path.pointAt(Math.max(0, d - 2));
      const b = path.pointAt(Math.min(path.length, d + 2));
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const c = path.pointAt(d);
      return { x: c.x + (-(b.y - a.y) / len) * side[i], y: c.y + ((b.x - a.x) / len) * side[i] };
    });
  }

  /** 집결지 이동: 타워 rallyRange 안의 길 위 지점만 허용. 성공 시 true */
  moveRally(to: Pt): boolean {
    let best: { pt: Pt; dist: number } | null = null;
    for (const p of this.groundPaths) {
      const n = p.nearest(to);
      if (!best || n.dist < best.dist) best = n;
    }
    if (!best || dist(best.pt, this.pos) > (this.def.rallyRange ?? 150)) return false;
    const posts = this.computeRally(best.pt);
    this.soldiers.forEach((s, i) => {
      if (s.target) {
        s.target.blockers = s.target.blockers.filter((x) => x !== s);
        s.target = null;
      }
      s.post = posts[i % posts.length];
    });
    return true;
  }

  /** 건물 이미지가 있으면 이미지, 없으면 임시 사각형 + 계열·단계 글자 */
  private applyLook() {
    const tex = `tower_${this.key}`;
    const has = this.scene.textures.exists(tex);
    this.img.setVisible(has);
    this.imgShadow.setVisible(has);
    this.baseRect.setVisible(!has);
    if (has) {
      const sc = TOWER_TIER_SCALE[this.def.tier] ?? 0.5;
      this.scene.tweens.killTweensOf(this.img);
      this.img.setTexture(tex).setScale(sc).setY(TOWER_FOOT).setData('baseScale', sc);
      this.imgShadow.setSize(Math.min(80, this.img.displayWidth * 0.8), 20);
    }
    this.refreshLabel();
    this.refreshAura();
  }

  /** 3단계 상시 기운 갱신(단계·숙련 변화 시) */
  refreshAura() {
    if (!this.fx) return;
    this.auraImg = this.fx.aura(this.gfx, this.def.family, TOWER_FOOT, this.def.tier, this.masteryLevel, this.auraImg);
  }

  /** 3단계 상시 불티(실제 시간 기준): 숙련이 오를수록 촘촘 */
  fxTick(dtMs: number) {
    if (!this.fx || this.def.tier < 3) return;
    this.emberT -= dtMs;
    if (this.emberT <= 0) {
      this.emberT = [760, 560, 400, 240][this.masteryLevel] ?? 240;
      this.fx.ember(this.base, this.def.family);
    }
  }

  /** 연출 강도(단계 + 숙련/3) */
  get power(): number {
    return fxPower(this.def.tier, this.masteryLevel);
  }

  /** 발사 지점(건물 상단 부근, 월드 좌표) */
  get muzzle(): Pt {
    const h = this.img.visible ? this.img.displayHeight : 44;
    const k = this.def.family === 'siege' ? 0.6 : this.def.family === 'mage' ? 0.85 : 0.8;
    return { x: this.pos.x, y: this.pos.y + (this.img.visible ? TOWER_FOOT : 0) - (this.img.visible ? h * k : 18) };
  }

  /** 기단 바닥(월드 좌표) */
  get base(): Pt {
    return { x: this.pos.x, y: this.pos.y + TOWER_FOOT };
  }

  /** 발사 순간 연출: 발사광 + 건물 반동 */
  onFire(aim: Pt) {
    if (!this.fx) return;
    this.fx.muzzle(this.def.family, this.power, this.muzzle, aim);
    this.fx.recoil(this.img, TOWER_FOOT, this.power);
  }

  refreshLabel() {
    const short = FAMILY_STYLE[this.def.family].short;
    const stars = this.masteryLevel > 0 ? ` ${'★'.repeat(this.masteryLevel)}` : '';
    if (this.img?.visible) {
      // 이미지 모드: 숙련 별만 기단 아래 작게
      this.label.setText(stars.trim()).setPosition(0, TOWER_FOOT + 8).setFontSize(13).setColor('#f2d27a').setStroke('#1d1f22', 3);
      return;
    }
    this.label.setText(tl('{0}\n{1}단{2}', [short, this.def.tier, stars]));
    this.label.setLineSpacing(2);
  }

  upgrade(key: string, def: TowerDef) {
    this.key = key;
    this.def = def;
    this.invested += def.cost;
    this.log.name = def.name;
    this.log.tier = def.tier;
    this.log.invested = this.invested;
    this.applyLook();
    for (const s of this.soldiers) s.applyStats();
    this.scene.tweens.add({ targets: this.gfx, scale: { from: 1.25, to: 1 }, duration: 200 });
  }

  /** 다음 숙련 레벨 구매비(없으면 null) */
  get masteryNextCost(): number | null {
    const m = this.def.mastery;
    if (!m || this.masteryLevel >= m.levels.length) return null;
    return m.costs[this.masteryLevel] ?? null;
  }

  buyMastery() {
    const cost = this.masteryNextCost;
    if (cost == null) return;
    this.masteryLevel++;
    this.invested += cost;
    this.log.invested = this.invested;
    this.log.mastery = this.masteryLevel;
    this.refreshLabel();
    this.refreshAura();
    for (const s of this.soldiers) s.applyStats();
    this.scene.tweens.add({ targets: this.gfx, scale: { from: 1.2, to: 1 }, duration: 200 });
  }

  /** 현재 숙련 레벨 효과(그 레벨의 총합) */
  get mast(): MasteryLevel {
    const m = this.def.mastery;
    return m && this.masteryLevel > 0 ? m.levels[this.masteryLevel - 1] ?? {} : {};
  }

  rollDamage(): number {
    return rand(this.def.dmgMin, this.def.dmgMax) * (1 + (this.mast.damagePct ?? 0));
  }

  get splashRadius(): number {
    return (this.def.splashRadius ?? 0) + (this.mast.splashAdd ?? 0);
  }

  get slowDur(): number {
    return this.mast.slowDur ?? this.def.slowDur ?? 0;
  }

  /** 격문·숙련(연사) 반영 공격 간격 */
  get interval(): number {
    return this.def.attackSpeed / ((this.hasteT > 0 ? 1 + this.hastePct : 1) * (1 + (this.mast.attackSpeedPct ?? 0)));
  }

  destroy() {
    for (const s of this.soldiers) s.destroy();
    this.rallyMarker?.destroy();
    this.gfx.destroy();
  }
}

// ───────────────────────── 투사체 ─────────────────────────
export class Projectile {
  pos: Pt;
  target: Enemy;
  tower: Tower;
  damage: number;
  speed: number;
  done = false;

  /** 관통 화살(명중 후 뒤쪽 적 1명 추가 타격) */
  readonly pierce: boolean;
  gfx: Phaser.GameObjects.Container;
  private spin?: Phaser.GameObjects.Container;
  private trailAcc = 0;
  /** 궁병 화살 포물선: 발사 시 거리·최고 높이, 직전 그린 위치(진행 방향 회전용) */
  private arcD0 = 0;
  private arcH = 0;
  private drawn: Pt;

  constructor(scene: Phaser.Scene, tower: Tower, target: Enemy, damage: number, speed: number, pierce = false) {
    this.target = target;
    this.tower = tower;
    this.damage = damage;
    this.speed = speed;
    this.pierce = pierce;
    const fx = tower.fx;
    this.pos = fx ? tower.muzzle : { x: tower.pos.x, y: tower.pos.y - 10 };
    this.drawn = { ...this.pos };
    if (tower.def.family === 'archer') {
      // 활(1·2단계)은 높게 휘어 날고, 3단계 노(弩)는 낮고 곧게 날아감
      this.arcD0 = Math.max(1, dist(this.pos, target.pos));
      this.arcH = Math.min(tower.def.tier >= 3 ? 26 : 60, this.arcD0 * (tower.def.tier >= 3 ? 0.12 : 0.32));
    }
    if (fx) {
      const look = fx.buildProjectile(tower.def.family, tower.power, pierce);
      this.spin = look.spin;
      this.gfx = scene.add.container(this.pos.x, this.pos.y, look.parts).setDepth(30);
      this.gfx.setRotation(Math.atan2(target.pos.y - this.pos.y, target.pos.x - this.pos.x));
    } else {
      const shape =
        tower.def.family === 'mage'
          ? scene.add.circle(0, 0, 6, 0xc79bff).setStrokeStyle(2, 0xffffff, 0.8)
          : scene.add.rectangle(0, 0, 10, 2, 0xf2e6c8);
      this.gfx = scene.add.container(this.pos.x, this.pos.y, [shape]).setDepth(30);
    }
  }

  /** true 반환 시 명중 */
  step(dt: number): boolean {
    const t = this.target.pos;
    const d = dist(this.pos, t);
    const move = this.speed * dt;
    if (d <= move) {
      this.pos = { ...t };
      return true;
    }
    this.pos.x += ((t.x - this.pos.x) / d) * move;
    this.pos.y += ((t.y - this.pos.y) / d) * move;
    // 판정 위치(this.pos)는 직선 추적 그대로, 화살 그림만 포물선 높이만큼 띄움
    const k = this.arcH > 0 ? Math.min(1, Math.max(0, 1 - (d - move) / this.arcD0)) : 0;
    const draw = { x: this.pos.x, y: this.pos.y - this.arcH * Math.sin(Math.PI * k) };
    this.gfx.setPosition(draw.x, draw.y);
    if (this.tower.def.family === 'mage') {
      if (this.spin) this.spin.rotation += dt * 9;
    } else if (this.arcH > 0) {
      const vx = draw.x - this.drawn.x;
      const vy = draw.y - this.drawn.y;
      if (vx * vx + vy * vy > 0.01) this.gfx.setRotation(Math.atan2(vy, vx));
    } else this.gfx.setRotation(Math.atan2(t.y - this.pos.y, t.x - this.pos.x));
    this.drawn = draw;
    // 꼬리: 일정 거리마다 1회(배속과 무관하게 같은 밀도)
    const fx = this.tower.fx;
    if (fx) {
      this.trailAcc += move;
      const gap = this.tower.def.family === 'mage' ? 9 : 8;
      while (this.trailAcc >= gap) {
        this.trailAcc -= gap;
        fx.trail(this.tower.def.family, this.tower.power, draw, this.pierce);
      }
    }
    return false;
  }
}

// ───────────────────────── 투석(공성) ─────────────────────────
/** 지점 조준 포물선 투석: 비행 후 착탄 지점 반경 내 전원 피해 */
export class Shell {
  readonly tower: Tower;
  readonly from: Pt;
  readonly to: Pt;
  readonly flight: number;
  readonly damage: number;
  t = 0;
  done = false;
  gfx: Phaser.GameObjects.Container;
  private shadow: Phaser.GameObjects.Ellipse;
  private trailAcc = 0;

  constructor(scene: Phaser.Scene, tower: Tower, to: Pt, damage: number, flight: number) {
    this.tower = tower;
    this.from = tower.fx ? tower.muzzle : { x: tower.pos.x, y: tower.pos.y - 12 };
    this.to = to;
    this.flight = flight;
    this.damage = damage;
    // 단계별 투석: 1단 돌 → 2단 큰 돌(금 간 무늬) → 3단 불붙은 바위
    const tier = tower.def.tier;
    const r = [0, 6, 9, 12][tier] ?? 7;
    this.shadow = scene.add.ellipse(to.x, to.y, 10 + r, 4 + r * 0.4, 0x000000, 0.35).setDepth(6);
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (tier >= 3) parts.push(scene.add.image(0, 0, 'tfx_glow').setTint(0xff9a3c).setBlendMode(Phaser.BlendModes.ADD).setScale(1.0));
    else if (tier >= 2) parts.push(scene.add.image(0, 0, 'tfx_glow').setTint(0xe8b070).setBlendMode(Phaser.BlendModes.ADD).setScale(0.55).setAlpha(0.6));
    parts.push(scene.add.circle(0, 0, r, tier >= 3 ? 0x4a2e1c : tier >= 2 ? 0x5a4a3a : 0x7a6a58).setStrokeStyle(2, 0x2a2018));
    if (tier >= 2) {
      const g = scene.add.graphics();
      g.lineStyle(1.5, tier >= 3 ? 0xffb050 : 0x2a2018, 1).lineBetween(-r * 0.5, -r * 0.3, r * 0.2, r * 0.1).lineBetween(r * 0.2, r * 0.1, r * 0.5, -r * 0.4).lineBetween(r * 0.2, r * 0.1, 0, r * 0.6);
      parts.push(g);
    }
    if (!tower.fx) parts.length = 0, parts.push(scene.add.circle(0, 0, 7, 0x6b5a48).setStrokeStyle(2, 0x2a2018));
    this.gfx = scene.add.container(this.from.x, this.from.y, parts).setDepth(31);
  }

  /** true 반환 시 착탄 */
  step(dt: number): boolean {
    this.t += dt;
    const k = Math.min(1, this.t / this.flight);
    const arc = Math.sin(Math.PI * k) * 90;
    const px = this.from.x + (this.to.x - this.from.x) * k;
    const py = this.from.y + (this.to.y - this.from.y) * k - arc;
    const moved = Math.hypot(px - this.gfx.x, py - this.gfx.y);
    this.gfx.setPosition(px, py);
    this.gfx.rotation += dt * 6;
    this.shadow.setScale(0.6 + 0.6 * k);
    const fx = this.tower.fx;
    if (fx) {
      this.trailAcc += moved;
      while (this.trailAcc >= 10) {
        this.trailAcc -= 10;
        fx.trail('siege', this.tower.power, { x: px, y: py }, false);
      }
    }
    return k >= 1;
  }

  destroy() {
    this.gfx.destroy();
    this.shadow.destroy();
  }
}

/** 계열별 임시 도형 색·약칭(타워 아트 전까지) */
export const FAMILY_STYLE: Record<TowerFamily, { color: number; short: string; name: string }> = {
  archer: { color: 0x5a8f4a, short: tl('궁'), name: tl('궁병') },
  barracks: { color: 0x3f6aa8, short: tl('병'), name: tl('병영') },
  mage: { color: 0x7a4fa8, short: tl('책'), name: tl('책사') },
  siege: { color: 0x8a5a2a, short: tl('공'), name: tl('공성') },
};

import { FONT } from '../ui/theme';
import { tl } from '../i18n';
export { FONT };

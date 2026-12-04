import Phaser from 'phaser';
import type { EnemyDef, Pt, TowerDef } from '../types';
import { PathLine, dist, rand } from './path';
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
  log: UnitLog | null = null;
  gfx: Phaser.GameObjects.Container;
  private body: Phaser.GameObjects.Shape;
  private hpBar: Phaser.GameObjects.Rectangle;
  private barW: number;

  constructor(scene: Phaser.Scene, key: string, def: EnemyDef, path: PathLine, wave: number, hpMult: number, now: number) {
    this.key = key;
    this.def = def;
    this.path = path;
    this.wave = wave;
    this.maxHp = Math.round(def.hp * hpMult);
    this.hp = this.maxHp;
    this.spawnT = now;
    this.pos = path.pointAt(0);

    const big = def.kind !== '일반';
    const r = def.kind === '보스' ? 22 : big ? 16 : def.hp >= 150 ? 12 : 9;
    const color = def.kind === '보스' ? 0x7a1f1f : big ? 0xb8862b : ENEMY_COLORS[key] ?? 0xc9b458;
    this.body = def.cavalry
      ? scene.add.triangle(0, 0, -r, r, r, r, 0, -r, color).setStrokeStyle(2, 0x222222)
      : scene.add.circle(0, 0, r, color).setStrokeStyle(2, 0x222222);
    this.barW = r * 2 + 6;
    const barBg = scene.add.rectangle(0, -r - 7, this.barW, 4, 0x000000, 0.6);
    this.hpBar = scene.add.rectangle(-this.barW / 2, -r - 7, this.barW, 4, 0x6fdc6f).setOrigin(0, 0.5);
    const parts: Phaser.GameObjects.GameObject[] = [this.body, barBg, this.hpBar];
    if (big) parts.push(scene.add.text(0, 0, def.name[0], { fontSize: `${r}px`, color: '#1b1b1b', fontStyle: 'bold' }).setOrigin(0.5));
    this.gfx = scene.add.container(this.pos.x, this.pos.y, parts).setDepth(20);
  }

  get moveSpeed(): number {
    return this.def.speed * (this.slowT > 0 ? 1 - this.slowPct : 1);
  }

  get blocked(): boolean {
    return this.blockers.some((s) => s.alive && s.inContact);
  }

  takeDamage(amount: number, now: number): number {
    if (!this.alive) return 0;
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    if (this.firstHitT == null) this.firstHitT = now;
    this.hpBar.width = this.barW * Math.max(0, this.hp / this.maxHp);
    this.hpBar.fillColor = this.hp / this.maxHp > 0.5 ? 0x6fdc6f : this.hp / this.maxHp > 0.25 ? 0xe0c04a : 0xe05a4a;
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

  sync() {
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }

  destroy() {
    this.releaseBlockers();
    this.gfx.destroy();
  }
}

const ENEMY_COLORS: Record<string, number> = {
  yellow_turban: 0xd9c45a,
  yt_brute: 0xc98b3a,
  taoist: 0x9b7fd1,
  yt_slinger: 0xa8b85a,
  yt_raider: 0xd98a5a,
  yt_drummer: 0xc96a8a,
  yt_shield: 0x8a7a5a,
};

// ───────────────────────── 병사 ─────────────────────────
export class Soldier implements Blocker {
  readonly tower: Tower;
  readonly post: Pt;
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

  constructor(scene: Phaser.Scene, tower: Tower, post: Pt) {
    this.tower = tower;
    this.post = post;
    this.pos = { ...tower.pos };
    const body = scene.add.rectangle(0, 0, 12, 12, 0x4a8fd9).setStrokeStyle(2, 0x1b2b44);
    const barBg = scene.add.rectangle(0, -11, 16, 3, 0x000000, 0.6);
    this.hpBar = scene.add.rectangle(-8, -11, 16, 3, 0x7fd0ff).setOrigin(0, 0.5);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, [body, barBg, this.hpBar]).setDepth(19);
    this.applyStats(tower.def);
    this.hp = this.maxHp;
  }

  applyStats(def: TowerDef) {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = def.soldierHp ?? 50;
    this.armor = def.soldierArmor ?? 0;
    this.hp = this.maxHp * ratio;
    this.updateBar();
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

  sync() {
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
  log: TowerLog;
  gfx: Phaser.GameObjects.Container;
  private scene: Phaser.Scene;
  private label: Phaser.GameObjects.Text;
  private baseRect: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, slot: number, pos: Pt, key: string, def: TowerDef, wavesStarted: number, now: number, paths: PathLine[]) {
    this.scene = scene;
    this.slot = slot;
    this.pos = pos;
    this.key = key;
    this.def = def;
    this.invested = def.cost;
    this.builtWaveCounter = wavesStarted;
    const color = def.family === 'archer' ? 0x5a8f4a : 0x3f6aa8;
    this.baseRect = scene.add.rectangle(0, 0, 44, 44, color).setStrokeStyle(3, 0x1d1f22);
    this.label = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#ffffff', fontStyle: 'bold', align: 'center' })
      .setOrigin(0.5);
    this.gfx = scene.add.container(pos.x, pos.y, [this.baseRect, this.label]).setDepth(10);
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
      // 집결지: 사거리 내 가장 가까운 경로 지점
      let best: { pt: Pt; dist: number } | null = null;
      for (const p of paths) {
        const n = p.nearest(pos);
        if (!best || n.dist < best.dist) best = n;
      }
      this.rally = best && best.dist <= (def.rallyRange ?? 150) ? best.pt : { ...pos };
      const offs = [
        { x: -16, y: -10 },
        { x: 16, y: -10 },
        { x: 0, y: 14 },
        { x: 0, y: -24 },
      ];
      for (let i = 0; i < (def.soldierCount ?? 3); i++) {
        const o = offs[i % offs.length];
        this.soldiers.push(new Soldier(scene, this, { x: this.rally.x + o.x, y: this.rally.y + o.y }));
      }
    }
  }

  refreshLabel() {
    const short = this.def.family === 'archer' ? '궁' : '병';
    this.label.setText(`${short}\n${this.def.tier}단`);
    this.label.setLineSpacing(2);
  }

  upgrade(key: string, def: TowerDef) {
    this.key = key;
    this.def = def;
    this.invested += def.cost;
    this.log.name = def.name;
    this.log.tier = def.tier;
    this.log.invested = this.invested;
    this.refreshLabel();
    for (const s of this.soldiers) s.applyStats(def);
    this.scene.tweens.add({ targets: this.gfx, scale: { from: 1.25, to: 1 }, duration: 200 });
  }

  rollDamage(): number {
    return rand(this.def.dmgMin, this.def.dmgMax);
  }

  /** 격문 버프 반영 공격 간격 */
  get interval(): number {
    return this.def.attackSpeed / (this.hasteT > 0 ? 1 + this.hastePct : 1);
  }

  destroy() {
    for (const s of this.soldiers) s.destroy();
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
  gfx: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, tower: Tower, target: Enemy, damage: number, speed: number) {
    this.pos = { x: tower.pos.x, y: tower.pos.y - 10 };
    this.target = target;
    this.tower = tower;
    this.damage = damage;
    this.speed = speed;
    this.gfx = scene.add.rectangle(this.pos.x, this.pos.y, 10, 2, 0xf2e6c8).setDepth(30);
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
    this.gfx.setPosition(this.pos.x, this.pos.y).setRotation(Math.atan2(t.y - this.pos.y, t.x - this.pos.x));
    return false;
  }
}

export const FONT = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic",sans-serif';

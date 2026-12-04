import Phaser from 'phaser';
import type { GameData, HeroDef, HeroSkillDef, Pt, ReinforcementDef, WeaponLevel } from '../types';
import { PathLine, dist, rand } from './path';
import { Blocker, DamageSource, Enemy, FONT, Soldier, Tower, UNIT_META } from './entities';
import { C as C_THEME } from '../ui/theme';

/** 의용병(원군 계책·격문·모병소) 그림: 막사 1단계 병사와 같은 시트 */
const MILITIA_SPRITE = 'sprites/units/militia.json';
const MILITIA_FOOT = 8;
const C_JADE = C_THEME.jade;
const C_JADE_HI = C_THEME.jadeHi;
import { SkillFx } from './skillFx';
import { tl } from '../i18n';

// ───────────────────────── 실측 기록 ─────────────────────────
export interface HeroLog {
  id: string;
  name: string;
  level: number;
  reinforcement: boolean;
  deployedTime: number; // 전투 중(적 존재) 출전 시간. 사망 대기 포함
  busyTime: number; // 적과 교전(근접 접촉) 시간
  deadTime: number;
  deaths: number;
  damage: number; // 평타 + 스킬 + 의용병
  skillDamage: number;
  kills: number;
  damageTaken: number;
  healing: number;
  casts: Record<string, number>;
  summons: number;
}

/** 스킬 1개의 런타임 상태 */
export interface SkillState {
  def: HeroSkillDef;
  level: number; // 1~3
  cd: number;
}

const lv = (v: unknown, level: number): number => {
  if (Array.isArray(v)) return Number(v[Math.min(level, v.length) - 1]);
  return Number(v);
};

const colorNum = (c: number | string): number => (typeof c === 'number' ? c : parseInt(c.replace('#', ''), 16));

// ───────────────────────── 영웅 ─────────────────────────
export class Hero implements Blocker, DamageSource {
  readonly isHero = true;
  readonly sourceKind = 'hero' as const;
  readonly id: string;
  readonly def: HeroDef;
  readonly level: number;
  maxHp: number;
  readonly atkMult: number;
  readonly reinforcement: ReinforcementDef | null;
  /** 전투 중 합류 대기(1-3 셋째 형제). 합류 전에는 present=false */
  lateJoin: { wave: number; earlyWave?: number; duelLeader?: string } | null = null;
  /** 주전(1번 슬롯) */
  isLead = false;
  hp: number;
  pos: Pt;
  post: Pt;
  alive = true;
  present: boolean; // 원군은 소환 중에만 true
  /** 일기토 패배로 이탈(웨이브 종료 후 복귀) */
  benched = false;
  presentT = 0; // 원군 남은 시간
  callCd = 0; // 원군 재호출 대기
  respawnT = 0;
  target: Enemy | null = null;
  inContact = false;
  ordered = false; // 이동 명령 수행 중(교전 안 함)
  atkCd = 0;
  bond = 1; // 결속 인원(자기 포함)
  warGod = 0; // 무신 누적 공격 보너스
  skills: SkillState[];
  log: HeroLog;
  // 장비(기획안 v1.1 4-3): 1-3에서만 적용
  gearAtk = 0;
  armorAdd = 0;
  speedMult = 1;
  flurryAdd = 0;
  bleedSecsAdd = 0;
  slowSecsAdd = 0;
  gearNames: string[] = [];
  /** 스킬 재사용 대기 배율(전리품 보물) */
  cdMult = 1;
  gfx: Phaser.GameObjects.Container;
  private hpBar: Phaser.GameObjects.Rectangle;
  private ring: Phaser.GameObjects.Ellipse;
  private sprite: Phaser.GameObjects.Sprite | null = null;
  /** 스킬 잔상 연출용(읽기 전용) */
  get spriteObj(): Phaser.GameObjects.Sprite | null {
    return this.sprite;
  }
  private body: Phaser.GameObjects.Shape | null = null;
  private scene: Phaser.Scene;

  constructor(scene: Phaser.Scene, gd: GameData, id: string, level: number, spot: Pt, reinforcement: ReinforcementDef | null, mult?: { atk?: number; hp?: number }) {
    this.scene = scene;
    this.id = id;
    this.def = gd.heroes[id];
    this.level = level;
    this.reinforcement = reinforcement;
    const g = 1 + gd.heroRules.levelGrowth * (level - 1);
    // mult: 단독 출전 보정(공격·HP), 장비 주전기(HP) — 기획안 v1.4 4-4
    this.maxHp = Math.round(this.def.hp * g * (mult?.hp ?? 1));
    this.atkMult = g * (mult?.atk ?? 1);
    this.hp = this.maxHp;
    this.pos = { ...spot };
    this.post = { ...spot };
    this.present = !reinforcement;
    this.skills = this.def.skills.map((d) => ({ def: d, level: 1, cd: 0 }));
    this.log = {
      id,
      name: this.def.name,
      level,
      reinforcement: !!reinforcement,
      deployedTime: 0,
      busyTime: 0,
      deadTime: 0,
      deaths: 0,
      damage: 0,
      skillDamage: 0,
      kills: 0,
      damageTaken: 0,
      healing: 0,
      casts: {},
      summons: 0,
    };

    const color = colorNum(this.def.color);
    const meta = gd.sprites[id];
    const useSprite = !!meta && scene.textures.exists(`hero_${id}`);
    let top = -26; // HP 바 높이(머리 위)
    this.ring = scene.add.ellipse(0, useSprite ? 10 : 0, useSprite ? 44 : 36, useSprite ? 18 : 36, 0xffffff, 0).setStrokeStyle(2, 0xffe27a, 0.9).setVisible(false);
    const parts: Phaser.GameObjects.GameObject[] = [this.ring];
    if (meta && useSprite) {
      // 동작 스프라이트: 발 기준점을 영웅 위치(+12px)에 맞춤
      const scale = (meta.displayScale ?? 0.5) * (gd.heroRules.spriteScale ?? 1);
      parts.push(scene.add.ellipse(0, 12, 34, 12, 0x000000, 0.3));
      this.sprite = scene.add.sprite(0, 12, `hero_${id}`, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(scale);
      this.playAnim('idle');
      parts.push(this.sprite);
      top = 12 - 205 * scale - 4;
    } else {
      // 임시 도형: 금색 테두리 원 + 이름 첫 글자
      this.body = scene.add.circle(0, 0, 15, color).setStrokeStyle(3, 0xf2d27a);
      parts.push(this.body, scene.add.text(0, 0, this.def.name[0], { fontFamily: FONT, fontSize: '15px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5));
    }
    const barBg = scene.add.rectangle(0, top, 34, 5, 0x000000, 0.7);
    this.hpBar = scene.add.rectangle(-17, top, 34, 5, 0x9fe07a).setOrigin(0, 0.5);
    parts.push(barBg, this.hpBar);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, parts).setDepth(22).setSize(44, useSprite ? 70 : 40).setVisible(this.present);
    this.gfx.setInteractive({ useHandCursor: true });
  }

  get name() {
    return this.def.name;
  }

  skill(kind: string): SkillState | undefined {
    return this.skills.find((s) => s.def.kind === kind);
  }

  get actives(): SkillState[] {
    return this.skills.filter((s) => s.def.active);
  }

  /** 결속·무신·무기 단련 반영 공격 배율 */
  attackBonus(rules: GameData['heroRules']): number {
    const b = this.bond >= 3 ? rules.bond3Atk : this.bond === 2 ? rules.bond2Atk : 0;
    return (1 + b + this.warGod) * (1 + this.gearAtk);
  }

  /** 물리 방어(찰갑 +15%p) */
  get armor(): number {
    return Math.min(0.9, this.def.armor + this.armorAdd);
  }

  /** 이동 속도(찰갑 -10%) */
  get speed(): number {
    return this.def.speed * this.speedMult;
  }

  /** 장비 적용: 무기 단련 단계 효과 + 갑옷 */
  equip(weaponName: string | null, wl: WeaponLevel | null, armor: { name: string; armorAdd: number; speedMult: number } | null) {
    if (wl && weaponName) {
      this.gearAtk = wl.atk;
      this.flurryAdd = wl.flurryAdd ?? 0;
      this.bleedSecsAdd = wl.bleedSecsAdd ?? 0;
      this.slowSecsAdd = wl.slowSecsAdd ?? 0;
      this.gearNames.push(tl('{0} 단련1', [weaponName]));
    }
    if (armor) {
      this.armorAdd = armor.armorAdd;
      this.speedMult = armor.speedMult;
      this.gearNames.push(armor.name);
    }
  }

  /** 일기토 전리품 효과(모든 스테이지): 공격·최대 HP·물리 방어·스킬 재사용 */
  applyLoot(b: { atk: number; hp: number; armor: number; cd: number; names: string[] }) {
    if (!b.names.length) return;
    this.gearAtk += b.atk;
    if (b.hp) {
      this.maxHp = Math.round(this.maxHp * (1 + b.hp));
      this.hp = this.maxHp;
    }
    this.armorAdd += b.armor;
    this.cdMult *= 1 - b.cd;
    this.gearNames.push(...b.names);
  }

  /** 취권 반영 공격 간격 */
  interval(): number {
    const d = this.skill('drunken');
    if (d && this.hp / this.maxHp <= Number(d.def.threshold)) return this.def.attackSpeed / (1 + lv(d.def.haste, d.level));
    return this.def.attackSpeed;
  }

  bondDR = 0;

  takeDamage(amount: number) {
    if (!this.alive || !this.present) return;
    const d = this.skill('drunken');
    if (d && this.hp / this.maxHp <= Number(d.def.threshold) && Math.random() < lv(d.def.dodge, d.level)) return;
    const dmg = amount * (1 - this.armor) * (1 - this.bondDR);
    this.hp -= dmg;
    this.log.damageTaken += dmg;
    this.updateBar();
    if (this.hp <= 0) this.die();
  }

  heal(amount: number): number {
    if (!this.alive || !this.present) return 0;
    const h = Math.min(amount, this.maxHp - this.hp);
    this.hp += h;
    this.updateBar();
    return h;
  }

  die() {
    this.alive = false;
    this.hp = 0;
    this.inContact = false;
    this.releaseTarget();
    this.log.deaths++;
    this.gfx.setAlpha(0.25);
    this.updateBar();
  }

  releaseTarget() {
    if (this.target) this.target.blockers = this.target.blockers.filter((b) => b !== this);
    this.target = null;
    this.inContact = false;
  }

  updateBar() {
    const r = Math.max(0, this.hp / this.maxHp);
    this.hpBar.width = 34 * r;
    this.hpBar.fillColor = r > 0.5 ? 0x9fe07a : r > 0.25 ? 0xe0c04a : 0xe05a4a;
  }

  setSelected(on: boolean) {
    this.ring.setVisible(on);
  }

  playAnim(name: 'idle' | 'attack' | 'skill' | 'run') {
    if (!this.sprite) {
      if (name !== 'idle' && this.body) this.scene.tweens.add({ targets: this.body, scale: { from: name === 'skill' ? 1.5 : 1.2, to: 1 }, duration: 180 });
      return;
    }
    if (name === 'idle') {
      // 대기: 반복 애니메이션 대신 정지 자세 1프레임(heroes.json idleFrame, 기본 0)
      this.sprite.stop();
      this.sprite.setFrame(this.def.idleFrame ?? 0);
      return;
    }
    const key = `hero_${this.id}_${name}`;
    if (!this.scene.anims.exists(key)) return;
    this.sprite.play(key, true);
    this.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.playAnim('idle'));
  }

  face(x: number) {
    if (this.sprite && Math.abs(x - this.pos.x) > 1) this.sprite.setFlipX(x < this.pos.x);
  }

  // ───── 이동 모션 ─────
  private lastPos: Pt | null = null;
  private running = false;
  private stride = 0; // 이동 거리 누적(보폭 위상)
  private stillT = 0;

  /** run 애니메이션(시트 4행)이 있으면 재생, 없으면 보폭 흔들림(상하 반동 + 좌우 기울기)으로 대체 */
  private updateRun(moved: number) {
    const target = (this.sprite ?? this.body) as (Phaser.GameObjects.Components.Transform & Phaser.GameObjects.GameObject) | null;
    if (!target) return;
    const baseY = this.sprite ? 12 : 0;
    const runKey = `hero_${this.id}_run`;
    const hasRun = !!this.sprite && this.scene.anims.exists(runKey);
    const busy = !!this.sprite && this.sprite.anims.isPlaying && this.sprite.anims.currentAnim?.key !== runKey;
    if (moved > 0.15 && !busy) {
      this.stillT = 0;
      this.running = true;
      // 공격·스킬 후 대기 자세로 돌아갔어도 다시 이동하면 run 재개
      if (hasRun && !(this.sprite!.anims.isPlaying && this.sprite!.anims.currentAnim?.key === runKey)) this.sprite!.play(runKey, true);
      if (!hasRun) {
        this.stride += moved;
        const ph = this.stride * 0.16; // 약 20px마다 한 걸음
        target.y = baseY - Math.abs(Math.sin(ph)) * 5;
        target.rotation = Math.sin(ph) * 0.09 + (this.sprite?.flipX ? -0.06 : 0.06);
      }
    } else if (this.running) {
      // 프레임 사이 미세 정지로 깜빡이지 않게 0.1초 이상 멈췄을 때만 대기 자세로
      this.stillT += 1 / 60;
      if (this.stillT < 0.1 && !busy) return;
      this.running = false;
      this.stride = 0;
      target.y = baseY;
      target.rotation = 0;
      if (hasRun && !busy) this.playAnim('idle');
    }
  }

  sync() {
    const moved = this.lastPos ? Math.hypot(this.pos.x - this.lastPos.x, this.pos.y - this.lastPos.y) : 0;
    this.lastPos = { ...this.pos };
    this.updateRun(moved);
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }
}

// ───────────────────────── 의용병(격문 소환) ─────────────────────────
export class Militia implements Blocker {
  pos: Pt;
  post: Pt;
  hp: number;
  maxHp: number;
  alive = true;
  inContact = false;
  target: Enemy | null = null;
  atkCd = 0;
  life: number;
  readonly maxLife: number;
  gfx: Phaser.GameObjects.Container;
  /** 피해 기록 주체. 없으면 격문 시전 영웅(유비). 모병소 의용병은 모병소 */
  owner: DamageSource | null = null;
  sprite: Phaser.GameObjects.Sprite | null = null;
  private faceLeft = false;
  private lastX: number;
  private hpBar: Phaser.GameObjects.Rectangle;
  constructor(scene: Phaser.Scene, pos: Pt, hp: number, life: number, owner: DamageSource | null = null) {
    this.owner = owner;
    this.pos = { ...pos };
    this.post = { ...pos };
    this.lastX = pos.x;
    this.hp = this.maxHp = hp;
    this.life = this.maxLife = life;
    const meta = UNIT_META[MILITIA_SPRITE];
    const tex = meta ? `unit_${meta.key}` : '';
    const parts: Phaser.GameObjects.GameObject[] = [];
    let top = -11;
    if (meta && scene.textures.exists(tex)) {
      // 막사 1단계 의용병과 같은 그림. 원군 표시: 발밑 비취색 테
      parts.push(scene.add.ellipse(0, MILITIA_FOOT, 24, 9, C_JADE, 0.22).setStrokeStyle(1.5, C_JADE_HI, 0.85));
      parts.push(scene.add.ellipse(0, MILITIA_FOOT, 18, 6, 0x000000, 0.3));
      this.faceLeft = !!meta.faceLeft;
      // 등에 꽂은 작은 비취 깃발(적 황건병과 구분)
      const h = meta.displayHeightPx ?? 44;
      parts.push(scene.add.rectangle(-9, MILITIA_FOOT - h * 0.62, 1.5, h * 0.62, 0x3a2a1c));
      parts.push(scene.add.triangle(-8, MILITIA_FOOT - h * 0.93, 0, 0, 11, 4, 0, 9, C_JADE_HI).setOrigin(0, 0).setStrokeStyle(1, 0xe8c872, 0.9));
      this.sprite = scene.add.sprite(0, MILITIA_FOOT, tex, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(meta.displayScale ?? 0.3);
      parts.push(this.sprite);
      top = MILITIA_FOOT - (meta.displayHeightPx ?? 44) - 4;
    } else {
      parts.push(scene.add.rectangle(0, 0, 12, 12, 0x6fbf6a).setStrokeStyle(2, 0x1f3b1c));
    }
    const bg = scene.add.rectangle(0, top, 18, 5, 0x14110d, 0.85).setStrokeStyle(1, 0x14110d, 0.6);
    this.hpBar = scene.add.rectangle(-8, top, 16, 3, 0xbfe8a0).setOrigin(0, 0.5);
    parts.push(bg, this.hpBar);
    this.gfx = scene.add.container(pos.x, pos.y, parts).setDepth(19);
  }
  takeDamage(amount: number) {
    if (!this.alive) return;
    this.hp -= amount;
    this.updateBar();
    if (this.hp <= 0) this.alive = false;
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
  /** 위치 반영 + 걷기 동작. 남은 3초는 깜박여 곧 사라짐을 알림 */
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
    this.gfx.setAlpha(this.life < 3 ? 0.55 + 0.45 * Math.abs(Math.sin(this.life * 6)) : 1);
  }
  /** 퇴장: 전사는 먹 번짐, 시간 만료는 흙먼지와 함께 흐려짐 */
  vanish(killed: boolean) {
    const sc = this.gfx.scene;
    if (!sc) return;
    const g = this.gfx;
    const puffTex = sc.textures.exists('tfx_dot') ? 'tfx_dot' : null;
    if (puffTex) {
      const em = sc.add.particles(this.pos.x, this.pos.y + 4, puffTex, {
        lifespan: { min: 300, max: 600 },
        speed: { min: 12, max: 40 },
        angle: { min: 180, max: 360 },
        scale: { start: 1.4, end: 0.2 },
        alpha: { start: killed ? 0.7 : 0.5, end: 0 },
        tint: killed ? 0x2a2420 : 0xb8a888,
        emitting: false,
      }).setDepth(19);
      em.explode(killed ? 10 : 7);
      sc.time.delayedCall(700, () => em.destroy());
    }
    sc.tweens.add({ targets: g, alpha: 0, y: g.y - (killed ? 0 : 6), duration: killed ? 260 : 420, onComplete: () => g.destroy() });
  }
  release() {
    if (this.target) this.target.blockers = this.target.blockers.filter((b) => b !== this);
    this.target = null;
    this.inContact = false;
  }
}

// ───────────────────────── 영웅 시스템 ─────────────────────────
export interface HeroCtx {
  scene: Phaser.Scene;
  gd: GameData;
  paths: PathLine[];
  enemies(): Enemy[];
  towers(): (Tower | null)[];
  waveNumber(): number; // 시작된 웨이브(1부터, 준비 중 0)
  /** 피해 적용 + 기록. 방어 적용 전 원 피해를 넘김 */
  deal(src: DamageSource, e: Enemy, raw: number, opts?: { skill?: boolean; ignoreArmor?: boolean }): number;
  float(p: Pt, s: string, color: string): void;
  toast(msg: string, secs?: number): void;
  /** 장비 일갈: 공포에 걸린 적(사기 -10 처리) */
  onRoar?(feared: Enemy[]): void;
}

export class HeroSystem {
  heroes: Hero[] = [];
  militia: Militia[] = [];
  autoSkill = false;
  /** 플레이어용 자동(보수적 조건). false면 기존 봇·측정용 조건 그대로 */
  autoConservative = false;
  private ctx: HeroCtx;
  private bondGfx: Phaser.GameObjects.Graphics;
  private fx: SkillFx;

  constructor(ctx: HeroCtx) {
    this.ctx = ctx;
    this.bondGfx = ctx.scene.add.graphics().setDepth(18);
    this.fx = new SkillFx(ctx.scene);
  }

  get rules() {
    return this.ctx.gd.heroRules;
  }

  /** 스테이지 정의로 영웅 배치. mult = 영웅별 공격·HP 배율(단독 보정·주전기), late = 전투 중 합류 형제 */
  setup(
    ids: string[],
    spots: Pt[],
    level: number,
    reinf: ReinforcementDef[],
    opts?: { mult?: Record<string, { atk?: number; hp?: number }>; levels?: Record<string, number>; lead?: string | null; late?: { ids: string[]; wave: number; earlyWave?: number; duelLeader?: string } | null },
  ) {
    ids.forEach((id, i) => {
      if (!this.ctx.gd.heroes[id]) return;
      const h = new Hero(this.ctx.scene, this.ctx.gd, id, opts?.levels?.[id] ?? level, spots[i] ?? spots[0], null, opts?.mult?.[id]);
      h.isLead = !!opts?.lead && i === 0 && id === opts.lead;
      this.heroes.push(h);
    });
    for (const r of reinf) {
      if (!this.ctx.gd.heroes[r.hero]) continue;
      this.heroes.push(new Hero(this.ctx.scene, this.ctx.gd, r.hero, opts?.levels?.[r.hero] ?? r.level ?? level, spots[0], r, opts?.mult?.[r.hero]));
    }
    const late = opts?.late;
    if (late) {
      late.ids.forEach((id, k) => {
        if (!this.ctx.gd.heroes[id]) return;
        const h = new Hero(this.ctx.scene, this.ctx.gd, id, opts?.levels?.[id] ?? level, spots[(ids.length + k) % spots.length] ?? spots[0], null, opts?.mult?.[id]);
        h.lateJoin = { wave: late.wave, earlyWave: late.earlyWave, duelLeader: late.duelLeader };
        h.present = false;
        h.gfx.setVisible(false);
        this.heroes.push(h);
      });
    }
  }

  /** 합류 대기 형제를 전장에 투입(웨이브 시작 시 호출) */
  joinLate(h: Hero, at: Pt) {
    if (!h.lateJoin || h.present) return;
    h.lateJoin = null;
    h.present = true;
    h.alive = true;
    h.hp = h.maxHp;
    h.pos = { ...at };
    h.post = { ...at };
    h.updateBar();
    h.gfx.setVisible(true).setAlpha(1).setScale(1.6);
    this.ctx.scene.tweens.add({ targets: h.gfx, scale: 1, duration: 300 });
    h.sync();
  }

  /** 맵 오브젝트(모병소) 의용병: 집결지 둘레에 n명 배치 */
  spawnMilitia(from: Pt, at: Pt, n: number, life: number, owner: DamageSource) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const post = { x: at.x + Math.cos(a) * 22, y: at.y + Math.sin(a) * 14 };
      const m = new Militia(this.ctx.scene, from, this.rules.militia.hp, life, owner);
      m.post = post;
      this.militia.push(m);
    }
  }

  get deployed(): Hero[] {
    return this.heroes.filter((h) => h.present);
  }

  /** 투석병 등 원거리 공격 대상(영웅·의용병) */
  blockers(): Blocker[] {
    return [...this.heroes.filter((h) => h.present && h.alive), ...this.militia.filter((m) => m.alive)];
  }

  moveHero(h: Hero, to: Pt) {
    if (!h.present) return;
    h.post = { ...to };
    if (!h.alive) {
      h.pos = { ...to };
      h.sync();
      return;
    }
    h.releaseTarget();
    h.ordered = true;
  }

  /** 원군 사용 가능 여부와 사유 */
  reinforceState(h: Hero): { ok: boolean; label: string } {
    const r = h.reinforcement;
    if (!r) return { ok: false, label: '' };
    if (h.present) return { ok: false, label: tl('원군 {0}초', [Math.ceil(h.presentT)]) };
    if (this.ctx.waveNumber() < r.fromWave) return { ok: false, label: tl('원군 W{0}부터', [r.fromWave]) };
    if (h.callCd > 0) return { ok: false, label: tl('원군 대기 {0}초', [Math.ceil(h.callCd)]) };
    return { ok: true, label: tl('{0} 합류({1}초)', [h.name, r.duration]) };
  }

  summon(h: Hero, at: Pt): boolean {
    const r = h.reinforcement;
    if (!r || !this.reinforceState(h).ok) return false;
    h.present = true;
    h.presentT = r.duration;
    h.callCd = r.cooldown;
    h.alive = true;
    h.hp = h.maxHp;
    h.updateBar();
    h.pos = { ...at };
    h.post = { ...at };
    h.ordered = false;
    h.respawnT = 0;
    h.gfx.setVisible(true).setAlpha(1).setScale(1.6);
    this.ctx.scene.tweens.add({ targets: h.gfx, scale: 1, duration: 250 });
    h.log.summons++;
    h.sync();
    this.ctx.toast(tl('{0} 원군 합류 ({1}초)', [h.name, r.duration]), 2);
    return true;
  }

  /** 일기토 패배: 다음 웨이브 시작까지 이탈. 원군은 즉시 귀환 */
  bench(h: Hero) {
    if (h.reinforcement) {
      this.dismiss(h);
      return;
    }
    h.releaseTarget();
    h.present = false;
    h.benched = true;
    h.gfx.setVisible(false);
  }

  /** 웨이브 시작 시 이탈 영웅 복귀(집결 위치, HP 가득) */
  returnBenched() {
    for (const h of this.heroes) {
      if (!h.benched) continue;
      h.benched = false;
      h.present = true;
      this.revive(h);
      h.gfx.setVisible(true);
      this.ctx.toast(tl('{0} 복귀', [h.name]), 2);
    }
  }

  private dismiss(h: Hero) {
    h.releaseTarget();
    h.present = false;
    h.gfx.setVisible(false);
    for (const s of h.skills) s.cd = 0;
  }

  // ───────── 루프 ─────────
  tick(dt: number, combat: boolean) {
    const rules = this.rules;
    // 결속
    const dep = this.deployed.filter((h) => h.alive);
    for (const h of this.heroes) {
      h.bond = 1;
      if (!h.present || !h.alive) continue;
      h.bond = 1 + dep.filter((o) => o !== h && dist(o.pos, h.pos) <= rules.bondRadius).length;
      h.bondDR = h.bond >= 3 ? rules.bond3DamageTaken : 0;
    }
    this.drawBonds(dep);

    for (const h of this.heroes) {
      if (h.reinforcement) {
        if (!h.present) {
          if (h.callCd > 0) h.callCd = Math.max(0, h.callCd - dt);
          continue;
        }
        if (h.callCd > 0) h.callCd = Math.max(0, h.callCd - dt);
        h.presentT -= dt;
        if (h.presentT <= 0) {
          this.dismiss(h);
          continue;
        }
      }
      if (!h.present) continue;
      if (combat) h.log.deployedTime += dt;
      for (const s of h.skills) if (s.cd > 0) s.cd = Math.max(0, s.cd - dt);
      if (!h.alive) {
        if (combat) h.log.deadTime += dt;
        h.respawnT -= dt;
        if (h.respawnT <= 0 && !h.reinforcement) this.revive(h);
        else if (h.respawnT <= 0 && h.reinforcement) this.dismiss(h);
        continue;
      }
      this.tickHero(h, dt, combat);
      this.passives(h, dt);
      if (this.autoSkill) this.autoCast(h);
    }
    this.tickMilitia(dt);
  }

  private revive(h: Hero) {
    h.alive = true;
    h.hp = h.maxHp;
    h.pos = { ...h.post };
    h.gfx.setAlpha(1);
    h.updateBar();
    h.sync();
  }

  private findTarget(center: Pt, range: number, self: Blocker): Enemy | null {
    let best: Enemy | null = null;
    for (const e of this.ctx.enemies()) {
      if (!e.alive || e.done || !e.blockable) continue;
      if (dist(e.pos, center) > range) continue;
      if (e.blockers.includes(self)) return e;
      if (!best) best = e;
      else if (e.blockers.length < best.blockers.length) best = e;
      else if (e.blockers.length === best.blockers.length && e.d > best.d) best = e;
    }
    return best;
  }

  private assistTarget(h: Hero): Enemy | null {
    const reach = this.rules.engageRange * 1.6;
    for (const o of this.heroes) {
      if (o === h || !o.present || !o.alive || !o.inContact || !o.target) continue;
      if (dist(o.target.pos, h.post) <= reach) return o.target;
    }
    return null;
  }

  private tickHero(h: Hero, dt: number, combat: boolean) {
    const rules = this.rules;
    const step = h.speed * dt;
    h.inContact = false;
    if (h.ordered) {
      this.moveTo(h, h.post, step, 0);
      if (dist(h.pos, h.post) < 1) h.ordered = false;
      h.sync();
      return;
    }
    const t = h.target;
    if (t && (!t.alive || t.done || !t.blockable || dist(t.pos, h.post) > rules.engageRange * 1.6)) h.releaseTarget();
    if (!h.target) {
      // 사거리 안 적이 없으면 근처 형제가 붙잡은 적을 지원(협공)
      const e = this.findTarget(h.post, rules.engageRange, h) ?? this.assistTarget(h);
      if (e) {
        h.target = e;
        if (!e.blockers.includes(h)) e.blockers.push(h);
      }
    }
    if (h.target) {
      const d = dist(h.pos, h.target.pos);
      if (d > rules.meleeRange) this.moveTo(h, h.target.pos, step, rules.meleeRange - 4);
      else {
        h.inContact = true;
        if (combat) h.log.busyTime += dt;
        h.atkCd -= dt;
        if (h.atkCd <= 0) {
          h.atkCd = h.interval();
          h.face(h.target.pos.x);
          h.playAnim('attack');
          const raw = rand(h.def.dmgMin, h.def.dmgMax) * h.atkMult * h.attackBonus(rules);
          this.ctx.deal(h, h.target, raw);
        }
      }
    } else {
      this.moveTo(h, h.post, step, 0);
    }
    h.sync();
  }

  private moveTo(u: { pos: Pt } & Partial<Pick<Hero, 'face'>>, to: Pt, step: number, stopAt: number) {
    const d = dist(u.pos, to);
    if (d <= stopAt + 0.5) return;
    u.face?.(to.x);
    const k = Math.min(step, d - stopAt) / d;
    u.pos = { x: u.pos.x + (to.x - u.pos.x) * k, y: u.pos.y + (to.y - u.pos.y) * k };
  }

  private passives(h: Hero, dt: number) {
    const aura = h.skill('heal_aura');
    if (aura) {
      const r = Number(aura.def.radius);
      const pct = lv(aura.def.pctPerSec, aura.level) * dt;
      let healed = 0;
      for (const o of this.heroes) if (o.present && o.alive && dist(o.pos, h.pos) <= r) healed += o.heal(o.maxHp * pct);
      for (const t of this.ctx.towers()) {
        if (!t) continue;
        for (const s of t.soldiers) healed += this.healSoldier(s, h.pos, r, pct);
      }
      for (const m of this.militia) {
        if (m.alive && dist(m.pos, h.pos) <= r && m.hp < m.maxHp) {
          const a = Math.min(m.maxHp * pct, m.maxHp - m.hp);
          m.hp += a;
          m.updateBar();
          healed += a;
        }
      }
      h.log.healing += healed;
    }
  }

  private healSoldier(s: Soldier, c: Pt, r: number, pct: number): number {
    if (!s.alive || s.hp >= s.maxHp || dist(s.pos, c) > r) return 0;
    const a = Math.min(s.maxHp * pct, s.maxHp - s.hp);
    s.hp += a;
    s.updateBar();
    return a;
  }

  /** 처치 알림(무신 누적) */
  onKill(src: DamageSource) {
    if (!(src instanceof Hero)) return;
    src.log.kills++;
    const wg = src.skill('war_god');
    if (wg) src.warGod = Math.min(lv(wg.def.max, wg.level), src.warGod + Number(wg.def.perKill));
  }

  private tickMilitia(dt: number) {
    const rules = this.rules;
    const owner = this.heroes.find((h) => h.skill('rally'));
    for (const m of this.militia) {
      m.life -= dt;
      if (!m.alive || m.life <= 0) {
        m.alive = false;
        continue;
      }
      if (m.target && (!m.target.alive || m.target.done || !m.target.blockable || dist(m.target.pos, m.post) > 140)) m.release();
      if (!m.target) {
        const e = this.findTarget(m.post, 90, m);
        if (e && e.blockers.length < 4) {
          m.target = e;
          if (!e.blockers.includes(m)) e.blockers.push(m);
        }
      }
      m.inContact = false;
      if (m.target) {
        const d = dist(m.pos, m.target.pos);
        if (d > 20) this.moveTo(m, m.target.pos, this.ctx.gd.rules.soldierSpeed * dt, 18);
        else {
          m.inContact = true;
          m.atkCd -= dt;
          const src = m.owner ?? owner;
          if (m.atkCd <= 0 && src) {
            m.atkCd = rules.militia.attackSpeed;
            this.ctx.deal(src, m.target, rand(rules.militia.dmgMin, rules.militia.dmgMax), { skill: true });
            m.playAttack(m.target.pos.x);
          }
        }
      } else this.moveTo(m, m.post, this.ctx.gd.rules.soldierSpeed * dt, 0);
      m.sync();
    }
    if (this.militia.some((m) => !m.alive)) {
      for (const m of this.militia) {
        if (!m.alive) {
          m.release();
          m.vanish(m.hp <= 0);
        }
      }
      this.militia = this.militia.filter((m) => m.alive);
    }
  }

  private drawBonds(dep: Hero[]) {
    const g = this.bondGfx;
    g.clear();
    for (let i = 0; i < dep.length; i++) {
      for (let j = i + 1; j < dep.length; j++) {
        if (dist(dep[i].pos, dep[j].pos) <= this.rules.bondRadius) {
          g.lineStyle(dep[i].bond >= 3 ? 3 : 2, 0xf2d27a, dep[i].bond >= 3 ? 0.55 : 0.3);
          g.lineBetween(dep[i].pos.x, dep[i].pos.y, dep[j].pos.x, dep[j].pos.y);
        }
      }
    }
  }

  // ───────── 스킬 ─────────
  private enemiesNear(c: Pt, r: number): Enemy[] {
    return this.ctx.enemies().filter((e) => e.alive && !e.done && dist(e.pos, c) <= r);
  }

  /** 사용 가능 여부: null 이면 가능, 문자열이면 불가 사유 */
  canCast(h: Hero, s: SkillState): string | null {
    if (h.benched) return tl('이탈');
    if (!h.present) return tl('출전 전');
    if (!h.alive) return tl('부활 대기');
    if (s.cd > 0) return tl('대기 {0}초', [Math.ceil(s.cd)]);
    const d = s.def;
    switch (d.kind) {
      case 'flurry':
        return this.flurryTarget(h, s) ? null : tl('대상 없음');
      case 'cleave':
        return this.enemiesNear(h.pos, Number(d.radius)).length ? null : tl('대상 없음');
      case 'roar':
        return this.enemiesNear(h.pos, Number(d.radius)).length ? null : tl('대상 없음');
      case 'sweep':
        return this.enemiesNear(h.pos, Number(d.radius)).length ? null : tl('대상 없음');
      case 'rally':
        return null;
      default:
        return tl('패시브');
    }
  }

  private flurryTarget(h: Hero, s: SkillState): Enemy | null {
    if (h.target && h.target.alive && dist(h.target.pos, h.pos) <= Number(s.def.range)) return h.target;
    const near = this.enemiesNear(h.pos, Number(s.def.range));
    return near.sort((a, b) => b.maxHp - a.maxHp)[0] ?? null;
  }

  cast(h: Hero, s: SkillState): string | null {
    const why = this.canCast(h, s);
    if (why) return why;
    const d = s.def;
    const bonus = h.attackBonus(this.rules);
    s.cd = Number(d.cooldown ?? 0) * h.cdMult;
    h.log.casts[d.name] = (h.log.casts[d.name] ?? 0) + 1;
    h.playAnim(d.kind === 'flurry' || d.kind === 'sweep' ? 'attack' : 'skill');
    this.fx.callout(h.pos, d.name, colorNum(h.def.color), h.spriteObj);
    switch (d.kind) {
      case 'flurry': {
        const t = this.flurryTarget(h, s)!;
        const hits = Number(d.hits ?? 3);
        const per = ((lv(d.total, s.level) + h.flurryAdd) / hits) * bonus;
        for (let k = 0; k < hits; k++) {
          if (t.alive && !t.done) this.ctx.deal(h, t, per, { skill: true });
        }
        this.fx.flurry(t.pos);
        break;
      }
      case 'cleave': {
        const r = Number(d.radius);
        const near = this.enemiesNear(h.pos, r);
        const aim = h.target && near.includes(h.target) ? h.target : near.sort((a, b) => b.d - a.d)[0];
        const dir = Math.atan2(aim.pos.y - h.pos.y, aim.pos.x - h.pos.x);
        const half = (Number(d.arc) / 2) * (Math.PI / 180);
        const dmg = lv(d.damage, s.level) * bonus;
        const bleed = lv(d.bleed, s.level) * bonus;
        const secs = Number(d.bleedSecs) + h.bleedSecsAdd;
        const bleedTotal = (bleed / Number(d.bleedSecs)) * secs; // 초당 출혈 유지, 시간만 연장
        const hitPts: Pt[] = [];
        for (const e of near) {
          const a = Math.atan2(e.pos.y - h.pos.y, e.pos.x - h.pos.x);
          const diff = Math.abs(Phaser.Math.Angle.Wrap(a - dir));
          if (diff > half && dist(e.pos, h.pos) > 20) continue;
          hitPts.push({ ...e.pos });
          this.ctx.deal(h, e, dmg, { skill: true });
          if (e.alive) {
            e.bleedT = secs;
            e.bleedDps = bleedTotal / secs;
            e.bleedSrc = h;
          }
        }
        this.fx.cleave(h.pos, r, dir, half, hitPts);
        h.face(aim.pos.x);
        break;
      }
      case 'roar': {
        const r = Number(d.radius);
        const feared = this.enemiesNear(h.pos, r);
        for (const e of feared) {
          e.fearT = e.def.kind === '보스' ? Number(d.bossFear) : lv(d.fear, s.level);
          e.releaseBlockers();
        }
        this.fx.roar(h.pos, r, feared.map((e) => ({ ...e.pos })));
        this.ctx.onRoar?.(feared);
        break;
      }
      case 'sweep': {
        const r = Number(d.radius);
        const dmg = lv(d.damage, s.level) * bonus;
        const swept = this.enemiesNear(h.pos, r);
        this.fx.sweep(h.pos, r, swept.map((e) => ({ ...e.pos })));
        for (const e of swept) {
          this.ctx.deal(h, e, dmg, { skill: true });
          if (e.alive) {
            e.slowT = Number(d.slowSecs) + h.slowSecsAdd;
            e.slowPct = lv(d.slow, s.level);
          }
        }
        break;
      }
      case 'rally': {
        const n = lv(d.militia, s.level);
        const life = Number(d.duration);
        const offs = [
          { x: -22, y: -14 },
          { x: 22, y: -14 },
          { x: -22, y: 16 },
          { x: 22, y: 16 },
        ];
        for (let k = 0; k < n; k++) {
          const o = offs[k % offs.length];
          this.militia.push(new Militia(this.ctx.scene, { x: h.post.x + o.x, y: h.post.y + o.y }, this.rules.militia.hp, life));
        }
        const r = Number(d.radius);
        const buffed: Pt[] = [];
        for (const t of this.ctx.towers()) {
          if (t && dist(t.pos, h.pos) <= r) {
            t.hasteT = life;
            t.hastePct = lv(d.towerHaste, s.level);
            buffed.push(t.pos);
          }
        }
        this.fx.rally(h.pos, r, buffed);
        break;
      }
    }
    return null;
  }

  /** 자동 스킬(테스트·자동 플레이용 토글) */
  private autoCast(h: Hero) {
    for (const s of h.actives) {
      if (this.canCast(h, s)) continue;
      const d = s.def;
      const near = (r: number) => this.enemiesNear(h.pos, r);
      const hasBig = (es: Enemy[]) => es.some((e) => e.def.kind !== '일반');
      let go = false;
      if (this.autoConservative) {
        // 플레이어 자동: 적이 확실히 몰렸을 때만 사용(수동 타이밍이 더 효율적이도록)
        const r = Number(d.radius) || 90;
        const es = near(r);
        switch (d.kind) {
          case 'flurry':
            go = !!h.target && h.inContact && (h.target.def.kind !== '일반' || near(90).length >= 3);
            break;
          case 'cleave':
          case 'sweep':
            go = es.length >= 3 || (hasBig(es) && es.length >= 2 && h.inContact);
            break;
          case 'roar':
            go = es.length >= 5 || (hasBig(es) && es.length >= 3 && h.inContact);
            break;
          case 'rally':
            go = es.length >= 5;
            break;
        }
        if (go) this.cast(h, s);
        continue;
      }
      switch (d.kind) {
        case 'flurry':
          go = !!h.target && h.inContact;
          break;
        case 'cleave': {
          const es = near(Number(d.radius));
          go = es.length >= 2 || hasBig(es);
          break;
        }
        case 'sweep': {
          const es = near(Number(d.radius));
          go = es.length >= 2 || hasBig(es);
          break;
        }
        case 'roar': {
          const es = near(Number(d.radius));
          go = es.length >= 4 || (hasBig(es) && h.inContact);
          break;
        }
        case 'rally':
          go = near(Number(d.radius)).length >= 3;
          break;
      }
      if (go) this.cast(h, s);
    }
  }

  /** 자동 원군: 출전 영웅들 중심에 소환 */
  autoReinforce() {
    for (const h of this.heroes) {
      if (!h.reinforcement || !this.reinforceState(h).ok) continue;
      if (this.ctx.enemies().length < (this.autoConservative ? 8 : 5)) continue;
      const base = this.heroes.filter((o) => !o.reinforcement && o.alive);
      if (!base.length) continue;
      const c = { x: base.reduce((s, o) => s + o.post.x, 0) / base.length, y: base.reduce((s, o) => s + o.post.y, 0) / base.length + 30 };
      this.summon(h, c);
    }
  }
}

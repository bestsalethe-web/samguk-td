// 계책 카드(기획안 3-2): 원군 호출·화공. 화면 오른쪽 아래 카드 → 맵 클릭으로 사용
import Phaser from 'phaser';
import { sfx } from './audio';
import type { GameData, Pt, StratagemDef } from '../types';
import { PathLine, dist } from './path';
import { DamageSource, Enemy, FONT } from './entities';
import { C, CSS, FONT_TITLE } from '../ui/theme';
import type { HeroSystem } from './hero';
import { gradeOf } from './morale';

const W = 1280;
const H = 720;
const CARD_W = 132;
const CARD_H = 70;
const KEYS = ['Z', 'X', 'C'];

export interface StratagemLog {
  id: string;
  name: string;
  uses: number;
  damage: number;
  kills: number;
  /** 화공 사기 -15 성공 횟수 */
  moraleHits: number;
}

export interface StratCtx {
  scene: Phaser.Scene;
  gd: GameData;
  groundPaths: PathLine[];
  enemies(): Enemy[];
  heroSys: HeroSystem;
  /** 방어 적용 후 피해 */
  deal(src: DamageSource, e: Enemy, amount: number): void;
  moraleChange(wave: number, delta: number, reason: string): void;
  toast(msg: string, secs?: number): void;
  float(p: Pt, s: string, color: string): void;
  canAct(): boolean;
}

class StratSource implements DamageSource {
  readonly sourceKind = 'tower' as const;
  log: StratagemLog;
  constructor(id: string, name: string) {
    this.log = { id, name, uses: 0, damage: 0, kills: 0, moraleHits: 0 };
  }
}

interface Slot {
  id: string;
  def: StratagemDef;
  cd: number;
  src: StratSource;
  bg: Phaser.GameObjects.Rectangle;
  shade: Phaser.GameObjects.Rectangle;
  title: Phaser.GameObjects.Text;
  sub: Phaser.GameObjects.Text;
}

interface FireZone {
  pos: Pt;
  life: number;
  total: number;
  slot: Slot;
  hitWaves: Set<number>;
  objs: Phaser.GameObjects.GameObject[];
  core: Phaser.GameObjects.Arc;
  ring: Phaser.GameObjects.Arc;
  emitter: Phaser.GameObjects.Particles.ParticleEmitter | null;
}

export class StratagemSystem {
  slots: Slot[] = [];
  /** 사용 대기 중인 카드(맵 클릭 대기) */
  targeting: Slot | null = null;
  auto = false;
  private ctx: StratCtx;
  private zones: FireZone[] = [];
  private aim: Phaser.GameObjects.Arc;
  private aimLabel: Phaser.GameObjects.Text;

  constructor(ctx: StratCtx, ids: string[]) {
    this.ctx = ctx;
    const sc = ctx.scene;
    const usable = ids.filter((id) => ctx.gd.stratagems[id]?.implemented).slice(0, ctx.gd.stratagemSlots);
    usable.forEach((id, i) => {
      const def = ctx.gd.stratagems[id];
      const x = W - 10 - (usable.length - i) * (CARD_W + 8) + 8;
      const y = H - 10 - CARD_H;
      if (sc.textures.exists('ui_lacquer')) sc.add.tileSprite(x, y, CARD_W, CARD_H, 'ui_lacquer').setOrigin(0).setDepth(85.9);
      const bg = sc.add.rectangle(x, y, CARD_W, CARD_H, C.ink, 0.5).setOrigin(0).setStrokeStyle(2, C.gold).setDepth(86).setInteractive({ useHandCursor: true });
      const inner = sc.add.graphics().setDepth(86.5);
      inner.lineStyle(1, C.gold, 0.35).strokeRect(x + 4, y + 4, CARD_W - 8, CARD_H - 8);
      const shade = sc.add.rectangle(x, y + CARD_H, CARD_W, 0, 0x000000, 0.62).setOrigin(0, 1).setDepth(87);
      // 인장 아이콘(火 = 화공, 援 = 원군)
      const sealCol = id === 'fire' ? C.verm : C.jade;
      sc.add.rectangle(x + 14, y + 12, 24, 24, sealCol).setOrigin(0).setStrokeStyle(1, 0xf3e9d2, 0.6).setDepth(88);
      sc.add.text(x + 26, y + 24, id === 'fire' ? '火' : id === 'reinforce' ? '援' : def.name[0], { fontFamily: FONT_TITLE, fontSize: '16px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5).setDepth(88);
      const title = sc.add.text(x + 46, y + 24, def.name, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(88);
      const sub = sc.add.text(x + CARD_W / 2, y + 52, '', { fontFamily: FONT, fontSize: '12px', color: CSS.paper, align: 'center' }).setOrigin(0.5).setDepth(88);
      const slot: Slot = { id, def, cd: 0, src: new StratSource(id, def.name), bg, shade, title, sub };
      bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        this.select(slot);
      });
      this.slots.push(slot);
    });
    this.aim = sc.add.circle(0, 0, 10, 0xff7a3a, 0.12).setStrokeStyle(3, 0xffb070, 0.95).setDepth(95).setVisible(false);
    this.aimLabel = sc.add.text(0, 0, '', { fontFamily: FONT, fontSize: '14px', color: '#ffe9a8', fontStyle: 'bold', stroke: '#000', strokeThickness: 4 }).setOrigin(0.5).setDepth(95).setVisible(false);
    sc.input.on('pointermove', (p: Phaser.Input.Pointer) => this.moveAim({ x: p.worldX, y: p.worldY }));
  }

  get logs(): StratagemLog[] {
    return this.slots.map((s) => s.src.log);
  }

  /** 단축키(Z·X·C) */
  key(k: string): boolean {
    const i = KEYS.indexOf(k.toUpperCase());
    if (i < 0 || !this.slots[i]) return false;
    this.select(this.slots[i]);
    return true;
  }

  select(slot: Slot) {
    if (!this.ctx.canAct()) return;
    if (this.targeting === slot) {
      this.cancel();
      return;
    }
    if (slot.cd > 0) {
      this.ctx.toast(`${slot.def.name}: ${Math.ceil(slot.cd)}초 후 사용 가능`, 1.5);
      return;
    }
    this.targeting = slot;
    const r = slot.id === 'fire' ? slot.def.radius ?? 120 : 40;
    this.aim.setRadius(r).setFillStyle(slot.id === 'fire' ? 0xff5a1a : 0x6fbf6a, 0.14).setStrokeStyle(3, slot.id === 'fire' ? 0xffb070 : 0xbfe8a0, 0.95).setVisible(true);
    this.aimLabel.setText(slot.id === 'fire' ? '화공: 클릭한 곳에 불' : '원군: 길 위를 클릭').setVisible(true);
    this.ctx.toast(`${slot.def.name}: 맵을 클릭해 사용 (ESC·카드 다시 누르면 취소)`, 3);
  }

  cancel() {
    this.targeting = null;
    this.aim.setVisible(false);
    this.aimLabel.setVisible(false);
  }

  private moveAim(p: Pt) {
    if (!this.targeting) return;
    this.aim.setPosition(p.x, p.y);
    this.aimLabel.setPosition(p.x, p.y - this.aim.radius - 14);
  }

  /** 맵 클릭: 대기 중인 계책 사용. 처리했으면 true */
  click(p: Pt): boolean {
    const slot = this.targeting;
    if (!slot) return false;
    const ok = this.cast(slot, p);
    if (ok) this.cancel();
    return true;
  }

  /** 조기 호출 보너스: 남은 대기 1초당 계책 쿨타임 1초 감소(기획안 8-1) */
  reduceCooldowns(secs: number) {
    for (const s of this.slots) s.cd = Math.max(0, s.cd - secs);
  }

  private nearestGround(p: Pt): { pt: Pt; d: number } | null {
    let best: { pt: Pt; d: number } | null = null;
    for (const L of this.ctx.groundPaths) {
      for (let d = 0; d <= L.length; d += 8) {
        const q = L.pointAt(d);
        if (q.x < 10 || q.x > W - 10) continue;
        const dd = dist(q, p);
        if (!best || dd < best.d) best = { pt: q, d: dd };
      }
    }
    return best;
  }

  cast(slot: Slot, p: Pt): boolean {
    if (slot.cd > 0 || !this.ctx.canAct()) return false;
    if (slot.id === 'reinforce') {
      const near = this.nearestGround(p);
      const snap = slot.def.snap ?? 120;
      if (!near || near.d > snap) {
        this.ctx.toast(`원군 호출: 길에서 ${snap}px 안을 클릭하세요`, 2);
        return false;
      }
      const n = slot.def.militia ?? 3;
      const life = slot.def.duration ?? 15;
      this.ctx.heroSys.spawnMilitia(near.pt, near.pt, n, life, slot.src);
      this.reinforceFx(near.pt);
      this.ctx.float(near.pt, `의용병 ${n}명 ${life}초`, '#bfe8a0');
    } else if (slot.id === 'fire') {
      this.spawnFire(slot, p);
    } else return false;
    slot.cd = slot.def.cooldown;
    slot.src.log.uses++;
    sfx(this.ctx.scene, 'stratagem');
    return true;
  }

  // ───────── 화공 ─────────
  private spawnFire(slot: Slot, p: Pt) {
    const sc = this.ctx.scene;
    const r = slot.def.radius ?? 120;
    const total = slot.def.duration ?? 5;
    const glow = sc.textures.exists('fx_glow') ? sc.add.image(p.x, p.y, 'fx_glow').setTint(0xff6a1a).setBlendMode(Phaser.BlendModes.ADD).setScale((r * 2.4) / 64).setAlpha(0.75).setDepth(16) : null;
    const core = sc.add.circle(p.x, p.y, r, 0xd9441a, 0.3).setDepth(16);
    const ring = sc.add.circle(p.x, p.y, r).setStrokeStyle(5, 0xffb040, 1).setDepth(16);
    const objs: Phaser.GameObjects.GameObject[] = [core, ring];
    if (glow) objs.push(glow);
    let emitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
    if (sc.textures.exists('fx_spark')) {
      emitter = sc.add
        .particles(p.x, p.y, 'fx_spark', {
          emitZone: { type: 'random', source: new Phaser.Geom.Circle(0, 0, r * 0.95), quantity: 1 } as Phaser.Types.GameObjects.Particles.EmitZoneData,
          lifespan: { min: 380, max: 750 },
          speedY: { min: -110, max: -40 },
          speedX: { min: -15, max: 15 },
          scale: { start: 1.5, end: 0.2 },
          alpha: { start: 1, end: 0 },
          tint: [0xffe066, 0xff9a2a, 0xff4a1a],
          blendMode: 'ADD',
          frequency: 14,
          quantity: 2,
        })
        .setDepth(35);
      objs.push(emitter);
    }
    // 착화 순간: 크게 번쩍 + 큰 글씨
    sc.cameras.main.shake(180, 0.006);
    const boom = sc.add.circle(p.x, p.y, r, 0xffe066, 0.55).setDepth(36).setScale(0.3);
    sc.tweens.add({ targets: boom, scale: 1.15, alpha: 0, duration: 420, onComplete: () => boom.destroy() });
    const txt = sc.add
      .text(p.x, p.y - r - 8, '火攻  화공!', { fontFamily: FONT, fontSize: '34px', color: '#ffcf5a', fontStyle: 'bold', stroke: '#5a1008', strokeThickness: 8 })
      .setOrigin(0.5)
      .setDepth(140)
      .setScale(1.8);
    sc.tweens.add({ targets: txt, scale: 1, duration: 220, ease: 'Back.Out' });
    sc.tweens.add({ targets: txt, alpha: 0, y: txt.y - 24, delay: 1100, duration: 500, onComplete: () => txt.destroy() });
    this.zones.push({ pos: { ...p }, life: total, total, slot, hitWaves: new Set(), objs, core, ring, emitter });
  }

  private reinforceFx(p: Pt) {
    const sc = this.ctx.scene;
    const c = sc.add.circle(p.x, p.y, 50, 0x6fbf6a, 0.35).setStrokeStyle(4, 0xbfe8a0).setDepth(36).setScale(0.3);
    sc.tweens.add({ targets: c, scale: 1.2, alpha: 0, duration: 500, onComplete: () => c.destroy() });
    const t = sc.add.text(p.x, p.y - 46, '원군 호출!', { fontFamily: FONT, fontSize: '24px', color: '#d8f5b8', fontStyle: 'bold', stroke: '#1f3b1c', strokeThickness: 6 }).setOrigin(0.5).setDepth(140);
    sc.tweens.add({ targets: t, alpha: 0, y: t.y - 20, delay: 900, duration: 400, onComplete: () => t.destroy() });
  }

  // ───────── 루프 ─────────
  tick(dt: number) {
    for (const s of this.slots) if (s.cd > 0) s.cd = Math.max(0, s.cd - dt);
    for (const z of this.zones) {
      z.life -= dt;
      const def = z.slot.def;
      const r = def.radius ?? 120;
      const inside = this.ctx.enemies().filter((e) => e.alive && !e.done && !e.flying && dist(e.pos, z.pos) <= r);
      // 사기: 사기 저항 있는 적이 동시에 n명 이상 → 웨이브별 1번 -15
      const counted = inside.filter((e) => gradeOf(e) !== '면역');
      if (counted.length >= (def.moraleMinHits ?? 5)) {
        for (const w of new Set(counted.map((e) => e.wave))) {
          if (z.hitWaves.has(w)) continue;
          z.hitWaves.add(w);
          z.slot.src.log.moraleHits++;
          this.ctx.moraleChange(w, -(def.moraleLoss ?? 15), '화공');
          this.ctx.float({ x: z.pos.x, y: z.pos.y - 20 }, `화공 성공 · 사기 -${def.moraleLoss ?? 15}`, '#ffcf5a');
        }
      }
      for (const e of inside) this.ctx.deal(z.slot.src, e, (def.dps ?? 40) * dt);
      const k = Math.max(0, z.life / z.total);
      z.core.setAlpha(0.22 + 0.12 * Math.sin(z.life * 18) * k + 0.1 * k);
      z.ring.setAlpha(0.4 + 0.6 * k);
      if (z.life <= 1 && z.emitter) z.emitter.stop();
    }
    if (this.zones.some((z) => z.life <= 0)) {
      for (const z of this.zones) {
        if (z.life > 0) continue;
        for (const o of z.objs) {
          const f = o as Phaser.GameObjects.GameObject & { alpha?: number };
          if (typeof f.alpha === 'number') this.ctx.scene.tweens.add({ targets: o, alpha: 0, duration: 300, onComplete: () => o.destroy() });
          else o.destroy();
        }
      }
      this.zones = this.zones.filter((z) => z.life > 0);
    }
    if (this.auto) this.autoCast();
  }

  /** 카드 표시 갱신(렌더 프레임마다) */
  refresh() {
    this.slots.forEach((s, i) => {
      const ready = s.cd <= 0;
      const k = ready ? 0 : s.cd / s.def.cooldown;
      s.shade.height = CARD_H * k;
      const sel = this.targeting === s;
      s.bg.setStrokeStyle(sel ? 3 : 2, sel ? 0xfff4d0 : ready ? C.goldHi : 0x5a4a32);
      s.bg.setFillStyle(ready ? (s.id === 'fire' ? 0x6a1f14 : 0x2a4a26) : C.ink, ready ? 0.72 : 0.5);
      s.sub.setText(sel ? '맵 클릭 (ESC 취소)' : ready ? `준비 (${KEYS[i]})` : `${Math.ceil(s.cd)}초`);
    });
  }

  // ───────── 자동 사용(테스트·자동 플레이) ─────────
  private autoCast() {
    if (!this.ctx.canAct()) return;
    const ground = this.ctx.enemies().filter((e) => e.alive && !e.done && !e.flying && !e.fleeing && e.pos.x > 20 && e.pos.x < W - 20);
    if (!ground.length) return;
    for (const s of this.slots) {
      if (s.cd > 0) continue;
      if (s.id === 'fire') {
        const r = (s.def.radius ?? 120) * 0.8;
        let best: { at: Pt; n: number } | null = null;
        for (const e of ground) {
          const at = e.blocked ? e.pos : e.path.pointAt(Math.min(e.path.length, e.d + e.moveSpeed * 0.8));
          const n = ground.filter((o) => dist(o.pos, at) <= r).length;
          if (!best || n > best.n) best = { at, n };
        }
        if (best && best.n >= 6) this.cast(s, best.at);
      } else if (s.id === 'reinforce') {
        // 본진에 가장 가까운 적 무리 앞에
        const lead = [...ground].sort((a, b) => a.path.length - a.d - (b.path.length - b.d))[0];
        const n = ground.filter((o) => dist(o.pos, lead.pos) <= 100).length;
        if (n >= 3 && lead.d > lead.path.length * 0.35) this.cast(s, lead.path.pointAt(Math.min(lead.path.length - 20, lead.d + 50)));
      }
    }
  }
}

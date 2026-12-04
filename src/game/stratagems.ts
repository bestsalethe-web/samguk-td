// 계책 카드(기획안 3-2): 원군 호출·화공. 화면 오른쪽 아래 카드 → 맵 클릭으로 사용
import Phaser from 'phaser';
import { sfx } from './audio';
import type { GameData, Pt, StratagemDef } from '../types';
import { PathLine, dist } from './path';
import { DamageSource, Enemy, FONT } from './entities';
import { C, CSS, FONT_TITLE, fitText } from '../ui/theme';
import type { HeroSystem } from './hero';
import { gradeOf } from './morale';
import { itemIcon } from '../ui/itemIcons';
import { FireLook, ensureStratTextures, fireField, fireVolley, reinforceArrive, sealStamp } from './stratFx';
import { tl } from '../i18n';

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
  /** 원군 의용병 추가(유비 주전기) */
  militiaAdd?: number;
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
  x: number;
  y: number;
  wasReady: boolean;
}

interface FireZone {
  pos: Pt;
  life: number;
  total: number;
  slot: Slot;
  hitWaves: Set<number>;
  /** 불화살이 떨어진 뒤 생김 */
  look: FireLook | null;
  dying: boolean;
  burnT: number;
}

interface Banner {
  life: number;
  total: number;
  fx: { tick(k: number): void; end(): void };
}

export class StratagemSystem {
  slots: Slot[] = [];
  /** 사용 대기 중인 카드(맵 클릭 대기) */
  targeting: Slot | null = null;
  auto = false;
  private ctx: StratCtx;
  private zones: FireZone[] = [];
  private banners: Banner[] = [];
  private t = 0;
  private aim: Phaser.GameObjects.Arc;
  private aimSnap: Phaser.GameObjects.Container;
  private aimSpin: Phaser.GameObjects.Graphics;
  private aimLabel: Phaser.GameObjects.Text;

  constructor(ctx: StratCtx, ids: string[]) {
    this.ctx = ctx;
    const sc = ctx.scene;
    ensureStratTextures(sc);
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
      // 계책 그림(없으면 한자 인장)
      if (!itemIcon(sc, x + 26, y + 24, `strat_${id}`, 34, { depth: 88 })) {
        sc.add.rectangle(x + 14, y + 12, 24, 24, sealCol).setOrigin(0).setStrokeStyle(1, 0xf3e9d2, 0.6).setDepth(88);
        sc.add.text(x + 26, y + 24, id === 'fire' ? '火' : id === 'reinforce' ? '援' : def.name[0], { fontFamily: FONT_TITLE, fontSize: '16px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5).setDepth(88);
      }
      const title = fitText(sc.add.text(x + 46, y + 24, def.name, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(88), CARD_W - 54);
      const sub = sc.add.text(x + CARD_W / 2, y + 52, '', { fontFamily: FONT, fontSize: '12px', color: CSS.paper, align: 'center' }).setOrigin(0.5).setDepth(88);
      const slot: Slot = { id, def, cd: 0, src: new StratSource(id, def.name), bg, shade, title, sub, x, y, wasReady: true };
      bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        this.select(slot);
      });
      this.slots.push(slot);
    });
    this.aim = sc.add.circle(0, 0, 10, 0xff7a3a, 0.12).setStrokeStyle(3, 0xffb070, 0.95).setDepth(95).setVisible(false);
    this.aimLabel = sc.add.text(0, 0, '', { fontFamily: FONT, fontSize: '14px', color: '#ffe9a8', fontStyle: 'bold', stroke: '#000', strokeThickness: 4 }).setOrigin(0.5).setDepth(95).setVisible(false);
    // 조준: 화공 = 회전하는 점선 테, 원군 = 길에 붙는 지점 표시
    this.aimSpin = sc.add.graphics().setDepth(95).setVisible(false);
    this.aimSnap = sc.add.container(0, 0).setDepth(95).setVisible(false);
    this.aimSnap.add([
      sc.add.ellipse(0, 0, 44, 18, 0x6fbf6a, 0.25).setStrokeStyle(2, 0xbfe8a0, 0.95),
      sc.add.rectangle(10, -20, 2, 34, 0x3a2a1c),
      sc.add.rectangle(11, -36, 14, 12, 0x3f6e45).setOrigin(0, 0.5).setStrokeStyle(1, 0xe8c872),
    ]);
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
      this.ctx.toast(tl('{0}: {1}초 후 사용 가능', [slot.def.name, Math.ceil(slot.cd)]), 1.5);
      return;
    }
    this.targeting = slot;
    const r = slot.id === 'fire' ? slot.def.radius ?? 120 : 40;
    this.aim.setRadius(r).setFillStyle(slot.id === 'fire' ? 0xff5a1a : 0x6fbf6a, 0.14).setStrokeStyle(3, slot.id === 'fire' ? 0xffb070 : 0xbfe8a0, 0.95).setVisible(true);
    this.aimSpin.setVisible(slot.id === 'fire');
    const ap = this.ctx.scene.input.activePointer;
    this.moveAim({ x: ap.worldX, y: ap.worldY });
    this.aimLabel.setText(slot.id === 'fire' ? tl('화공: 클릭한 곳에 불') : tl('원군: 길 위를 클릭')).setVisible(true);
    this.ctx.toast(tl('{0}: 맵을 클릭해 사용 (ESC·카드 다시 누르면 취소)', [slot.def.name]), 3);
  }

  cancel() {
    this.targeting = null;
    this.aim.setVisible(false);
    this.aimLabel.setVisible(false);
    this.aimSpin.setVisible(false);
    this.aimSnap.setVisible(false);
  }

  private moveAim(p: Pt) {
    if (!this.targeting) return;
    this.aim.setPosition(p.x, p.y);
    this.aimLabel.setPosition(p.x, p.y - this.aim.radius - 14);
    this.aimSpin.setPosition(p.x, p.y);
    if (this.targeting.id === 'reinforce') {
      const near = this.nearestGround(p);
      const ok = !!near && near.d <= (this.targeting.def.snap ?? 120);
      this.aimSnap.setVisible(ok);
      if (ok && near) this.aimSnap.setPosition(near.pt.x, near.pt.y);
      this.aim.setStrokeStyle(3, ok ? 0xbfe8a0 : 0xe0604f, 0.95);
    }
  }

  /** 조준 점선 테 회전(렌더 프레임마다) */
  private drawAimSpin() {
    if (!this.aimSpin.visible) return;
    const g = this.aimSpin;
    const r = this.aim.radius;
    g.clear();
    g.lineStyle(2, 0xffe0a0, 0.9);
    const n = 18;
    const off = (this.ctx.scene.time.now / 1400) % (Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a0 = off + (i / n) * Math.PI * 2;
      g.beginPath();
      g.arc(0, 0, r + 6, a0, a0 + (Math.PI * 2) / n / 2);
      g.strokePath();
    }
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
        this.ctx.toast(tl('원군 호출: 길에서 {0}px 안을 클릭하세요', [snap]), 2);
        return false;
      }
      const n = (slot.def.militia ?? 3) + (this.ctx.militiaAdd ?? 0);
      const life = slot.def.duration ?? 15;
      this.ctx.heroSys.spawnMilitia(near.pt, near.pt, n, life, slot.src);
      this.reinforceFx(near.pt, n, life);
      this.ctx.float({ x: near.pt.x, y: near.pt.y + 30 }, tl('의용병 {0}명 {1}초', [n, life]), '#bfe8a0');
    } else if (slot.id === 'fire') {
      this.spawnFire(slot, p);
    } else return false;
    slot.cd = slot.def.cooldown;
    slot.wasReady = false;
    slot.src.log.uses++;
    sfx(this.ctx.scene, 'stratagem');
    this.cardFlash(slot);
    return true;
  }

  // ───────── 화공 ─────────
  private spawnFire(slot: Slot, p: Pt) {
    const sc = this.ctx.scene;
    const r = slot.def.radius ?? 120;
    const total = slot.def.duration ?? 5;
    const z: FireZone = { pos: { ...p }, life: total, total, slot, hitWaves: new Set(), look: null, dying: false, burnT: 0 };
    sealStamp(sc, p.x, Math.max(70, p.y - r * 0.65 - 40), '火', tl('화공'), 0xb23a2e, 0xff8a3a);
    // 불화살 일제 사격 → 착화. 피해 판정은 시전 즉시(기존과 같음), 그림만 0.4초 뒤 불이 붙음
    fireVolley(sc, p, r, () => {
      if (z.life <= 0) return;
      z.look = fireField(sc, p, r);
      if (z.dying) z.look.dying();
    });
    this.zones.push(z);
  }

  private reinforceFx(p: Pt, n: number, life: number) {
    const sc = this.ctx.scene;
    sealStamp(sc, p.x, Math.max(70, p.y - 96), '援', tl('원군 호출'), 0x3f6e45, 0xbfe8a0);
    const posts: Pt[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      posts.push({ x: p.x + Math.cos(a) * 22, y: p.y + Math.sin(a) * 14 });
    }
    this.banners.push({ life, total: life, fx: reinforceArrive(sc, p, posts) });
  }

  /** 카드 사용 순간: 테두리 번쩍 + 위로 퍼지는 빛 */
  private cardFlash(slot: Slot) {
    const sc = this.ctx.scene;
    const f = sc.add.rectangle(slot.x, slot.y, CARD_W, CARD_H, 0xfff1c8, 0.55).setOrigin(0).setDepth(89).setBlendMode(Phaser.BlendModes.ADD);
    sc.tweens.add({ targets: f, alpha: 0, duration: 380, onComplete: () => f.destroy() });
  }

  /** 쿨타임 끝: 금빛 띠가 카드를 훑고 지나감 */
  private cardReady(slot: Slot) {
    const sc = this.ctx.scene;
    const glint = sc.add.rectangle(slot.x - 20, slot.y + CARD_H / 2, 18, CARD_H + 10, 0xfff1c8, 0.5).setAngle(14).setDepth(89).setBlendMode(Phaser.BlendModes.ADD);
    const mask = sc.make.graphics({ x: 0, y: 0 }, false).fillRect(slot.x, slot.y, CARD_W, CARD_H);
    glint.setMask(mask.createGeometryMask());
    sc.tweens.add({ targets: glint, x: slot.x + CARD_W + 20, duration: 520, ease: 'Sine.InOut', onComplete: () => { glint.destroy(); mask.destroy(); } });
    sc.tweens.add({ targets: slot.title, scale: 1.12, duration: 140, yoyo: true });
  }

  // ───────── 루프 ─────────
  tick(dt: number) {
    this.t += dt;
    for (const s of this.slots) if (s.cd > 0) s.cd = Math.max(0, s.cd - dt);
    for (const b of this.banners) {
      b.life -= dt;
      b.fx.tick(b.life / b.total);
      if (b.life <= 0) b.fx.end();
    }
    this.banners = this.banners.filter((b) => b.life > 0);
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
          this.ctx.moraleChange(w, -(def.moraleLoss ?? 15), tl('화공'));
          this.ctx.float({ x: z.pos.x, y: z.pos.y - 20 }, tl('화공 성공 · 사기 -{0}', [def.moraleLoss ?? 15]), '#ffcf5a');
        }
      }
      for (const e of inside) this.ctx.deal(z.slot.src, e, (def.dps ?? 40) * dt);
      const k = Math.max(0, z.life / z.total);
      z.burnT -= dt;
      if (z.look) {
        z.look.update(k, this.t);
        if (z.burnT <= 0) for (const e of inside) z.look.burn(e.pos);
      }
      if (z.burnT <= 0) z.burnT = 0.12;
      if (z.life <= 1 && !z.dying) {
        z.dying = true;
        z.look?.dying();
      }
    }
    if (this.zones.some((z) => z.life <= 0)) {
      for (const z of this.zones) {
        if (z.life > 0) continue;
        z.look?.end();
      }
      this.zones = this.zones.filter((z) => z.life > 0);
    }
    if (this.auto) this.autoCast();
  }

  /** 카드 표시 갱신(렌더 프레임마다) */
  refresh() {
    this.drawAimSpin();
    this.slots.forEach((s, i) => {
      const ready = s.cd <= 0;
      if (ready && !s.wasReady) this.cardReady(s);
      s.wasReady = ready;
      const k = ready ? 0 : s.cd / s.def.cooldown;
      s.shade.height = CARD_H * k;
      const sel = this.targeting === s;
      s.bg.setStrokeStyle(sel ? 3 : 2, sel ? 0xfff4d0 : ready ? C.goldHi : 0x5a4a32);
      s.bg.setFillStyle(ready ? (s.id === 'fire' ? 0x6a1f14 : 0x2a4a26) : C.ink, ready ? 0.72 : 0.5);
      s.sub.setText(sel ? tl('맵 클릭 (ESC 취소)') : ready ? tl('준비 ({0})', [KEYS[i]]) : tl('{0}초', [Math.ceil(s.cd)]));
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

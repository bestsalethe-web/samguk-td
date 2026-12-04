// 장각 보스 스킬(기획안 6-1): ① 부적 망령 소환 ② 천공장군 낙뢰(타워 정지) ③ 황천당립(HP 30% 이하 전 적 회복)
import Phaser from 'phaser';
import type { Pt } from '../types';
import type { Enemy, Tower } from './entities';
import { FONT } from './entities';
import { tl } from '../i18n';

export interface BossLog {
  name: string;
  summons: number;
  summoned: number;
  lightnings: number;
  stunnedTowerSecs: number;
  rallyHealed: number;
  rallyUsed: boolean;
}

export interface BossCtx {
  scene: Phaser.Scene;
  enemies(): Enemy[];
  towers(): (Tower | null)[];
  /** 보스 위치에서 같은 경로를 따라 소환 */
  summonAt(key: string, boss: Enemy): Enemy | null;
  float(p: Pt, s: string, color: string): void;
  toast(msg: string, secs?: number): void;
}

interface BossState {
  e: Enemy;
  summonT: number;
  lightT: number;
  rallied: boolean;
  log: BossLog;
}

interface Stun {
  t: Tower;
  left: number;
  overlay: Phaser.GameObjects.Container;
  text: Phaser.GameObjects.Text;
}

export class BossSystem {
  logs: BossLog[] = [];
  private bosses: BossState[] = [];
  private stuns: Stun[] = [];
  constructor(private ctx: BossCtx) {}

  add(e: Enemy) {
    const sk = e.def.bossSkills;
    if (!sk) return;
    const log: BossLog = { name: e.def.name, summons: 0, summoned: 0, lightnings: 0, stunnedTowerSecs: 0, rallyHealed: 0, rallyUsed: false };
    this.logs.push(log);
    this.bosses.push({ e, summonT: sk.summon?.first ?? sk.summon?.every ?? 0, lightT: sk.lightning?.first ?? sk.lightning?.every ?? 0, rallied: false, log });
  }

  tick(dt: number) {
    for (const b of this.bosses) {
      const e = b.e;
      if (!e.alive || e.done) continue;
      const sk = e.def.bossSkills!;
      const onMap = e.pos.x > 0 && e.pos.x < 1280;
      if (sk.summon && onMap) {
        b.summonT -= dt;
        if (b.summonT <= 0) {
          b.summonT += sk.summon.every;
          this.summon(b, sk.summon.enemy, sk.summon.count);
        }
      }
      if (sk.lightning && onMap) {
        b.lightT -= dt;
        if (b.lightT <= 0) {
          b.lightT += sk.lightning.every;
          this.lightning(b, sk.lightning.stun);
        }
      }
      if (sk.rally && !b.rallied && e.hp / e.maxHp <= sk.rally.hpBelow) {
        b.rallied = true;
        this.rally(b, sk.rally.healPct);
      }
    }
    // 타워 정지 해제
    for (const s of this.stuns) {
      s.left -= dt;
      s.t.stunT = Math.max(0, s.left);
      s.text.setText(tl('낙뢰 정지 {0}초', [Math.ceil(Math.max(0, s.left))]));
      if (s.left <= 0) {
        s.overlay.destroy();
        s.t.gfx.setAlpha(1);
      }
    }
    this.stuns = this.stuns.filter((s) => s.left > 0);
  }

  private shout(e: Enemy, msg: string, color: string) {
    const sc = this.ctx.scene;
    const t = sc.add
      .text(Phaser.Math.Clamp(e.pos.x, 160, 1120), Math.max(e.pos.y - 70, 90), msg, { fontFamily: FONT, fontSize: '30px', color, fontStyle: 'bold', stroke: '#1a0a0a', strokeThickness: 8 })
      .setOrigin(0.5)
      .setDepth(140)
      .setScale(1.7);
    sc.tweens.add({ targets: t, scale: 1, duration: 220, ease: 'Back.Out' });
    sc.tweens.add({ targets: t, alpha: 0, y: t.y - 26, delay: 1300, duration: 500, onComplete: () => t.destroy() });
  }

  private summon(b: BossState, key: string, n: number) {
    const sc = this.ctx.scene;
    let made = 0;
    for (let k = 0; k < n; k++) {
      const g = this.ctx.summonAt(key, b.e);
      if (!g) continue;
      made++;
      // 소환 직후 앞뒤로 흩어지게
      g.d = Math.max(0, b.e.d - 30 + k * 20);
      g.pos = g.path.pointAt(g.d);
      g.sync();
    }
    b.log.summons++;
    b.log.summoned += made;
    const p = b.e.pos;
    const ring = sc.add.circle(p.x, p.y, 70, 0x9fd8f0, 0.25).setStrokeStyle(4, 0xd8f4ff).setDepth(36).setScale(0.3);
    sc.tweens.add({ targets: ring, scale: 1.3, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
    this.shout(b.e, tl('부적 망령 소환!'), '#bfe8ff');
  }

  /** 낙뢰: 가장 강한 타워(단계 → 누적 피해 순, 정지 중 제외) 1기 정지 */
  private lightning(b: BossState, secs: number) {
    const cands = this.ctx.towers().filter((t): t is Tower => !!t && t.stunT <= 0);
    if (!cands.length) return;
    cands.sort((x, y) => y.def.tier - x.def.tier || y.log.damage - x.log.damage);
    const t = cands[0];
    t.stunT = secs;
    b.log.lightnings++;
    b.log.stunnedTowerSecs += secs;
    const sc = this.ctx.scene;
    // 번개: 화면 위에서 타워까지 지그재그
    const g = sc.add.graphics().setDepth(138);
    const pts: Pt[] = [{ x: t.pos.x + 40, y: 0 }];
    let y = 0;
    while (y < t.pos.y - 30) {
      y += 40 + Math.random() * 30;
      pts.push({ x: t.pos.x + (Math.random() - 0.5) * 60, y: Math.min(y, t.pos.y) });
    }
    pts.push({ ...t.pos });
    for (const [w, c, a] of [
      [14, 0x9fb8ff, 0.35],
      [6, 0xe8f0ff, 1],
    ] as [number, number, number][]) {
      g.lineStyle(w, c, a);
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
      g.strokePath();
    }
    sc.tweens.add({ targets: g, alpha: 0, duration: 450, delay: 120, onComplete: () => g.destroy() });
    sc.cameras.main.flash(160, 200, 210, 255);
    sc.cameras.main.shake(200, 0.006);
    t.gfx.setAlpha(0.45);
    const box = sc.add.rectangle(0, 0, 58, 58, 0x20283a, 0.55).setStrokeStyle(3, 0x9fb8ff);
    const text = sc.add.text(0, 40, '', { fontFamily: FONT, fontSize: '13px', color: '#dfe8ff', fontStyle: 'bold', backgroundColor: '#1a2240e0', padding: { x: 4, y: 2 } }).setOrigin(0.5);
    const bolt = sc.add.text(0, 0, '⚡', { fontFamily: FONT, fontSize: '26px' }).setOrigin(0.5);
    const overlay = sc.add.container(t.pos.x, t.pos.y, [box, bolt, text]).setDepth(30);
    sc.tweens.add({ targets: bolt, alpha: { from: 1, to: 0.3 }, duration: 300, yoyo: true, repeat: -1 });
    this.stuns.push({ t, left: secs, overlay, text });
    this.shout(b.e, tl('천공장군 낙뢰!'), '#cfdcff');
    this.ctx.toast(tl('장각 낙뢰: {0} {1}초 정지', [t.def.name, secs]), 2.5);
  }

  /** 타워가 판매되면 정지 표시 정리 */
  dropTower(t: Tower) {
    for (const s of this.stuns) if (s.t === t) {
      s.overlay.destroy();
      s.left = 0;
    }
    this.stuns = this.stuns.filter((s) => s.left > 0);
  }

  private rally(b: BossState, pct: number) {
    let healed = 0;
    const sc = this.ctx.scene;
    for (const e of this.ctx.enemies()) {
      if (!e.alive || e.done) continue;
      const before = e.hp;
      e.heal(e.maxHp * pct);
      healed += e.hp - before;
      const c = sc.add.circle(e.pos.x, e.pos.y, 16, 0xf2d27a, 0.5).setDepth(36);
      sc.tweens.add({ targets: c, scale: 2, alpha: 0, duration: 500, onComplete: () => c.destroy() });
    }
    b.log.rallyUsed = true;
    b.log.rallyHealed = Math.round(healed);
    sc.cameras.main.flash(300, 240, 210, 90);
    this.shout(b.e, tl('황천당립! 황건 전군 회복'), '#ffe066');
    this.ctx.toast(tl('장각 「황천당립」: 맵의 모든 적 체력 {0}% 회복', [Math.round(pct * 100)]), 3);
  }
}

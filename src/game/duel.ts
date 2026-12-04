// 일기토(기획안 3-6): 적장 등장 → 깃발 8초 → 영웅 지목 → 링 타이밍 3~4합 → 결과
import Phaser from 'phaser';
import type { DuelRules } from '../types';
import type { Enemy } from './entities';
import { FONT } from './entities';
import type { Hero } from './hero';
import { DuelOutcome, DuelParams, duelParams, judgeTap, outcomeOf } from './duelRules';
import { LeaderIntro, reportBody } from './report';

/** 목적격 조사(을/를) */
function objJosa(word: string): string {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '을' : '를';
}

export interface DuelOffer {
  enemy: Enemy;
  left: number; // 남은 신청 시간(게임 초). 영웅과 마주친 뒤부터 줄어듦
  armed: boolean; // 영웅 근처 도달 여부
  label: Phaser.GameObjects.Text;
  flag: Phaser.GameObjects.Container;
  bar: Phaser.GameObjects.Rectangle;
}

export interface DuelResult {
  enemy: Enemy;
  hero: Hero;
  outcome: DuelOutcome;
  auto: boolean;
  score: number | null;
  params: DuelParams;
  judges: number[];
}

export interface DuelCtx {
  scene: Phaser.Scene;
  rules: DuelRules;
  heroes(): Hero[];
  onResult(r: DuelResult): void;
  toast(msg: string, secs?: number): void;
}

const W = 1280;
const H = 720;
const CX = 640;
const CY = 420;
const TARGET_R = 44;
const RING_R0 = 230;
const JUDGE_TXT = ['미스', '굿', '퍼펙트!'];
const JUDGE_CSS = ['#9a9a9a', '#9fe0ff', '#ffe066'];

type Phase = 'pick' | 'ready' | 'ring' | 'judged' | 'final' | 'auto';

interface Session {
  offer: DuelOffer;
  hero: Hero | null;
  params: DuelParams | null;
  auto: boolean;
  phase: Phase;
  phaseT: number; // ms
  round: number;
  score: number;
  judges: number[];
  ringStart: number; // performance.now()
  pickLeft: number; // ms
  outcome: DuelOutcome | null;
  ui: Phaser.GameObjects.Container;
  dyn: Phaser.GameObjects.Container | null;
  ring: Phaser.GameObjects.Arc | null;
  roundText: Phaser.GameObjects.Text | null;
  scoreText: Phaser.GameObjects.Text | null;
  timerText: Phaser.GameObjects.Text | null;
}

export class DuelSystem {
  offers: DuelOffer[] = [];
  left: number;
  results: DuelResult[] = [];
  private ctx: DuelCtx;
  private s: Session | null = null;

  constructor(ctx: DuelCtx, count: number) {
    this.ctx = ctx;
    this.left = count;
  }

  get r() {
    return this.ctx.rules;
  }

  /** 결투 화면이 떠 있는 동안 본 전투 일시정지 */
  get busy(): boolean {
    return this.s != null;
  }

  canOffer(e: Enemy): boolean {
    return this.left > 0 && e.def.kind === '적장' && e.def.power != null;
  }

  /** 출전 가능 영웅(살아 있고 맵에 있음) */
  candidates(): Hero[] {
    return this.ctx.heroes().filter((h) => h.present && h.alive && !h.benched);
  }

  offer(e: Enemy) {
    if (!this.canOffer(e)) return;
    const sc = this.ctx.scene;
    const bg = sc.add.rectangle(0, 0, 112, 34, 0x8a1f1a).setStrokeStyle(3, 0xffe066);
    const pole = sc.add.rectangle(-58, 14, 4, 54, 0xe8d8a8);
    const t = sc.add.text(0, -2, '⚔ 일기토 가능', { fontFamily: FONT, fontSize: '15px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5);
    const barBg = sc.add.rectangle(0, 14, 104, 4, 0x000000, 0.6);
    const bar = sc.add.rectangle(-52, 14, 104, 4, 0xffe066).setOrigin(0, 0.5);
    const flag = sc.add.container(Phaser.Math.Clamp(e.pos.x, 70, W - 260), Math.max(e.pos.y - 62, 70), [pole, bg, t, barBg, bar]).setDepth(70).setSize(112, 34).setInteractive({ useHandCursor: true });
    sc.tweens.add({ targets: flag, scale: { from: 1, to: 1.12 }, duration: 380, yoyo: true, repeat: -1 });
    const off: DuelOffer = { enemy: e, left: this.r.offerSecs, armed: false, label: t, flag, bar };
    flag.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.open(off);
    });
    this.offers.push(off);
    this.ctx.toast(`적장 ${e.def.name}(무력 ${e.def.power}) 등장 · 머리 위 깃발(또는 D키)로 일기토 신청. 영웅과 마주치면 ${this.r.offerSecs}초 안에 신청`, 4);
  }

  private dropOffer(o: DuelOffer) {
    o.flag.destroy();
    this.offers = this.offers.filter((x) => x !== o);
  }

  /** 게임 시간 진행(본 전투 중에만) */
  tick(dt: number) {
    for (const o of [...this.offers]) {
      const e = o.enemy;
      if (!o.armed) {
        // 신청 마감 8초는 적장이 영웅 근처(armRange)에 들어온 순간부터 셈
        const near = this.candidates().find((h) => Math.hypot(h.pos.x - e.pos.x, h.pos.y - e.pos.y) <= this.r.armRange);
        if (near) {
          o.armed = true;
          o.label.setText('⚔ 일기토 신청');
          this.ctx.toast(`적장 ${e.def.name}이(가) ${near.name}와(과) 마주쳤습니다 · 깃발(D키)로 일기토 ${this.r.offerSecs}초`, 4);
        }
      } else o.left -= dt;
      if (o.left <= 0 || !e.alive || e.done || e.fleeing || this.left <= 0) {
        this.dropOffer(o);
        continue;
      }
      o.flag.setPosition(Phaser.Math.Clamp(e.pos.x, 70, W - 260), Math.max(e.pos.y - 62, 70));
      o.bar.width = 104 * (o.left / this.r.offerSecs);
    }
  }

  /** D키: 가장 먼저 뜬 신청 열기 */
  openFirst() {
    if (this.offers[0]) this.open(this.offers[0]);
  }

  // ───────── 영웅 지목 ─────────
  /** intro가 있으면 적정 보고(적장 카드)와 한 화면: 정보 + 영웅 지목, 자동 지목 타이머 없음 */
  open(o: DuelOffer, intro?: LeaderIntro) {
    if (this.s) return;
    const heroes = this.candidates();
    if (!heroes.length) {
      this.ctx.toast('일기토에 나갈 영웅이 없습니다(전사·이탈)', 2);
      return;
    }
    const sc = this.ctx.scene;
    const e = o.enemy;
    const ui = sc.add.container(0, 0).setDepth(200);
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    ui.add(dim);
    const pw = intro ? 780 : 700;
    const body = intro ? reportBody(sc, intro.key, intro.def, 0, 0, pw, intro.extra) : null;
    const top = body ? 52 + body.h : 0;
    const ph = 130 + top + heroes.length * 74;
    const px = W / 2 - pw / 2;
    const py = Math.max(8, H / 2 - ph / 2);
    ui.add(sc.add.rectangle(px, py, pw, ph, 0x15171a, 0.97).setOrigin(0).setStrokeStyle(3, 0xffe066));
    if (body) {
      ui.add(sc.add.rectangle(px, py, pw, 44, 0x5a1410).setOrigin(0));
      ui.add(sc.add.text(px + 18, py + 22, '敵情報告 · 적정 보고 — 적장 출현', { fontFamily: FONT, fontSize: '19px', color: '#ffe9a8', fontStyle: 'bold' }).setOrigin(0, 0.5));
      ui.add(sc.add.text(px + pw - 18, py + 22, '도감 등록됨', { fontFamily: FONT, fontSize: '13px', color: '#cfc2a0' }).setOrigin(1, 0.5));
      ui.add(sc.add.container(px + 10, py + 52, body.objs));
      ui.add(sc.add.rectangle(px + 20, py + top + 4, pw - 40, 2, 0xffe066, 0.5).setOrigin(0));
    }
    ui.add(sc.add.text(W / 2, py + top + 26, `⚔ 일기토 신청 · 적장 ${e.def.name} (무력 ${e.def.power}) · 남은 횟수 ${this.left}`, { fontFamily: FONT, fontSize: '22px', color: '#ffe066', fontStyle: 'bold' }).setOrigin(0.5));
    heroes.forEach((h, i) => {
      const p = duelParams(h.def.might, e.def.power ?? 0, this.r);
      const y = py + top + 56 + i * 74;
      ui.add(sc.add.rectangle(px + 14, y, pw - 28, 64, 0x23272d).setOrigin(0));
      ui.add(sc.add.text(px + 28, y + 8, `${h.name}  무력 ${h.def.might}`, { fontFamily: FONT, fontSize: '19px', color: '#f2efe6', fontStyle: 'bold' }));
      ui.add(
        sc.add.text(px + 28, y + 36, `무력차 ${p.rawDiff >= 0 ? '+' : ''}${p.rawDiff} → 보정 ${p.diff >= 0 ? '+' : ''}${p.diff} · ${p.rounds}합 목표 ${p.target}점 · 퍼펙트창 ${Math.round(p.perfectMs)}ms`, {
          fontFamily: FONT,
          fontSize: '13px',
          color: '#bdb8a8',
        }),
      );
      const btn = (bx: number, label: string, color: number, cb: () => void) => {
        const b = sc.add.rectangle(bx, y + 32, 112, 44, color).setStrokeStyle(2, 0xf2efe6, 0.7).setInteractive({ useHandCursor: true });
        b.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
          ev.stopPropagation();
          cb();
        });
        ui.add(b);
        ui.add(sc.add.text(bx, y + 32, label, { fontFamily: FONT, fontSize: '14px', color: '#ffffff', align: 'center', fontStyle: 'bold' }).setOrigin(0.5));
      };
      btn(px + pw - 210, '결투\n(타이밍)', 0x8a1f1a, () => this.begin(h, false));
      btn(px + pw - 86, `자동 결투\n승률 ${Math.round(p.autoWin * 100)}%`, 0x3a4a5a, () => this.begin(h, true));
    });
    const timer = sc.add.text(px + 20, py + ph - 30, '', { fontFamily: FONT, fontSize: '13px', color: '#8f8a7c' });
    ui.add(timer);
    const cancel = sc.add.text(px + pw - 20, py + ph - 22, intro ? `나중에 (깃발·D키로 신청, 영웅과 마주친 뒤 ${this.r.offerSecs}초)` : '취소(일반 전투)', { fontFamily: FONT, fontSize: '14px', color: '#f2efe6', backgroundColor: '#2c3036', padding: { x: 10, y: 5 } }).setOrigin(1, 0.5).setInteractive({ useHandCursor: true });
    cancel.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.close();
    });
    ui.add(cancel);
    this.s = {
      offer: o,
      hero: null,
      params: null,
      auto: false,
      phase: 'pick',
      phaseT: 0,
      round: 0,
      score: 0,
      judges: [],
      ringStart: 0,
      pickLeft: intro ? Infinity : this.r.pickSecs * 1000,
      outcome: null,
      ui,
      dyn: null,
      ring: null,
      roundText: null,
      scoreText: null,
      timerText: timer,
    };
  }

  private close() {
    this.s?.ui.destroy();
    this.s = null;
  }

  // ───────── 결투 화면 ─────────
  private begin(h: Hero, auto: boolean) {
    const s = this.s;
    if (!s) return;
    const e = s.offer.enemy;
    this.dropOffer(s.offer);
    this.left--;
    s.ui.destroy();
    const sc = this.ctx.scene;
    const p = duelParams(h.def.might, e.def.power ?? 0, this.r);
    const ui = sc.add.container(0, 0).setDepth(200);
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, 0x050505, 0.82).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.tap();
    });
    ui.add(dim);
    ui.add(sc.add.text(W / 2, 92, '一騎討  일기토', { fontFamily: FONT, fontSize: '46px', color: '#ffe066', fontStyle: 'bold', stroke: '#5a1010', strokeThickness: 8 }).setOrigin(0.5));
    const heroColor = typeof h.def.color === 'number' ? h.def.color : parseInt(String(h.def.color).replace('#', ''), 16);
    const side = (x: number, name: string, might: number, color: number, sub: string) => {
      ui.add(sc.add.rectangle(x, 250, 260, 120, color, 0.9).setStrokeStyle(4, 0xffe066));
      ui.add(sc.add.text(x, 232, name, { fontFamily: FONT, fontSize: '32px', color: '#ffffff', fontStyle: 'bold', stroke: '#000', strokeThickness: 5 }).setOrigin(0.5));
      ui.add(sc.add.text(x, 276, `무력 ${might} · ${sub}`, { fontFamily: FONT, fontSize: '17px', color: '#fff4d0' }).setOrigin(0.5));
    };
    side(250, h.name, h.def.might, heroColor, h.def.title);
    side(W - 250, e.def.name, e.def.power ?? 0, 0x8a1f1a, '적장');
    ui.add(sc.add.text(W / 2, 250, 'VS', { fontFamily: FONT, fontSize: '40px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5));
    ui.add(
      sc.add
        .text(W / 2, 162, auto ? `자동 결투 · 승률 ${Math.round(p.autoWin * 100)}%` : `링이 금색 원과 겹칠 때 클릭 / 스페이스 · 퍼펙트 2점 · 굿 1점 · ${p.rounds}합 목표 ${p.target}점(만점 대승)`, {
          fontFamily: FONT,
          fontSize: '16px',
          color: '#cfc9b8',
        })
        .setOrigin(0.5),
    );
    const roundText = sc.add.text(W / 2, H - 80, '', { fontFamily: FONT, fontSize: '22px', color: '#f2efe6', fontStyle: 'bold' }).setOrigin(0.5);
    const scoreText = sc.add.text(W / 2, H - 46, '', { fontFamily: FONT, fontSize: '18px', color: '#ffe066' }).setOrigin(0.5);
    ui.add([roundText, scoreText]);
    let ring: Phaser.GameObjects.Arc | null = null;
    if (!auto) {
      ui.add(sc.add.circle(CX, CY, TARGET_R, 0xffe066, 0.18).setStrokeStyle(6, 0xffe066));
      ui.add(sc.add.circle(CX, CY, 6, 0xffe066));
      ring = sc.add.circle(CX, CY, RING_R0).setStrokeStyle(7, 0xffffff).setVisible(false);
      ui.add(ring);
    }
    s.hero = h;
    s.params = p;
    s.auto = auto;
    s.ui = ui;
    s.ring = ring;
    s.roundText = roundText;
    s.scoreText = scoreText;
    s.phase = auto ? 'auto' : 'ready';
    s.phaseT = 0;
    s.round = 0;
    this.refreshTexts();
  }

  private refreshTexts() {
    const s = this.s;
    if (!s || !s.params) return;
    if (s.auto) {
      s.roundText?.setText('');
      s.scoreText?.setText('');
      return;
    }
    s.roundText?.setText(`${Math.min(s.round + 1, s.params.rounds)}합 / ${s.params.rounds}합`);
    s.scoreText?.setText(`득점 ${s.score} / 목표 ${s.params.target} (만점 ${s.params.rounds * 2})   ${s.judges.map((j) => ['×', '○', '◎'][j]).join(' ')}`);
  }

  /** 클릭·스페이스 입력 */
  tap() {
    const s = this.s;
    if (!s || s.phase !== 'ring' || !s.params) return;
    const hitAt = s.ringStart + s.params.ringSecs[s.round] * 1000;
    this.judge(performance.now() - hitAt);
  }

  private judge(errMs: number | null) {
    const s = this.s!;
    const p = s.params!;
    const j = judgeTap(errMs, p);
    s.judges.push(j);
    s.score += j;
    s.phase = 'judged';
    s.phaseT = 0;
    this.refreshTexts();
    const sc = this.ctx.scene;
    const timing = errMs == null ? '' : errMs < 0 ? ` (빠름 ${Math.round(-errMs)}ms)` : ` (늦음 ${Math.round(errMs)}ms)`;
    const t = sc.add
      .text(CX, CY - 4, `${JUDGE_TXT[j]}${j ? ` +${j}` : ''}`, { fontFamily: FONT, fontSize: j === 2 ? '54px' : '42px', color: JUDGE_CSS[j], fontStyle: 'bold', stroke: '#000', strokeThickness: 8 })
      .setOrigin(0.5)
      .setScale(1.6);
    const sub = sc.add.text(CX, CY + 44, timing, { fontFamily: FONT, fontSize: '15px', color: '#cfc9b8' }).setOrigin(0.5);
    s.ui.add([t, sub]);
    sc.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.Out' });
    sc.tweens.add({ targets: [t, sub], alpha: 0, delay: 520, duration: 200, onComplete: () => (t.destroy(), sub.destroy()) });
    s.ring?.setVisible(false);
    if (j > 0) this.clash(j === 2);
  }

  /** 칼 부딪힘 섬광 */
  private clash(strong: boolean) {
    const s = this.s!;
    const sc = this.ctx.scene;
    for (let k = 0; k < (strong ? 12 : 7); k++) {
      const a = (Math.PI * 2 * k) / (strong ? 12 : 7);
      const sp = sc.add.rectangle(CX, CY, strong ? 26 : 18, 4, 0xfff0b0).setRotation(a);
      s.ui.add(sp);
      sc.tweens.add({ targets: sp, x: CX + Math.cos(a) * 120, y: CY + Math.sin(a) * 120, alpha: 0, duration: 320, onComplete: () => sp.destroy() });
    }
    sc.cameras.main.shake(strong ? 200 : 120, strong ? 0.01 : 0.005);
  }

  /** 실제 시간 진행(본 전투 일시정지와 무관) */
  update(dtMs: number) {
    const s = this.s;
    if (!s) return;
    s.phaseT += dtMs;
    if (s.phase === 'pick') {
      s.pickLeft -= dtMs;
      s.timerText?.setText(Number.isFinite(s.pickLeft) ? `${Math.ceil(s.pickLeft / 1000)}초 안에 고르지 않으면 무력이 가장 높은 영웅이 결투에 나섭니다` : '전투 일시정지 중 · 결투 또는 나중에를 고르세요');
      if (s.pickLeft <= 0) {
        const best = this.candidates().sort((a, b) => b.def.might - a.def.might)[0];
        if (best) this.begin(best, false);
        else this.close();
      }
      return;
    }
    const p = s.params!;
    switch (s.phase) {
      case 'ready':
        if (s.phaseT >= 700) {
          s.phase = 'ring';
          s.phaseT = 0;
          s.ringStart = performance.now();
          s.ring?.setVisible(true);
        }
        break;
      case 'ring': {
        const T = p.ringSecs[s.round] * 1000;
        const el = performance.now() - s.ringStart;
        const k = el / T;
        const rr = Math.max(0, RING_R0 - (RING_R0 - TARGET_R) * k);
        s.ring?.setRadius(rr);
        const err = el - T;
        const near = Math.abs(err) <= p.goodMs / 2;
        s.ring?.setStrokeStyle(7, near ? 0xffe066 : 0xffffff);
        if (err > p.goodMs / 2) this.judge(null); // 입력 없음 = 미스
        break;
      }
      case 'judged':
        if (s.phaseT >= 750) {
          s.round++;
          if (s.round >= p.rounds) this.finish(outcomeOf(s.score, p));
          else {
            s.phase = 'ready';
            s.phaseT = 0;
            this.refreshTexts();
          }
        }
        break;
      case 'auto':
        if (s.phaseT >= 1300 && !s.outcome) {
          this.clash(true);
          this.finish(Math.random() < p.autoWin ? 'win' : 'lose');
        }
        break;
      case 'final':
        if (s.phaseT >= 1900) {
          const res: DuelResult = { enemy: s.offer.enemy, hero: s.hero!, outcome: s.outcome!, auto: s.auto, score: s.auto ? null : s.score, params: p, judges: s.judges };
          this.close();
          this.results.push(res);
          this.ctx.onResult(res);
        }
        break;
    }
  }

  private finish(o: DuelOutcome) {
    const s = this.s!;
    s.outcome = o;
    s.phase = 'final';
    s.phaseT = 0;
    s.ring?.setVisible(false);
    const sc = this.ctx.scene;
    const e = s.offer.enemy;
    const msg = o === 'perfect' ? `대승! ${s.hero!.name}, ${e.def.name}${objJosa(e.def.name)} 베다` : o === 'win' ? `승리! ${e.def.name} 격파` : `패배… ${s.hero!.name} 후퇴`;
    const color = o === 'lose' ? '#ff7a6a' : '#ffe066';
    const t = sc.add
      .text(CX, CY, msg, { fontFamily: FONT, fontSize: o === 'perfect' ? '58px' : '50px', color, fontStyle: 'bold', stroke: '#000', strokeThickness: 10 })
      .setOrigin(0.5)
      .setScale(2);
    s.ui.add(t);
    sc.tweens.add({ targets: t, scale: 1, duration: 260, ease: 'Back.Out' });
    if (o !== 'lose') sc.cameras.main.flash(220, 255, 230, 150);
  }

  /** 자동 실측용: 화면 없이 즉시 판정. mode auto | manual:시그마:편향(ms) */
  resolveInstant(o: DuelOffer, hero: Hero, mode: string, simulate: (p: DuelParams, sigma: number, bias: number) => number): DuelResult {
    const e = o.enemy;
    this.dropOffer(o);
    this.left--;
    const p = duelParams(hero.def.might, e.def.power ?? 0, this.r);
    let outcome: DuelOutcome;
    let score: number | null = null;
    if (mode === 'auto') outcome = Math.random() < p.autoWin ? 'win' : 'lose';
    else {
      const [, sg, bs] = mode.split(':');
      score = simulate(p, Number(sg || 60), Number(bs || 0));
      outcome = outcomeOf(score, p);
    }
    const res: DuelResult = { enemy: e, hero, outcome, auto: mode === 'auto', score, params: p, judges: [] };
    this.results.push(res);
    this.ctx.onResult(res);
    return res;
  }
}

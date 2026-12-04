// 일기토(기획안 3-6): 적장 등장 → 깃발 8초 → 영웅 지목 → 링 타이밍 3~4합 → 결과
import Phaser from 'phaser';
import type { DuelRules } from '../types';
import type { Enemy } from './entities';
import { FONT } from './entities';
import type { Hero } from './hero';
import { DuelOutcome, DuelParams, duelParams, judgeTap, outcomeOf } from './duelRules';
import { LeaderIntro, reportBody } from './report';
import { DuelScreen } from './duelScreen';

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
const INTRO_MS = 900; // 등장 연출(장막·인물 입장·VS)
const READY_MS = 650; // 합 시작 문구 → 링 수축 시작
const JUDGED_MS = 850;
const AUTO_CLASH_MS = 650;
const FINAL_MS = 2600;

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
  screen: DuelScreen | null;
  autoWin: boolean | null;
  autoClashes: number;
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
      screen: null,
      autoWin: null,
      autoClashes: 0,
      timerText: timer,
    };
  }

  private close() {
    if (this.s?.screen) this.s.screen.destroy();
    else this.s?.ui.destroy();
    this.s = null;
  }

  // ───────── 결투 화면(연출은 duelScreen.ts) ─────────
  private begin(h: Hero, auto: boolean) {
    const s = this.s;
    if (!s) return;
    const e = s.offer.enemy;
    this.dropOffer(s.offer);
    this.left--;
    s.ui.destroy();
    const p = duelParams(h.def.might, e.def.power ?? 0, this.r);
    const screen = new DuelScreen(this.ctx.scene, h, e, p, auto, () => this.tap());
    s.screen = screen;
    s.ui = screen.ui;
    s.hero = h;
    s.params = p;
    s.auto = auto;
    s.phase = auto ? 'auto' : 'ready';
    s.phaseT = -INTRO_MS; // 등장 연출 시간만큼 첫 합을 늦춤
    s.round = 0;
    if (!auto) this.ctx.scene.time.delayedCall(INTRO_MS, () => this.s === s && screen.announceRound(0));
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
    s.screen?.judged(s.round, j, errMs, s.score);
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
        if (s.phaseT >= READY_MS) {
          s.phase = 'ring';
          s.phaseT = 0;
          s.ringStart = performance.now();
          s.screen?.setRing(0, false);
        }
        break;
      case 'ring': {
        const T = p.ringSecs[s.round] * 1000;
        const el = performance.now() - s.ringStart;
        const err = el - T;
        s.screen?.setRing(el / T, Math.abs(err) <= p.goodMs / 2);
        if (err > p.goodMs / 2) this.judge(null); // 입력 없음 = 미스
        break;
      }
      case 'judged':
        if (s.phaseT >= JUDGED_MS) {
          s.round++;
          if (s.round >= p.rounds) this.finish(outcomeOf(s.score, p));
          else {
            s.phase = 'ready';
            s.phaseT = 0;
            s.screen?.announceRound(s.round);
          }
        }
        break;
      case 'auto':
        // 3합 빠른 교전 후 판정(결과는 마지막 합 전에 미리 뽑아 연출에 반영)
        if (s.phaseT >= 0) {
          if (s.outcome == null && s.autoWin == null) s.autoWin = Math.random() < p.autoWin;
          const k = Math.floor(s.phaseT / AUTO_CLASH_MS);
          while (s.autoClashes <= Math.min(k, 2)) {
            const last = s.autoClashes === 2;
            s.screen?.autoClash(s.autoClashes, last ? s.autoWin! : s.autoClashes === 0 ? s.autoWin! : !s.autoWin);
            s.autoClashes++;
          }
          if (s.phaseT >= AUTO_CLASH_MS * 3 && !s.outcome) this.finish(s.autoWin ? 'win' : 'lose');
        }
        break;
      case 'final':
        if (s.phaseT >= FINAL_MS) {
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
    const e = s.offer.enemy;
    const msg = o === 'perfect' ? `${s.hero!.name}, ${e.def.name}${objJosa(e.def.name)} 단칼에 베다` : o === 'win' ? `${s.hero!.name}, 적장 ${e.def.name} 격파` : `${s.hero!.name} 후퇴… 적장 ${e.def.name}의 기세가 오른다`;
    s.screen?.finish(o, msg);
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

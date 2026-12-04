// 일기토(기획안 3-6): 적장 등장 → 깃발 8초 → 영웅 지목 → 링 타이밍 3~4합 → 결과
import Phaser from 'phaser';
import type { DuelRules } from '../types';
import type { Enemy } from './entities';
import { C, CSS, FONT, FONT_TITLE, UiButton, drawFrame, fitText } from '../ui/theme';
import type { Hero } from './hero';
import { DuelOutcome, DuelParams, duelParams, goodAt, judgeTap, outcomeOf, perfectAt } from './duelRules';
import { DuelScreen } from './duelScreen';
import { tl, josa } from '../i18n';

/** 주격 조사(이/가) */
function subjJosa(word: string): string {
  return josa(word, '이', '가');
}

/** 목적격 조사(을/를) */
function objJosa(word: string): string {
  return josa(word, '을', '를');
}

export interface DuelOffer {
  enemy: Enemy;
  armed: boolean; // 영웅 공격 범위 진입 여부
  label: Phaser.GameObjects.Text;
  flag: Phaser.GameObjects.Container;
  /** 적장을 공격 범위에 둔 영웅(발동 시점) */
  near: Hero | null;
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
  /** 영웅 공격 범위(px): 집결 지점·현재 위치 기준 */
  heroRange(): number;
  /** 다른 창(적 정보 카드 등)이 없어 신청 창을 띄울 수 있는지 */
  canOpen(): boolean;
  /** 영웅별 퍼펙트창 추가(ms). 주전기 「무성의 기치」 */
  perfectBonus?(h: Hero): number;
}

const W = 1280;
const H = 720;
/** 일기토 배지 위치: 적장 이름표 왼쪽 끝(이름표가 없으면 머리 위) */
function badgePos(e: Enemy): { x: number; y: number } {
  const t = e.nameTag;
  if (!t) return { x: e.pos.x, y: Math.max(e.pos.y - 52, 16) };
  return { x: e.pos.x + t.x - t.width / 2 - 12, y: Math.max(e.pos.y + t.y, 16) };
}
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
  pickEnd: number; // performance.now() 기준 자동 결투 시각
  outcome: DuelOutcome | null;
  ui: Phaser.GameObjects.Container;
  screen: DuelScreen | null;
  autoWin: boolean | null;
  autoClashes: number;
  timerText: Phaser.GameObjects.Text | null;
  /** 시간 초과 시 자동 결투에 나설 영웅(공격 범위 안 영웅 우선) */
  autoHero: Hero | null;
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

  /** 일기토 신청 창(영웅 고르기)이 떠 있음 */
  get picking(): boolean {
    return this.s?.phase === 'pick';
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
    // 작은 「⚔」 인장 배지(적장 머리 위). 큰 깃발이 주변 적을 가리던 문제 → 18px 마름모를 이름표 옆에 + 반투명, 크기 맥동 대신 밝기 맥동
    const glow = sc.add.rectangle(0, 0, 26, 26, C.goldHi, 0.35).setAngle(45);
    const bg = sc.add.rectangle(0, 0, 18, 18, 0x6a231c, 0.92).setStrokeStyle(1.5, C.goldHi).setAngle(45);
    const t = sc.add.text(0, 0, '⚔', { fontFamily: FONT, fontSize: '11px', color: '#fbe3da', fontStyle: 'bold' }).setOrigin(0.5);
    const flag = sc.add.container(badgePos(e).x, badgePos(e).y, [glow, bg, t]).setDepth(22).setSize(26, 26).setAlpha(0.85);
    sc.tweens.add({ targets: glow, alpha: { from: 0.12, to: 0.5 }, duration: 520, yoyo: true, repeat: -1 });
    const off: DuelOffer = { enemy: e, armed: false, label: t, flag, near: null };
    this.offers.push(off);
    this.ctx.toast(tl('적장 {0}(무력 {1}) 등장 · 영웅 공격 범위에 들어오면 일기토 신청 창이 뜹니다', [e.def.name, e.def.power]), 4);
  }

  private dropOffer(o: DuelOffer) {
    o.flag.destroy();
    this.offers = this.offers.filter((x) => x !== o);
  }

  /** 적장을 공격 범위(집결 지점 또는 현재 위치 기준)에 둔 출전 영웅. 여럿이면 무력 높은 순 */
  heroInRange(e: Enemy): Hero | null {
    const R = this.ctx.heroRange();
    const inR = this.candidates().filter((h) => Math.min(Math.hypot(h.post.x - e.pos.x, h.post.y - e.pos.y), Math.hypot(h.pos.x - e.pos.x, h.pos.y - e.pos.y)) <= R);
    return inR.sort((a, b) => b.def.might - a.def.might)[0] ?? null;
  }

  /** 게임 시간 진행(본 전투 중에만): 적장이 영웅 공격 범위에 들어오면 신청 창 자동 표시 */
  tick(_dt: number) {
    for (const o of [...this.offers]) {
      const e = o.enemy;
      if (!e.alive || e.done || e.fleeing || this.left <= 0) {
        this.dropOffer(o);
        continue;
      }
      if (!o.armed) {
        const near = this.heroInRange(e);
        if (near) {
          o.armed = true;
          o.near = near;
          (o.flag.list[1] as Phaser.GameObjects.Rectangle).setFillStyle(C.verm, 1);
          o.flag.setAlpha(1);
        }
      }
      // 발동했지만 다른 창이 떠 있으면 닫힐 때까지 대기
      if (o.armed && !this.s && this.ctx.canOpen()) {
        o.near = this.heroInRange(e) ?? o.near;
        this.open(o);
      }
      {
        const p = badgePos(e);
        o.flag.setPosition(p.x, p.y);
      }
    }
  }

  /** D키: 가장 먼저 뜬 신청 열기 */
  openFirst() {
    const o = this.offers.find((x) => x.armed);
    if (o) this.open(o);
  }

  // ───────── 영웅 지목 ─────────
  /** 적장이 영웅 공격 범위에 들어온 순간 자동 표시(전투 일시정지). 응답 없으면 pickSecs 뒤 범위 안 영웅이 자동 결투 */
  open(o: DuelOffer) {
    if (this.s) return;
    const near = o.near && this.candidates().includes(o.near) ? o.near : null;
    const heroes = this.candidates().sort((a, b) => (a === near ? -1 : b === near ? 1 : b.def.might - a.def.might));
    if (!heroes.length) {
      this.ctx.toast(tl('일기토에 나갈 영웅이 없습니다(전사·이탈)'), 2);
      this.dropOffer(o);
      return;
    }
    const sc = this.ctx.scene;
    const e = o.enemy;
    const ui = sc.add.container(0, 0).setDepth(200);
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    ui.add(dim);
    const pw = 720;
    const ph = 150 + heroes.length * 74;
    const px = W / 2 - pw / 2;
    const py = Math.max(8, H / 2 - ph / 2);
    // 공통 테마 액자(칠기 나무결 + 금 테두리 2겹)
    if (sc.textures.exists('ui_lacquer')) ui.add(sc.add.tileSprite(px, py, pw, ph, 'ui_lacquer').setOrigin(0));
    ui.add(sc.add.rectangle(px, py, pw, ph, C.ink, 0.62).setOrigin(0));
    const fr = sc.add.graphics();
    drawFrame(fr, px, py, pw, ph, C.gold);
    ui.add(fr);
    ui.add(sc.add.rectangle(px + 4, py + 4, pw - 8, 44, 0x6a231c, 0.9).setOrigin(0));
    ui.add(fitText(sc.add.text(W / 2, py + 26, near ? tl('⚔ 一騎討 · 적장 {0}{1} {2}의 공격 범위에 들어왔습니다', [e.def.name, subjJosa(e.def.name), near.name]) : tl('⚔ 一騎討 · 적장 {0}{1} 영웅 공격 범위에 들어왔습니다', [e.def.name, subjJosa(e.def.name)]), { fontFamily: FONT_TITLE, fontSize: '21px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5), pw - 24));
    ui.add(fitText(sc.add.text(W / 2, py + 64, tl('일기토 남은 횟수 {0} · 거절하면 이 적장은 일반 전투로 상대합니다', [this.left]), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5), pw - 24));
    heroes.forEach((h, i) => {
      const p = duelParams(h.def.might, e.def.power ?? 0, this.r, this.ctx.perfectBonus?.(h) ?? 0);
      const y = py + 84 + i * 74;
      ui.add(sc.add.rectangle(px + 14, y, pw - 28, 64, h === near ? 0x3a2a14 : C.ink2, 0.9).setOrigin(0).setStrokeStyle(h === near ? 2 : 1, C.gold, h === near ? 0.9 : 0.35));
      ui.add(sc.add.text(px + 28, y + 8, tl('{0}  무력 {1}{2}', [h.name, h.def.might, h === near ? tl('   ◀ 공격 범위 안') : '']), { fontFamily: FONT_TITLE, fontSize: '20px', color: h === near ? CSS.gold : CSS.paper, fontStyle: 'bold' }));
      ui.add(
        fitText(sc.add.text(px + 28, y + 36, tl('무력차 {0}{1} → 보정 {2}{3} · {4}합 목표 {5}점 · 퍼펙트창 {6}→{7}ms', [p.rawDiff >= 0 ? '+' : '', p.rawDiff, p.diff >= 0 ? '+' : '', p.diff, p.rounds, p.target, Math.round(p.perfectMs), Math.round(perfectAt(p, p.rounds - 1))]), {
          fontFamily: FONT,
          fontSize: '13px',
          color: CSS.dim,
        }), pw - 28 - 236),
      );
      const btn = (bx: number, label: string, tone: 'verm' | 'ink', cb: () => void) => {
        const b = new UiButton(sc, bx, y + 32, 112, 44, label, cb, { tone, size: 14 });
        ui.add([b.tile, b.bg, b.text].filter((o): o is NonNullable<typeof o> => o != null));
      };
      btn(px + pw - 210, tl('결투\n(타이밍)'), 'verm', () => this.begin(h, false));
      btn(px + pw - 86, tl('자동 결투\n승률 {0}%', [Math.round(p.autoWin * 100)]), 'ink', () => this.begin(h, true));
    });
    const timer = sc.add.text(px + 20, py + ph - 26, '', { fontFamily: FONT, fontSize: '14px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5);
    ui.add(timer);
    const cancel = new UiButton(
      sc,
      px + pw - 20,
      py + ph - 26,
      150,
      32,
      tl('거절 (일반 전투)'),
      () => {
        this.dropOffer(o);
        this.close();
      },
      { origin: 'right', size: 13 },
    );
    ui.add([cancel.tile, cancel.bg, cancel.text].filter((o): o is NonNullable<typeof o> => o != null));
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
      pickEnd: performance.now() + this.r.pickSecs * 1000,
      outcome: null,
      ui,
      screen: null,
      autoWin: null,
      autoClashes: 0,
      timerText: timer,
      autoHero: heroes[0],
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
    const p = duelParams(h.def.might, e.def.power ?? 0, this.r, this.ctx.perfectBonus?.(h) ?? 0);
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
    const j = judgeTap(errMs, p, s.round);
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
      const pickLeft = s.pickEnd - performance.now(); // 실제 시간(프레임 지연과 무관)
      const h = s.autoHero && this.candidates().includes(s.autoHero) ? s.autoHero : this.candidates().sort((a, b) => b.def.might - a.def.might)[0];
      s.timerText?.setText(h ? tl('{0}초 안에 고르지 않으면 {1}{2} 자동 결투에 나섭니다', [Math.max(0, Math.ceil(pickLeft / 1000)), h.name, subjJosa(h.name)]) : '');
      if (pickLeft <= 0) {
        if (h) this.begin(h, true);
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
        s.screen?.setRing(el / T, Math.abs(err) <= goodAt(p, s.round) / 2);
        if (err > goodAt(p, s.round) / 2) this.judge(null); // 입력 없음 = 미스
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
    const msg = o === 'perfect' ? tl('{0}, {1}{2} 단칼에 베다', [s.hero!.name, e.def.name, objJosa(e.def.name)]) : o === 'win' ? tl('{0}, 적장 {1} 격파', [s.hero!.name, e.def.name]) : tl('{0} 후퇴… 적장 {1}의 기세가 오른다', [s.hero!.name, e.def.name]);
    s.screen?.finish(o, msg);
  }

  /** 자동 실측용: 화면 없이 즉시 판정. mode auto | manual:시그마:편향(ms) */
  resolveInstant(o: DuelOffer, hero: Hero, mode: string, simulate: (p: DuelParams, sigma: number, bias: number) => number): DuelResult {
    const e = o.enemy;
    if (this.s?.offer === o) this.close(); // 자동 표시된 신청 창 닫고 즉시 판정
    this.dropOffer(o);
    this.left--;
    const p = duelParams(hero.def.might, e.def.power ?? 0, this.r, this.ctx.perfectBonus?.(hero) ?? 0);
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

import Phaser from 'phaser';
import { C, CSS, FONT, FONT_TITLE, UiButton, frame } from './theme';
import { Modal } from './modal';
import { tl } from '../i18n';

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = Record<string, any>;

const W = 1280;
const H = 720;
const ROW = 19;

interface Col {
  h: string;
  w: number;
  /** 'l' 왼쪽, 'r' 오른쪽(숫자) */
  a?: 'l' | 'r';
}

/** 칸에 넣을 값: 문자열 또는 [문자열, 색] */
type Cell = string | [string, string];

/**
 * 결과 화면 「상세 기록(실측)」: 3열 카드 + 표. 기준 미달·손실 수치는 인주색.
 * 불투명 모달이라 뒤 결과 화면이 비치지 않음.
 */
export function openResultDetail(sc: Phaser.Scene, s: S) {
  const PW = 1236;
  const PH = 688;
  const px = (W - PW) / 2;
  const py = (H - PH) / 2;
  const CW = 392;
  const GAP = 12;
  const colX = [px + 18, px + 18 + CW + GAP, px + 18 + (CW + GAP) * 2];
  const top = py + 66;
  const m = new Modal(
    sc,
    () => {
      sc.add.rectangle(px, py, PW, PH, 0x15120e, 1).setOrigin(0).setDepth(0.5);
      frame(sc, px, py, PW, PH, { depth: 1, alpha: 1 });
      // 머리
      sc.add.rectangle(px + 22, py + 30, 34, 34, C.verm).setAngle(-4).setStrokeStyle(1.5, C.paper, 0.7).setDepth(3);
      sc.add.text(px + 22, py + 30, '實', { fontFamily: FONT_TITLE, fontSize: '20px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4).setAngle(-4);
      const ttl = sc.add.text(px + 48, py + 30, tl('상세 기록 · 실측'), { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3);
      const res = s.result === 'win' ? tl('승리') : s.result === 'lose' ? tl('패배') : tl('중단');
      sc.add
        .text(Math.max(px + 230, px + 48 + ttl.width + 24), py + 31, tl('{0} {1} · 남은 생명 {2}{3}', [s.stageId, res, s.livesLeft ?? '-', s.extra?.difficulty ? tl(' · 난이도 {0}', [({ easy: tl('입문'), normal: tl('보통'), hard: tl('어려움') } as Record<string, string>)[s.extra.difficulty] ?? s.extra.difficulty]) : '']), {
          fontFamily: FONT,
          fontSize: '14px',
          color: CSS.dim,
        })
        .setOrigin(0, 0.5)
        .setDepth(3);
      sc.add.rectangle(px + 14, py + 54, PW - 28, 1, C.gold, 0.5).setOrigin(0).setDepth(3);

      // ── 1열: 요약 · 가동률 · 영웅 · 적장
      let y = top;
      y = card(sc, colX[0], y, CW, '要', tl('핵심 지표'), (x, yy) => kpis(sc, x, yy, CW - 24, s)) + 10;
      y = card(sc, colX[0], y, CW, '働', tl('가동률'), (x, yy) => utilBars(sc, x, yy, CW - 24, s)) + 10;
      y = card(sc, colX[0], y, CW, '將', tl('영웅'), (x, yy) =>
        xpFoot(sc, x, yy, s, table(sc, x, yy, [{ h: tl('영웅'), w: 104, a: 'l' }, { h: tl('가동'), w: 40 }, { h: tl('피해(스킬)'), w: 88 }, { h: tl('처치'), w: 34 }, { h: tl('사망'), w: 32 }, { h: 'DPS', w: 32 }, { h: tl('경험'), w: 38 }], (s.heroes ?? []).map((h: S) => [
          `${h.name} Lv${h.level}${h.reinforcement ? tl(' 원군×{0}', [h.summons]) : ''}`,
          pctCell(h.utilization, 50),
          `${num(h.damage)}(${num(h.skillDamage)})`,
          `${h.kills}`,
          h.deaths ? [`${h.deaths}`, CSS.verm] : '0',
          `${h.dpsWhileBusy}`,
          xpCell(s, h.name),
        ]), tl('영웅 없음'))),
      ) + 10;
      card(sc, colX[0], y, CW, '首', tl('적장 · 보스'), (x, yy) =>
        table(sc, x, yy, [{ h: tl('이름'), w: 110, a: 'l' }, { h: 'HP', w: 56 }, { h: tl('결과'), w: 202 }], (s.leadersAndBoss ?? []).map((u: S) => [
          u.name,
          num(u.hp),
          u.result === 'killed' ? (u.timeToKill == null ? tl('일기토로 처치') : tl('처치 {0}초 · DPS {1}', [u.timeToKill, u.dpsOnUnit])) : u.result === 'leaked' ? [tl('이탈'), CSS.verm] : tl('생존'),
        ]), tl('없음')),
      );

      // ── 2열: 웨이브 · 일기토 · 계책
      y = top;
      y = card(sc, colX[1], y, CW, '波', tl('웨이브별'), (x, yy) => {
        let h = table(sc, x, yy, [{ h: 'W', w: 30, a: 'l' }, { h: tl('소요'), w: 50 }, { h: tl('처치/등장'), w: 66 }, { h: tl('생명'), w: 38 }, { h: tl('처치 금'), w: 50 }, { h: tl('조기'), w: 38 }, { h: tl('사기'), w: 52 }, { h: tl('도주'), w: 44 }], (s.waves ?? []).map((w: S) => [
          `W${w.wave}`,
          w.duration != null ? tl('{0}초', [w.duration]) : '-',
          w.killed < w.spawned ? [`${w.killed}/${w.spawned}`, CSS.verm] : `${w.killed}/${w.spawned}`,
          w.livesLost ? [`−${w.livesLost}`, CSS.verm] : '0',
          `${w.killGold}`,
          w.earlyCallBonus ? [`+${w.earlyCallBonus}`, CSS.jade] : '0',
          w.collapsed ? [tl('{0} 붕괴', [w.moraleMin ?? '-']), CSS.gold] : `${w.moraleMin ?? '-'}`,
          `${w.routed}`,
        ]));
        const mo = s.morale ?? { collapsedWaves: [], routed: 0, routGold: 0 };
        h += 6;
        sc.add
          .text(x, yy + h, tl('사기 붕괴 {0} · 도주 {1}명 · 도주 처리 금 {2}', [mo.collapsedWaves.length ? mo.collapsedWaves.map((w: number) => `W${w}`).join('·') : tl('없음'), mo.routed, mo.routGold]), { fontFamily: FONT, fontSize: '12px', color: CSS.dim })
          .setDepth(4);
        return h + 18;
      }) + 10;
      y = card(sc, colX[1], y, CW, '騎', tl('일기토'), (x, yy) => {
        const ds = (s.duels ?? []) as S[];
        if (!ds.length) return empty(sc, x, yy, tl('신청 없음'));
        ds.forEach((d, i) => {
          const out = d.outcome === 'perfect' ? tl('대승') : d.outcome === 'win' ? tl('승리') : tl('패배');
          const col = d.outcome === 'lose' || out === tl('패배') ? CSS.verm : CSS.gold;
          sc.add.text(x, yy + i * 40, `W${d.wave}  ${d.hero} vs ${d.leader}`, { fontFamily: FONT, fontSize: '13px', color: CSS.paper, fontStyle: 'bold' }).setDepth(4);
          sc.add.text(x + CW - 24, yy + i * 40, `${out}${d.auto ? tl(' (자동)') : tl(' {0}점', [d.score])}`, { fontFamily: FONT_TITLE, fontSize: '14px', color: col, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(4);
          sc.add.text(x, yy + i * 40 + 19, tl('무력차 +{0} · 퍼펙트창 {1}ms', [d.diff, d.perfectMs]), { fontFamily: FONT, fontSize: '12px', color: CSS.dim }).setDepth(4);
        });
        return ds.length * 40;
      }) + 10;
      card(sc, colX[1], y, CW, '策', tl('계책'), (x, yy) => {
        let h = table(sc, x, yy, [{ h: tl('계책'), w: 110, a: 'l' }, { h: tl('사용'), w: 50 }, { h: tl('피해'), w: 70 }, { h: tl('처치'), w: 56 }, { h: tl('사기 하락'), w: 82 }], ((s.stratagems ?? []) as S[]).map((x2) => [x2.name, tl('{0}회', [x2.uses]), num(x2.damage), `${x2.kills}`, tl('{0}회', [x2.moraleHits])]), tl('사용 없음'));
        for (const b of (s.boss ?? []) as S[]) {
          sc.add
            .text(x, yy + h + 6, tl('{0}: 망령 소환 {1}회({2}기) · 낙뢰 {3}회 · 황천당립 {4}', [b.name, b.summons, b.summoned, b.lightnings, b.rallyUsed ? tl('회복 {0}', [b.rallyHealed]) : tl('미발동')]), {
              fontFamily: FONT,
              fontSize: '12px',
              color: CSS.verm,
              wordWrap: { width: CW - 24 },
            })
            .setDepth(4);
          h += 24;
        }
        return h;
      });

      // ── 3열: 적 종류 · 타워
      y = top;
      y = card(sc, colX[2], y, CW, '敵', tl('적 종류별'), (x, yy) =>
        table(sc, x, yy, [{ h: tl('종류'), w: 112, a: 'l' }, { h: tl('등장'), w: 40 }, { h: tl('처치'), w: 40 }, { h: tl('이탈'), w: 40 }, { h: tl('체류'), w: 62 }, { h: tl('생존'), w: 74 }], (s.enemyTypes ?? []).map((t: S) => [
          t.name,
          `${t.spawned}`,
          `${t.killed}`,
          t.leaked ? [`${t.leaked}`, CSS.verm] : '0',
          tl('{0}초', [t.avgDwell]),
          tl('{0}초', [t.avgLife]),
        ])),
      ) + 10;
      card(sc, colX[2], y, CW, '樓', tl('망루별'), (x, yy) =>
        table(sc, x, yy, [{ h: tl('부지'), w: 34, a: 'l' }, { h: tl('망루'), w: 120, a: 'l' }, { h: tl('가동'), w: 48 }, { h: tl('피해'), w: 58 }, { h: tl('처치'), w: 40 }, { h: 'DPS', w: 68 }], (s.towers ?? []).map((t: S) => [
          `${t.slot}`,
          `${t.name}${t.mastery ? tl(' 숙{0}', [t.mastery]) : ''}`,
          pctCell(t.utilization, 65),
          num(t.damage),
          `${t.kills}`,
          `${t.dpsWhileBusy}`,
        ]), tl('건설 없음')),
      );

      // 버튼
      new UiButton(sc, px + PW - 18, py + 30, 90, 34, tl('닫기'), () => m.close(), { origin: 'right', size: 14, depth: 5 });
      new UiButton(sc, px + PW - 118, py + 30, 110, 34, tl('기록 저장'), () => {
        const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `samguk_td_log_${s.stageId}.json`;
        a.click();
      }, { origin: 'right', size: 14, depth: 5, tone: 'gold' });
      sc.add.text(px + PW - 18, py + PH - 12, tl('Esc 닫기 · 붉은 값 = 손실·기준 미달 · 가동률 기준선: 망루 65%, 영웅 50%'), { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setOrigin(1, 1).setDepth(4);
    },
    { dim: 0.6 },
  );
  m.onKey((k) => {
    if (k === 'Escape') m.close();
  });
  return m;
}

/** 경험치 칸: 첫 승리 정산 +N, 재도전 0, 해당 없음 - */
const xpCell = (s: S, name: string): Cell => {
  if (!Array.isArray(s.xp)) return '-';
  const l = (s.xp as S[]).find((x) => x.name === name);
  return l ? [`+${l.gain}${l.lvAfter > l.lvBefore ? '▲' : ''}`, CSS.jade] : s.xp.length ? '-' : '0';
};

/** 영웅 표 아래: 출전하지 않은 장수의 경험치·재도전 안내 */
function xpFoot(sc: Phaser.Scene, x: number, y: number, s: S, h: number): number {
  if (!Array.isArray(s.xp)) return h;
  const names = new Set((s.heroes ?? []).map((v: S) => v.name));
  const rest = (s.xp as S[]).filter((l) => !names.has(l.name));
  const txt = s.xp.length
    ? tl('경험치(첫 승리){0}  ▲ = 레벨 상승', [rest.length ? tl(' · 후방·원군 {0}', [rest.map((l) => `${l.name} +${l.gain}`).join(' · ')]) : ''])
    : tl('이미 평정한 전장 — 재도전 경험치 0');
  sc.add.text(x, y + h + 4, txt, { fontFamily: FONT, fontSize: '11px', color: s.xp.length ? CSS.jade : CSS.mute }).setDepth(4);
  return h + 20;
}

const num = (v: number) => (v == null ? '-' : Math.round(v).toLocaleString('ko-KR'));
const pctCell = (v: number | null, target: number): Cell => (v == null ? '-' : v < target * 0.6 ? [`${v}%`, CSS.verm] : `${v}%`);

/** 카드: 머리띠(인장 + 제목) + 내용. 반환 = 카드 아래 y */
function card(sc: Phaser.Scene, x: number, y: number, w: number, seal: string, title: string, body: (x: number, y: number) => number): number {
  const bg = sc.add.rectangle(x, y, w, 10, 0x221c16, 1).setOrigin(0).setStrokeStyle(1, C.gold, 0.35).setDepth(2);
  sc.add.rectangle(x, y, w, 28, C.ink3, 1).setOrigin(0).setDepth(2.5);
  sc.add.rectangle(x + 16, y + 14, 18, 18, C.verm).setDepth(3);
  sc.add.text(x + 16, y + 14, seal, { fontFamily: FONT_TITLE, fontSize: '12px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
  sc.add.text(x + 32, y + 14, title, { fontFamily: FONT_TITLE, fontSize: '15px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(4);
  const h = body(x + 12, y + 36);
  const total = 36 + h + 10;
  bg.height = total;
  bg.setSize(w, total);
  return y + total;
}

function empty(sc: Phaser.Scene, x: number, y: number, msg: string) {
  sc.add.text(x, y, msg, { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setDepth(4);
  return 18;
}

/** 표: 머리줄 + 줄무늬 행. 반환 = 높이 */
function table(sc: Phaser.Scene, x: number, y: number, cols: Col[], rows: Cell[][], emptyMsg = tl('없음')): number {
  if (!rows.length) return empty(sc, x, y, emptyMsg);
  const tw = cols.reduce((a, c) => a + c.w, 0);
  let cx = x;
  for (const c of cols) {
    const al = c.a ?? 'r';
    sc.add.text(al === 'l' ? cx : cx + c.w - 4, y, c.h, { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setOrigin(al === 'l' ? 0 : 1, 0).setDepth(4);
    cx += c.w;
  }
  sc.add.rectangle(x, y + 17, tw, 1, C.gold, 0.3).setOrigin(0).setDepth(3);
  rows.forEach((r, i) => {
    const ry = y + 21 + i * ROW;
    if (i % 2 === 0) sc.add.rectangle(x - 4, ry - 1, tw + 4, ROW, 0xffffff, 0.035).setOrigin(0).setDepth(3);
    let rx = x;
    cols.forEach((c, k) => {
      const cell = r[k] ?? '';
      const [t, col] = typeof cell === 'string' ? [cell, k === 0 ? CSS.paper : '#e8e0cc'] : cell;
      const al = c.a ?? 'r';
      sc.add
        .text(al === 'l' ? rx : rx + c.w - 4, ry, t, { fontFamily: FONT, fontSize: '12px', color: col, fontStyle: k === 0 ? 'bold' : 'normal', fixedWidth: al === 'l' ? c.w - 4 : 0 })
        .setOrigin(al === 'l' ? 0 : 1, 0)
        .setDepth(4);
      rx += c.w;
    });
  });
  return 21 + rows.length * ROW;
}

/** 핵심 지표: 2열 타일 */
function kpis(sc: Phaser.Scene, x: number, y: number, w: number, s: S): number {
  const kz = (s.killZonePass ?? []) as number[];
  const hs = s.heroShare ?? {};
  const items: [string, string, string?][] = [
    s.speed
      ? [tl('플레이 · 전투 · 2배속'), tl('{0}초 · {1}초 · {2}%', [s.playSeconds, s.combatSeconds, s.speed.fastPct])]
      : [tl('플레이 · 전투'), tl('{0}초 · {1}초', [s.playSeconds, s.combatSeconds])],
    [tl('잔여 금 · 순지출'), `${s.goldLeft} · ${s.goldSpent}`],
    [tl('킬존 통과 (기준 15초)'), kz.map((v) => `${v}`).join(' / ') + tl('초'), kz.some((v) => v < 15) ? CSS.verm : CSS.jade],
    [tl('처치까지 평균'), tl('{0}초', [s.killZoneDwellAvg])],
    [tl('영웅 비중 W3+ (상한 55%)'), hs.w3plus == null ? '-' : `${hs.w3plus}%`, hs.w3plus > 55 ? CSS.verm : CSS.jade],
    [tl('영웅 비중 전체'), hs.all == null ? '-' : `${hs.all}%`],
  ];
  const tw = (w - 8) / 2;
  items.forEach(([k, v, col], i) => {
    const tx = x + (i % 2) * (tw + 8);
    const ty = y + Math.floor(i / 2) * 44;
    sc.add.rectangle(tx, ty, tw, 40, 0x000000, 0.25).setOrigin(0).setStrokeStyle(1, C.gold, 0.18).setDepth(3);
    sc.add.text(tx + 8, ty + 5, k, { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setDepth(4);
    sc.add.text(tx + tw - 8, ty + 20, v, { fontFamily: FONT_TITLE, fontSize: '15px', color: col ?? CSS.paper, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(4);
  });
  return Math.ceil(items.length / 2) * 44 - 4;
}

/** 가동률 막대 + 기준선 */
function utilBars(sc: Phaser.Scene, x: number, y: number, w: number, s: S): number {
  const u = s.utilization ?? {};
  const rows: [string, number | null, number][] = [
    [tl('궁병'), u.archer, 65],
    [tl('병영'), u.barracks, 65],
    [tl('책사'), u.mage, 65],
    [tl('공성'), u.siege, 65],
    [tl('영웅'), u.hero, 50],
  ].filter((r) => r[1] != null) as [string, number, number][];
  const bw = w - 100;
  rows.forEach(([k, v, t], i) => {
    const ry = y + i * 20 + 8;
    sc.add.text(x, ry, k, { fontFamily: FONT, fontSize: '12px', color: CSS.paper }).setOrigin(0, 0.5).setDepth(4);
    sc.add.rectangle(x + 44, ry, bw, 8, C.hpBg).setOrigin(0, 0.5).setStrokeStyle(1, C.gold, 0.25).setDepth(3);
    const val = v ?? 0;
    sc.add.rectangle(x + 45, ry, Math.max(0, (bw - 2) * Math.min(1, val / 100)), 6, val >= t ? C.jadeHi : val >= t * 0.6 ? C.gold : C.vermHi).setOrigin(0, 0.5).setDepth(4);
    sc.add.rectangle(x + 44 + bw * (t / 100), ry, 2, 14, C.paper, 0.8).setDepth(4.5);
    sc.add.text(x + w, ry, `${val}%`, { fontFamily: FONT, fontSize: '12px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(1, 0.5).setDepth(4);
  });
  return rows.length * 20;
}

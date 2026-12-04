import Phaser from 'phaser';
import type { GameData, StageDef, TowerDef } from '../types';
import { FAMILY_STYLE } from '../game/entities';
import { loadSave } from '../game/save';
import { C, CSS, FONT, FONT_TITLE } from './theme';
import { tl } from '../i18n';

/**
 * 출진 준비 「망루」 탭: 4계열 × 3단계 망루 현황(그림·이름·비용·공격·사거리·특성·해금·이번 전투 건설 가능).
 * 화면 문구는 모두 TXT 한곳에 모음(다국어 작업 시 이 객체만 옮기면 됨).
 */
export const TXT = {
  tabHero: tl('將 장수'),
  tabTower: tl('樓 망루'),
  summary: (fams: string, cap: number) => tl('이번 전투  {0}  ·  Lv{1}까지 강화', [fams, cap]),
  lv: (t: number) => `Lv${t}`,
  famRange: (cap: number) => (cap <= 1 ? tl('Lv1만 가능') : tl('Lv1~{0} 가능', [cap])),
  famOff: tl('이번 전투 미사용'),
  costBuild: (c: number) => tl('{0}금', [c]),
  costUp: (c: number) => tl('+{0}금', [c]),
  build: (c: number) => tl('건설 {0}금', [c]),
  upgrade: (c: number, total: number) => tl('강화 +{0}금 (누적 {1}금)', [c, total]),
  dmg: (a: number, b: number, s: number) => tl('피해 {0}~{1} · {2}초마다', [a, b, s]),
  soldiers: (n: number, hp: number) => tl('병사 {0}명 · HP {1}', [n, hp]),
  soldierDmg: (a: number, b: number) => tl('병사 피해 {0}~{1}', [a, b]),
  armor: (p: number) => tl('병사 방어 {0}%', [p]),
  range: (r: number) => tl('사거리 {0}', [r]),
  rally: (r: number) => tl('집결 반경 {0}', [r]),
  magic: tl('술법 피해(물리방어 무시)'),
  splash: (r: number) => tl('광역 반경 {0}', [r]),
  slow: (p: number, d: number) => tl('감속 {0}% {1}초', [p, d]),
  pierce: (n: number) => tl('{0}발마다 관통', [n]),
  cavalry: (p: number) => tl('기병 피해 +{0}%', [p]),
  shred: (p: number) => tl('술법저항 -{0}%p', [p]),
  mastery: (n: string, lv: string[], costs: number[]) => tl('숙련 「{0}」  {1}', [n, lv.map((d, i) => tl('Lv{0} {1}({2}금)', [i + 1, d, costs[i]])).join(' · ')]),
  hCost: tl('비용'),
  hAtk: tl('공격'),
  hRange: tl('사거리'),
  hTrait: tl('특성'),
  none: tl('없음'),
  stOk: tl('이번 전투 건설·강화 가능'),
  stCap: (cap: number) => tl('이번 전투는 Lv{0}까지만 강화 가능', [cap]),
  stFam: tl('이번 전투에서는 이 계열을 쓸 수 없음'),
  stLock: (sid: string) => tl('{0}에서 해금', [sid]),
  stLockUnknown: tl('아직 해금되지 않음'),
  locked: (sid: string) => tl('{0} 해금', [sid]),
  foot: tl('밝은 칸 = 이번 전투에서 지을 수 있는 레벨 · 어두운 칸 = 불가 · 칸을 누르면 아래에 상세가 나옵니다'),
  // 도감 모드(전투와 무관하게 해금 현황만)
  cxSummary: (got: number, all: number) => tl('해금 {0}/{1}', [got, all]),
  cxFamOpen: (n: number, all: number) => tl('Lv{0}/{1} 해금', [n, all]),
  cxFamLock: tl('미해금'),
  cxOpen: (sid: string) => tl('{0}부터 사용 가능', [sid]),
  cxFoot: tl('밝은 칸 = 해금된 망루 · 어두운 칸 = 미해금 · 칸을 누르면 아래에 상세가 나옵니다'),
};

const FAMS = ['archer', 'barracks', 'mage', 'siege'] as const;

/** 망루 그림 텍스처 미리 불러오기(PrepScene preload) */
export function preloadTowerImages(sc: Phaser.Scene, gd: GameData) {
  for (const [k, url] of Object.entries(gd.towerImages)) if (!sc.textures.exists(`tower_${k}`)) sc.load.image(`tower_${k}`, url);
}

/** 계열·단계가 처음 나오는 스테이지(시험 스테이지 제외) */
function firstStage(gd: GameData, fam: string, tier: number): StageDef | undefined {
  return gd.stages.find((s) => !s.test && s.families.includes(fam) && s.towerTierCap >= tier);
}

/** 특성 목록 */
function traits(d: TowerDef): string[] {
  const t: string[] = [];
  if (d.damageType === 'magic') t.push(TXT.magic);
  if (d.soldierArmor) t.push(TXT.armor(Math.round(d.soldierArmor * 100)));
  if (d.splashRadius) t.push(TXT.splash(d.splashRadius));
  if (d.slowPct) t.push(TXT.slow(Math.round(d.slowPct * 100), d.slowDur ?? 0));
  if (d.pierceEvery) t.push(TXT.pierce(d.pierceEvery));
  if (d.cavalryBonus) t.push(TXT.cavalry(Math.round(d.cavalryBonus * 100)));
  if (d.magicResistShred) t.push(TXT.shred(Math.round(d.magicResistShred * 100)));
  return t;
}

/** 도감용 망루 해금 수(진행도 기준: 아직 못 깬 첫 스테이지까지 해금, drawTowerTab 도감 모드와 같은 규칙) */
export function towerUnlockCount(gd: GameData): { got: number; all: number } {
  const sv = loadSave();
  const order = gd.stages.filter((s) => !s.test).map((s) => s.id);
  const reach = order.findIndex((id) => !((sv.stars[id] ?? 0) > 0));
  const cur = reach < 0 ? order.length - 1 : reach;
  let got = 0;
  let all = 0;
  for (const fam of FAMS) {
    for (let tier = 1; gd.towers[`${fam}_${tier}`]; tier++) {
      all++;
      const fst = firstStage(gd, fam, tier);
      const fi = fst ? order.indexOf(fst.id) : -1;
      if (fst && ((sv.stars[fst.id] ?? 0) > 0 || (fi >= 0 && fi <= cur))) got++;
    }
  }
  return { got, all };
}

/** 망루 탭에서 고른 칸(키 = towers.json 키) */
let picked: string | null = null;

/**
 * 망루 탭 본문. (x, y)부터 w×h 영역(탭 머리 아래)에 그려 root 컨테이너에 넣는다.
 * 위: 계열 4열 × 레벨 사다리(레벨 수는 towers.json 대로, 4레벨이 생겨도 칸만 늘어남). 아래: 고른 망루 상세.
 */
export function drawTowerTab(sc: Phaser.Scene, root: Phaser.GameObjects.Container, gd: GameData, st: StageDef | null, x: number, y: number, w: number, h: number, rerender: () => void) {
  const sv = loadSave();
  const order = gd.stages.filter((s) => !s.test).map((s) => s.id);
  // 도감 모드(st = null): 이번 전투 대신 진행도 기준. 아직 못 깬 첫 스테이지까지 해금
  const codex = !st;
  const reach = order.findIndex((id) => !((sv.stars[id] ?? 0) > 0));
  const curIdx = st ? order.indexOf(st.id) : reach < 0 ? order.length - 1 : reach;
  const families = st?.families ?? [];
  const tierCap = st?.towerTierCap ?? 0;
  const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (root.add(o), o);
  const T = (tx: number, ty: number, s: string, size: number, color: string, bold = false, font = FONT) =>
    add(sc.add.text(tx, ty, s, { fontFamily: font, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal' }));
  const R = (rx: number, ry: number, rw: number, rh: number, fill: number, a = 1) => add(sc.add.rectangle(rx, ry, rw, rh, fill, a).setOrigin(0));
  const pic = (key: string, cx: number, by: number, bw: number, bh: number, tint?: number) => {
    if (!sc.textures.exists(`tower_${key}`)) return;
    const img = sc.add.image(cx, by, `tower_${key}`).setOrigin(0.5, 1);
    img.setScale(Math.min(bw / img.frame.width, bh / img.frame.height));
    if (tint != null) img.setTint(tint);
    add(img);
  };

  // 칸 상태: ok(이번 전투 가능) / cap(계열은 쓰지만 레벨 초과) / fam(계열 미사용) / lock(미해금)
  type Cell = { key: string; d: TowerDef; tier: number; total: number; state: 'ok' | 'cap' | 'fam' | 'lock'; first?: string };
  const cols = FAMS.map((fam) => {
    const cells: Cell[] = [];
    let total = 0;
    for (let tier = 1; gd.towers[`${fam}_${tier}`]; tier++) {
      const key = `${fam}_${tier}`;
      const d = gd.towers[key];
      total += d.cost;
      const famHere = families.includes(fam);
      const fst = firstStage(gd, fam, tier);
      const fi = fst ? order.indexOf(fst.id) : -1;
      const here = famHere && tier <= tierCap;
      const unlocked = here || (!!fst && ((sv.stars[fst.id] ?? 0) > 0 || (curIdx >= 0 && fi >= 0 && fi <= curIdx)));
      cells.push({ key, d, tier, total, state: codex ? (unlocked ? 'ok' : 'lock') : here ? 'ok' : !unlocked ? 'lock' : famHere ? 'cap' : 'fam', first: fst?.id });
    }
    return { fam, cells };
  });
  const all = cols.flatMap((c) => c.cells);
  if (!picked || !all.some((c) => c.key === picked)) picked = (all.find((c) => c.state === 'ok') ?? all[0])?.key ?? null;
  const maxT = Math.max(1, ...cols.map((c) => c.cells.length));

  if (st) {
    const famNames = st.families.map((f) => FAMILY_STYLE[f as keyof typeof FAMILY_STYLE]?.name ?? f).join('·');
    T(x + w, y - 40, TXT.summary(famNames, st.towerTierCap), 13, CSS.dim).setOrigin(1, 0);
  } else T(x + w, y - 40, TXT.cxSummary(all.filter((c) => c.state === 'ok').length, all.length), 13, CSS.dim).setOrigin(1, 0);

  const GAP = 8;
  const cw = (w - GAP * 3) / 4;
  const HEAD = 26;
  const RH = 38;
  const VG = 5;
  cols.forEach(({ fam, cells }, i) => {
    const cx = x + i * (cw + GAP);
    const fs = FAMILY_STYLE[fam];
    const famOpen = cells.filter((c) => c.state === 'ok').length;
    const famHere = codex ? famOpen > 0 : families.includes(fam);
    // 계열 머리: 이름 + 이번 전투 가능 레벨
    R(cx, y, cw, HEAD - 4, famHere ? 0x2a231c : 0x17130f, 0.95).setStrokeStyle(1, famHere ? C.gold : 0x3a3026);
    R(cx, y, 5, HEAD - 4, fs.color, 1);
    T(cx + 14, y + 3, fs.name, 14, famHere ? '#fff4d0' : CSS.mute, true, FONT_TITLE);
    const famTag = codex ? (famOpen ? TXT.cxFamOpen(famOpen, cells.length) : TXT.cxFamLock) : famHere ? TXT.famRange(Math.min(tierCap, cells.length)) : TXT.famOff;
    T(cx + cw - 8, y + 5, famTag, 11, famHere ? CSS.jade : CSS.mute, true).setOrigin(1, 0);
    // 레벨 사다리
    cells.forEach((c) => {
      const ry = y + HEAD + (c.tier - 1) * (RH + VG);
      const ok = c.state === 'ok';
      const sel = c.key === picked;
      const box = R(cx, ry, cw, RH, ok ? 0x2e2519 : 0x100d0a, ok ? 0.95 : 0.9).setStrokeStyle(sel ? 2.5 : 1, sel ? C.goldHi : ok ? 0x8a6a28 : 0x2a241d);
      // 레벨 표시
      R(cx + 4, ry + 4, 30, RH - 8, ok ? C.verm : 0x2a241d, 1);
      T(cx + 19, ry + RH / 2, TXT.lv(c.tier), 11, ok ? '#fbeee0' : '#6a5f4c', true).setOrigin(0.5);
      // 그림
      pic(c.key, cx + 56, ry + RH - 2, 34, RH - 4, ok ? undefined : c.state === 'lock' ? 0x2a241d : 0x4a443c);
      // 이름·비용 또는 해금 조건
      T(cx + 78, ry + 4, c.d.name, 13, ok ? '#fff4d0' : '#6a5f4c', true, FONT_TITLE);
      const sub = c.state === 'lock' ? (c.first ? TXT.locked(c.first) : TXT.stLockUnknown) : c.tier === 1 ? TXT.costBuild(c.d.cost) : TXT.costUp(c.d.cost);
      T(cx + 78, ry + 21, sub, 10, ok ? CSS.gold : c.state === 'lock' ? '#8a4a3a' : '#5a5040', true);
      // 레벨 잇는 줄
      if (c.tier > 1) R(cx + 18, ry - VG, 2, VG, ok ? C.gold : 0x2a241d, 1);
      const hov = R(cx, ry, cw, RH, 0xffffff, 0.06).setAlpha(0);
      const z = add(sc.add.rectangle(cx, ry, cw, RH, 0xffffff, 0.001).setOrigin(0).setInteractive({ useHandCursor: true }));
      z.on('pointerover', () => hov.setAlpha(1));
      z.on('pointerout', () => hov.setAlpha(0));
      z.on('pointerdown', () => {
        picked = c.key;
        rerender();
      });
      void box;
    });
  });

  // ───── 상세(고른 망루 1기) ─────
  const c = all.find((k) => k.key === picked);
  const dy = y + HEAD + maxT * (RH + VG) + 6;
  const dh = y + h - 22 - dy;
  T(x, y + h - 16, codex ? TXT.cxFoot : TXT.foot, 11, CSS.mute);
  if (!c || dh < 60) return;
  const ok = c.state === 'ok';
  const d = c.d;
  const lock = c.state === 'lock';
  R(x, dy, w, dh, 0x14110d, 0.92).setStrokeStyle(1, ok ? C.gold : 0x4a4032);
  R(x + 8, dy + 8, 92, dh - 16, 0x0d0b09, 0.85);
  pic(c.key, x + 54, dy + dh - 10, 86, dh - 20, ok ? undefined : lock ? 0x3a342c : 0x6a6258);
  const tx = x + 114;
  R(tx, dy + 10, 36, 22, ok ? C.verm : 0x3a3026, 1);
  T(tx + 18, dy + 21, TXT.lv(c.tier), 12, '#fbeee0', true).setOrigin(0.5);
  const nm = T(tx + 44, dy + 6, d.name, 22, ok ? '#fff4d0' : CSS.dim, true, FONT_TITLE);
  T(tx + 44 + nm.width + 10, dy + 9, FAMILY_STYLE[d.family]?.name ?? '', 13, CSS.dim);
  const stText = c.state === 'ok' ? (codex ? (c.first ? TXT.cxOpen(c.first) : '') : TXT.stOk) : c.state === 'cap' ? TXT.stCap(tierCap) : c.state === 'fam' ? TXT.stFam : c.first ? TXT.stLock(c.first) : TXT.stLockUnknown;
  T(x + w - 14, dy + 12, stText, 13, ok ? CSS.jade : c.state === 'lock' ? CSS.verm : CSS.mute, true).setOrigin(1, 0);
  // 능력치 칸 4개
  const atk = d.family === 'barracks' ? `${TXT.soldiers(d.soldierCount ?? 0, d.soldierHp ?? 0)}\n${TXT.soldierDmg(d.dmgMin, d.dmgMax)}` : TXT.dmg(d.dmgMin, d.dmgMax, d.attackSpeed);
  const rng = d.family === 'barracks' ? TXT.rally(d.rallyRange ?? 0) : TXT.range(d.range ?? 0);
  const cost = c.tier === 1 ? TXT.build(d.cost) : TXT.upgrade(d.cost, c.total);
  const tr = traits(d);
  const boxes: [string, string, number][] = [
    [TXT.hCost, cost, 170],
    [TXT.hAtk, atk, 150],
    [TXT.hRange, rng, 100],
    [TXT.hTrait, tr.join(' · ') || TXT.none, w - 114 - 14 - 170 - 150 - 100 - 24],
  ];
  let bx = tx;
  const by = dy + 40;
  const bh = Math.max(40, dh - 40 - (d.mastery ? 28 : 8));
  for (const [k, v, bw] of boxes) {
    R(bx, by, bw, bh, 0x1b1713, 0.9).setStrokeStyle(1, 0x3a3026);
    T(bx + 8, by + 4, k, 11, CSS.mute);
    T(bx + 8, by + 19, v, 12, ok ? CSS.paper : CSS.dim, true).setWordWrapWidth(bw - 14, true).setLineSpacing(1);
    bx += bw + 8;
  }
  if (d.mastery) T(tx, by + bh + 7, TXT.mastery(d.mastery.name, d.mastery.desc, d.mastery.costs), 11, ok ? CSS.gold : CSS.mute);
}

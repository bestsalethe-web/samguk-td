import Phaser from 'phaser';
import type { GameData, StageDef, TowerDef } from '../types';
import { FAMILY_STYLE } from '../game/entities';
import { loadSave } from '../game/save';
import { C, CSS, FONT, FONT_TITLE } from './theme';

/**
 * 출진 준비 「망루」 탭: 4계열 × 3단계 망루 현황(그림·이름·비용·공격·사거리·특성·해금·이번 전투 건설 가능).
 * 화면 문구는 모두 TXT 한곳에 모음(다국어 작업 시 이 객체만 옮기면 됨).
 */
export const TXT = {
  tabHero: '將 장수',
  tabTower: '樓 망루',
  title: '망루 현황',
  summary: (fams: string, cap: number) => `이번 전투  ${fams}  ·  ${cap}단계까지 건설`,
  build: (c: number) => `건설 ${c}금`,
  upgrade: (c: number, total: number) => `강화 +${c}금 (누적 ${total})`,
  dmg: (a: number, b: number, s: number) => `피해 ${a}~${b} · ${s}초`,
  soldiers: (n: number, hp: number) => `병사 ${n}명 · HP ${hp}`,
  soldierDmg: (a: number, b: number, r: number) => `피해 ${a}~${b} · 집결 ${r}`,
  armor: (p: number) => `병사 방어 ${p}%`,
  range: (r: number) => `사거리 ${r}`,
  magic: '술법 피해',
  splash: (r: number) => `광역 ${r}`,
  slow: (p: number, d: number) => `감속 ${p}% ${d}초`,
  pierce: (n: number) => `${n}발마다 관통`,
  cavalry: (p: number) => `기병 피해 +${p}%`,
  shred: (p: number) => `술법저항 -${p}%p`,
  mastery: (n: string) => `숙련 「${n}」`,
  ok: '건설 가능',
  notHere: '이번 불가',
  locked: (sid: string) => `${sid} 해금`,
  lockedUnknown: '잠김',
  famOk: '이번 전투 사용',
  famOff: '이번 전투 미사용',
  foot: '수치는 숙련 스킬 제외 기본값 · 술법 피해 = 물리방어 무시, 술법저항 적용 · 3단계 망루는 전투 중 숙련 스킬 구매 가능',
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

/** 특성 한 줄 */
function traits(d: TowerDef): string {
  const t: string[] = [];
  if (d.damageType === 'magic') t.push(TXT.magic);
  if (d.soldierArmor) t.push(TXT.armor(Math.round(d.soldierArmor * 100)));
  if (d.splashRadius) t.push(TXT.splash(d.splashRadius));
  if (d.slowPct) t.push(TXT.slow(Math.round(d.slowPct * 100), d.slowDur ?? 0));
  if (d.pierceEvery) t.push(TXT.pierce(d.pierceEvery));
  if (d.cavalryBonus) t.push(TXT.cavalry(Math.round(d.cavalryBonus * 100)));
  if (d.magicResistShred) t.push(TXT.shred(Math.round(d.magicResistShred * 100)));
  if (d.mastery) t.push(TXT.mastery(d.mastery.name));
  return t.join(' · ');
}

/**
 * 망루 탭 본문. (x, y)부터 w×h 영역(탭 머리 아래)에 그려 root 컨테이너에 넣는다.
 */
export function drawTowerTab(sc: Phaser.Scene, root: Phaser.GameObjects.Container, gd: GameData, st: StageDef, x: number, y: number, w: number, h: number) {
  const sv = loadSave();
  const order = gd.stages.filter((s) => !s.test).map((s) => s.id);
  const curIdx = order.indexOf(st.id);
  const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (root.add(o), o);
  const T = (tx: number, ty: number, s: string, size: number, color: string, bold = false, font = FONT) =>
    add(sc.add.text(tx, ty, s, { fontFamily: font, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal' }));
  const R = (rx: number, ry: number, rw: number, rh: number, fill: number, a = 1) => add(sc.add.rectangle(rx, ry, rw, rh, fill, a).setOrigin(0));

  const famNames = st.families.map((f) => FAMILY_STYLE[f as keyof typeof FAMILY_STYLE]?.name ?? f).join('·');
  T(x + w, y - 40, TXT.summary(famNames, st.towerTierCap), 13, CSS.dim).setOrigin(1, 0);

  const GAP = 8;
  const cw = (w - GAP * 3) / 4;
  const HEAD = 28;
  const CH = 88;
  const VG = 5;
  FAMS.forEach((fam, i) => {
    const cx = x + i * (cw + GAP);
    const fs = FAMILY_STYLE[fam];
    const famHere = st.families.includes(fam);
    // 계열 머리
    R(cx, y, cw, HEAD - 4, famHere ? 0x2a231c : 0x17130f, 0.95).setStrokeStyle(1, famHere ? C.gold : 0x3a3026);
    R(cx, y, 5, HEAD - 4, fs.color, 1);
    T(cx + 14, y + 4, fs.name, 15, famHere ? '#fff4d0' : CSS.mute, true, FONT_TITLE);
    T(cx + cw - 8, y + 6, famHere ? TXT.famOk : TXT.famOff, 11, famHere ? CSS.jade : CSS.mute, true).setOrigin(1, 0);

    let total = 0;
    for (let tier = 1; tier <= 3; tier++) {
      const key = `${fam}_${tier}`;
      const d = gd.towers[key];
      const cy = y + HEAD + (tier - 1) * (CH + VG);
      if (!d) continue;
      total += d.cost;
      const here = famHere && tier <= st.towerTierCap;
      const fst = firstStage(gd, fam, tier);
      const fi = fst ? order.indexOf(fst.id) : -1;
      const unlocked = here || (!!fst && ((sv.stars[fst.id] ?? 0) > 0 || (curIdx >= 0 && fi >= 0 && fi <= curIdx)));
      R(cx, cy, cw, CH, here ? 0x241d16 : 0x14110d, 0.92).setStrokeStyle(here ? 1.5 : 1, here ? C.goldHi : 0x3a3026, here ? 0.9 : 1);
      // 그림(없으면 계열 색 사각형)
      const bw = 62;
      R(cx + 4, cy + 4, bw, CH - 8, 0x0d0b09, 0.85);
      if (sc.textures.exists(`tower_${key}`)) {
        const img = sc.add.image(cx + 4 + bw / 2, cy + CH - 6, `tower_${key}`).setOrigin(0.5, 1);
        const sz = img.frame;
        img.setScale(Math.min((bw - 4) / sz.width, (CH - 12) / sz.height));
        if (!unlocked) img.setTint(0x2a241d);
        else if (!here) img.setTint(0x8a8070);
        add(img);
      } else {
        R(cx + 4 + bw / 2 - 18, cy + CH / 2 - 18, 36, 36, unlocked ? fs.color : 0x2a241d);
        T(cx + 4 + bw / 2, cy + CH / 2, fs.short, 16, '#fff', true).setOrigin(0.5);
      }
      if (!unlocked) T(cx + 4 + bw / 2, cy + CH / 2, '?', 26, '#5a5040', true, FONT_TITLE).setOrigin(0.5);
      // 글
      const tx = cx + bw + 12;
      const tw = cw - bw - 16;
      const dimC = unlocked ? CSS.paper : CSS.mute;
      T(tx, cy + 3, d.name, 15, unlocked ? '#fff4d0' : CSS.mute, true, FONT_TITLE);
      T(tx, cy + 22, tier === 1 ? TXT.build(d.cost) : TXT.upgrade(d.cost, total), 11, unlocked ? CSS.gold : CSS.mute, true);
      const atk = d.family === 'barracks' ? TXT.soldiers(d.soldierCount ?? 0, d.soldierHp ?? 0) : TXT.dmg(d.dmgMin, d.dmgMax, d.attackSpeed);
      const rng = d.family === 'barracks' ? TXT.soldierDmg(d.dmgMin, d.dmgMax, d.rallyRange ?? 0) : TXT.range(d.range ?? 0);
      T(tx, cy + 36, atk, 11, dimC);
      T(tx, cy + 49, rng, 11, dimC);
      T(tx, cy + 62, traits(d) || '-', 10, unlocked ? CSS.dim : CSS.mute).setWordWrapWidth(tw, true).setLineSpacing(-1).setMaxLines(2);
      // 상태 꼬리표
      const tag = here ? TXT.ok : unlocked ? TXT.notHere : fst ? TXT.locked(fst.id) : TXT.lockedUnknown;
      const tagC = here ? C.jade : unlocked ? 0x3a3026 : 0x5a2a20;
      const tt = sc.add.text(0, 0, tag, { fontFamily: FONT, fontSize: '10px', color: '#fbeee0', fontStyle: 'bold' });
      const tagW = tt.width + 10;
      R(cx + 4 + (bw - tagW) / 2, cy + CH - 21, tagW, 17, tagC, 0.95);
      add(tt.setPosition(cx + 4 + bw / 2, cy + CH - 12.5).setOrigin(0.5));
    }
  });
  T(x, Math.min(y + HEAD + 3 * CH + 2 * VG + 8, y + h - 16), TXT.foot, 11, CSS.mute);
}

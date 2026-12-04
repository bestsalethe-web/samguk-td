import Phaser from 'phaser';
import type { EnemyDef, GameData } from '../types';
import { enemyIcon, ensureUnitAnims, preloadUnitSheets, reportBody, themedPanel } from '../game/report';
import { gearUnlocked, loadSave } from '../game/save';
import { itemIcon } from '../ui/itemIcons';
import { C, CSS, FONT, FONT_TITLE, UiButton, ensureUiTextures, fitText, frame } from '../ui/theme';
import { tl } from '../i18n';
import { FAMILY_STYLE } from '../game/entities';
import { levelFromXp, xpOf, xpRoster, xpSpan } from '../game/growth';
import { drawTowerTab, preloadTowerImages, towerUnlockCount } from '../ui/towerTab';

const W = 1280;
const H = 720;

/** 도감 문구(다국어 사전 strings.ts에 같은 한국어 키로 번역 행이 있어야 함) */
const TXT = {
  tabUnits: (got: number, all: number) => tl('敵 적군 {0}/{1}', [got, all]),
  tabHeroes: tl('將 장수'),
  tabTowers: tl('樓 망루'),
  tabGear: (got: number, all: number) => tl('器 장비 {0}/{1}', [got, all]),
  total: (got: number, all: number) => tl('도감 등록 {0}/{1}', [got, all]),
  hintUnits: tl('전투에서 처음 만난 적이 적 정보 카드로 등록됩니다'),
  hintHeroes: tl('장수 레벨은 스테이지 첫 클리어 경험치로 오릅니다'),
  hintTowers: tl('스테이지를 깰 때마다 새 망루 계열·단계가 해금됩니다'),
  hintGear: tl('무기 단련·갑옷·일기토 전리품으로 얻은 장비가 등록됩니다'),
  found: (got: number, all: number) => tl('발견 {0}/{1}', [got, all]),
  factionLock: (ch: string) => tl('{0}에서 해금', [ch]),
  factionLockedTitle: (name: string) => tl('{0} — 미해금', [name]),
  factionLockedBody: (ch: string) => tl('{0}에서 이 세력과 싸우면 적이 등록됩니다', [ch]),
  progress: (name: string) => tl('{0} 진행도', [name]),
  all: tl('전체'),
  weak: tl('약점'),
  emptyTroop: tl('이 세력에는 아직 이 병종의 적이 없습니다'),
  unitDetail: tl('圖鑑 · 적군'),
  // 장수 탭
  mainTag: tl('主戰 주전'),
  lv: (n: number) => `Lv${n}`,
  xp: (a: number, b: number) => tl('경험치 {0}/{1}', [a, b]),
  xpMax: (a: number) => tl('경험치 {0} · 최대 레벨', [a]),
  stats: (might: number, hp: number, atk: string) => tl('무력 {0} · HP {1} · 공격 {2}', [might, hp, atk]),
  weaponLine: (name: string, lv: number, max: number) => tl('무기 {0} · 단련 {1}/{2}', [name, lv, max]),
  skills: (names: string) => tl('스킬  {0}', [names]),
  banner: (name: string) => tl('주전기 「{0}」', [name]),
  bannerOn: tl('현재 주전 · 모든 스테이지 1번 슬롯 출전'),
  bannerOff: tl('이 장수가 주전일 때 적용'),
  // 장비 탭
  weapon: tl('무기'),
  armor: tl('갑옷'),
  heroWeapon: (hero: string) => tl('{0}의 무기', [hero]),
  forge: (lv: number, max: number) => tl('단련 {0}/{1}', [lv, max]),
  owned: (n: number) => tl('보유 {0}', [n]),
  lootTag: tl('전리품'),
  unknown: '???',
  condUnlock: (stage: string) => tl('{0} 클리어 시 해금', [stage]),
  condLoot: (leader: string) => tl('적장 {0} 일기토 승리 시 획득', [leader]),
  srcForge: tl('병장기로 단련'),
  gearAll: tl('장비 전체'),
  origin: (ch: string, how: string) => tl('{0}장 · {1}', [ch, how]),
  oriForge: tl('병장기 단련'),
  oriClear: (stage: string) => tl('{0} 첫 클리어', [stage]),
  oriDuel: (leader: string) => tl('{0} 일기토', [leader]),
  chapLocked: tl('미해금 장 · 장비 수 비공개'),
  grand: (got: number) => tl('전체 {0}/??', [got]),
  tabHeroesN: (got: number, all: number) => tl('將 장수 {0}/{1}', [got, all]),
  tabTowersN: (got: number, all: number) => tl('樓 망루 {0}/{1}', [got, all]),
  gotOf: (got: number, all: number) => tl('획득 {0}/{1}', [got, all]),
  srcArmor: (stage: string) => tl('{0} 첫 클리어 보상', [stage]),
};

/**
 * 적군 세력(기획안 v1.5 6장 「진영」 + 7장 캠페인 등장 순). 데이터에 적이 있는 세력만 열림, 없으면 잠금.
 * 적 데이터 enemies.json 의 faction(없으면 yt)으로 묶는다.
 */
const FACTIONS: { id: string; name: string; hanja: string; chapter: string; short: string }[] = [
  { id: 'yt', name: tl('황건군'), hanja: '黃巾', chapter: tl('1장 도원결의'), short: tl('1장') },
  { id: 'dong', name: tl('동탁군'), hanja: '董卓', chapter: tl('2장 군웅할거'), short: tl('2장') },
  { id: 'lu', name: tl('여포군'), hanja: '呂布', chapter: tl('2장 군웅할거'), short: tl('2장') },
  { id: 'cao', name: tl('조조군'), hanja: '曹操', chapter: tl('2장 군웅할거'), short: tl('2장') },
  { id: 'wu', name: tl('오군'), hanja: '東吳', chapter: tl('5장 한중왕'), short: tl('5장') },
];

/** 장비 부위(장비 탭 2단 필터) */
const GEAR_PARTS: { id: string; name: string; glyph: string; color: number }[] = [
  { id: 'all', name: tl('전체'), glyph: '全', color: 0x5a4520 },
  { id: 'weapon', name: tl('무기'), glyph: '武', color: 0x8a2a1f },
  { id: 'armor', name: tl('방어구'), glyph: '甲', color: 0x3f6aa8 },
  { id: 'treasure', name: tl('보물'), glyph: '寶', color: 0x8a6a28 },
];

/** 병종(2단 필터·카드 아이콘). 글자 아이콘 + 색 */
const TROOPS: { id: string; name: string; glyph: string; color: number }[] = [
  { id: 'inf', name: tl('보병'), glyph: '步', color: 0x6b5a3a },
  { id: 'arc', name: tl('궁병'), glyph: '弓', color: 0x4f7a42 },
  { id: 'cav', name: tl('기병'), glyph: '騎', color: 0x8a5a2a },
  { id: 'mys', name: tl('술사'), glyph: '術', color: 0x6a4596 },
  { id: 'leader', name: tl('적장'), glyph: '將', color: 0x8a2a1f },
  { id: 'boss', name: tl('보스'), glyph: '首', color: 0x6e1616 },
];

export function factionOf(d: EnemyDef): string {
  return d.faction ?? 'yt';
}

/** 병종 판정: troop 지정 > 보스·적장 > 기병 > 원거리 = 궁병 > 회복·공중(부적 망령) = 술사 > 보병 */
export function troopOf(d: EnemyDef): string {
  if (d.troop) return d.troop;
  if (d.kind === '보스') return 'boss';
  if (d.kind === '적장') return 'leader';
  if (d.cavalry) return 'cav';
  if (d.ranged) return 'arc';
  if (d.healAura || d.flying) return 'mys';
  return 'inf';
}

/** 스테이지 id → 장 번호(1-2 → 1). 장 번호가 아닌 id(boss 등)는 1 */
function chapterOfStage(id: string): string {
  const c = id.split('-')[0];
  return /^\d+$/.test(c) ? c : '1';
}

/** 캠페인 장(기획안 v1.5 7장). 장비·적이 데이터에 있는 장만 열림 */
const CHAPTERS: { id: string; name: string }[] = [
  { id: '1', name: tl('1장') },
  { id: '2', name: tl('2장') },
  { id: '3', name: tl('3장') },
  { id: '4', name: tl('4장') },
  { id: '5', name: tl('5장') },
];

interface GearEntry {
  icon: string;
  name: string;
  cat: string;
  desc: string;
  src: string;
  have: boolean;
  status: string;
  loot: boolean;
  /** 부위(2단 필터): weapon 무기 · armor 방어구 · treasure 보물 */
  part: 'weapon' | 'armor' | 'treasure';
  /** 얻는 장(1~5, 장 필터) */
  chapter: string;
  /** 획득처 표기(예: 1장 · 등무 일기토) */
  origin: string;
}

/** 장비 목록: 3형제 무기 → 갑옷 → 일기토 전리품(loot.json 순서) */
export function gearEntries(gd: GameData): GearEntry[] {
  const sv = loadSave();
  const unlocked = gearUnlocked(gd);
  const ua = gd.gear.unlockAfter;
  const out: GearEntry[] = [];
  const ch = chapterOfStage(ua);
  // 적장이 처음 나오는 스테이지의 장(전리품 획득처)
  const leaderCh = (eid: string) => {
    const st = gd.stages.find((s) => !s.test && JSON.stringify(s).includes(`"${eid}"`));
    return st ? chapterOfStage(st.id) : ch;
  };
  for (const [hid, w] of Object.entries(gd.gear.weapons)) {
    const lv = sv.forge[hid] ?? 0;
    out.push({ icon: `weapon_${hid}`, name: w.name, cat: TXT.heroWeapon(gd.heroes[hid]?.name ?? hid), desc: w.levels[Math.max(0, lv - 1)]?.desc ?? '', src: unlocked ? TXT.srcForge : TXT.condUnlock(ua), have: unlocked, status: TXT.forge(lv, w.levels.length), loot: false, part: 'weapon', chapter: ch, origin: TXT.origin(ch, TXT.oriForge) });
  }
  for (const [aid, a] of Object.entries(gd.gear.armors)) {
    const n = sv.armors[aid] ?? 0;
    out.push({ icon: `armor_${aid}`, name: a.name, cat: TXT.armor, desc: a.desc, src: n > 0 ? TXT.srcArmor(ua) : TXT.condUnlock(ua), have: n > 0, status: TXT.owned(n), loot: false, part: 'armor', chapter: ch, origin: TXT.origin(ch, TXT.oriClear(ua)) });
  }
  for (const [lid, it] of Object.entries(gd.loot?.items ?? {})) {
    const have = !!sv.loot?.[lid];
    const leader = gd.enemies[it.leader]?.name ?? it.leader;
    out.push({ icon: lid, name: it.name, cat: `${TXT.lootTag} · ${gd.loot.slots[it.slot]}`, desc: it.desc, src: have ? it.lore : TXT.condLoot(leader), have, status: have && sv.lootEquip?.[lid] ? tl('{0} 장착 중', [gd.heroes[sv.lootEquip[lid]]?.name ?? '']) : '', loot: true, part: it.slot === 'weapon' ? 'weapon' : it.slot === 'armor' ? 'armor' : 'treasure', chapter: leaderCh(it.leader), origin: TXT.origin(leaderCh(it.leader), TXT.oriDuel(leader)) });
  }
  return out;
}


/** 도감 등록 수(적 + 장비): 천하 지도 도감 버튼 등 */
export function codexCount(gd: GameData): { got: number; all: number } {
  const sv = loadSave();
  const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
  const gear = gearEntries(gd);
  return { got: keys.filter((k) => sv.codex[k]).length + gear.filter((g) => g.have).length, all: keys.length + gear.length };
}

/** 도감 진입 인자: 1단 탭 + 적군 2단 필터(세력·병종) + 돌아갈 장면(기본 천하 지도) */
export type CodexTab = 'units' | 'heroes' | 'towers' | 'gear';
export interface CodexParams {
  tab?: CodexTab;
  faction?: string;
  troop?: string;
  /** 장비 2단 필터(all·weapon·armor·treasure) */
  part?: string;
  /** 장비 장 필터(all·1~5) */
  chap?: string;
  from?: string;
  fromData?: object;
}

/**
 * 도감(기획안 9장) 2단 구조.
 * 1단 = 적군 · 장수 · 망루 · 장비. 적군 안 2단 = 세력(황건군→동탁군→여포군→조조군→오군) + 병종 필터.
 */
export class CodexScene extends Phaser.Scene {
  private detail: Phaser.GameObjects.Container | null = null;
  private masks: Phaser.GameObjects.Graphics[] = [];
  private params: CodexParams = {};

  constructor() {
    super('codex');
  }

  preload() {
    const gd = this.registry.get('gameData') as GameData;
    preloadUnitSheets(this, gd);
    preloadTowerImages(this, gd);
    for (const [id, meta] of Object.entries(gd.sprites)) {
      if (meta.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
  }

  create(data: CodexParams = {}) {
    this.params = data;
    const tab = data.tab ?? 'units';
    const back = () => this.scene.start(data.from ?? 'menu', data.fromData);
    this.detail = null;
    this.masks = [];
    this.events.once('shutdown', () => this.masks.forEach((m) => m.destroy()));
    const gd = this.registry.get('gameData') as GameData;
    ensureUiTextures(this);
    ensureUnitAnims(this, gd);
    const sv = loadSave();
    if (this.textures.exists('menu_1-1')) this.add.image(W / 2, H / 2, 'menu_1-1').setDisplaySize(W, H).setAlpha(0.18);
    this.add.rectangle(W / 2, H / 2, W, H, C.ink, 0.88);
    if (this.textures.exists('ui_lacquer')) this.add.tileSprite(0, 0, W, 66, 'ui_lacquer').setOrigin(0);
    this.add.rectangle(0, 0, W, 66, C.ink2, 0.5).setOrigin(0);
    this.add.rectangle(0, 66, W, 1.5, C.gold, 0.8).setOrigin(0);
    const keys = Object.keys(gd.enemies).filter((k) => gd.enemies[k].report);
    const got = keys.filter((k) => sv.codex[k]).length;
    this.add.text(28, 33, '圖鑑', { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5);
    const gear = gearEntries(gd);
    const gearGot = gear.filter((g) => g.have).length;
    // 1단 대분류 탭: 적군 / 장수 / 망루 / 장비
    const heroIds = xpRoster(gd);
    const tw = towerUnlockCount(gd);
    const tabs: [CodexTab, string][] = [
      ['units', TXT.tabUnits(got, keys.length)],
      ['heroes', TXT.tabHeroesN(heroIds.length, heroIds.length)],
      ['towers', TXT.tabTowersN(tw.got, tw.all)],
      ['gear', TXT.tabGear(gearGot, gear.length)],
    ];
    tabs.forEach(([k, label], i) => {
      new UiButton(this, 100 + i * 162, 33, 152, 38, label, () => k !== tab && this.scene.restart({ ...data, tab: k }), { origin: 'left', size: 15, depth: 5, tone: k === tab ? 'gold' : 'ink' });
    });
    const cc = codexCount(gd);
    // 지금 열린 범위 + 전체(미해금 장이 남아 있으면 총수는 ??로 숨김)
    this.add.text(W - 28, 33, `${TXT.total(cc.got, cc.all)}  ·  ${TXT.grand(cc.got)}`, { fontFamily: FONT, fontSize: '15px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(1, 0.5);
    const hint = { units: TXT.hintUnits, heroes: TXT.hintHeroes, towers: TXT.hintTowers, gear: TXT.hintGear }[tab];
    fitText(this.add.text(W - 28, H - 40, hint, { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(1, 0.5), W - 300);
    new UiButton(this, 28, H - 40, 220, 42, tl('← 돌아가기 (ESC)'), back, { origin: 'left', size: 16, depth: 5 });
    this.input.keyboard?.on('keydown-ESC', () => (this.detail ? this.close() : back()));
    if (tab === 'gear') this.drawGear(gear);
    else if (tab === 'heroes') this.drawHeroes(gd);
    else if (tab === 'towers') {
      const root = this.add.container(0, 0).setDepth(2);
      drawTowerTab(this, root, gd, null, 40, 124, W - 80, 440, () => this.scene.restart({ ...data, tab: 'towers' }));
      this.add.text(40, 86, TXT.tabTowers, { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.gold, fontStyle: 'bold' }).setDepth(3);
    } else this.drawUnits(gd, keys);
  }

  /** 적군 탭: 2단(세력 칩 + 진행도, 병종 필터) + 카드 5열 */
  private drawUnits(gd: GameData, keys: string[]) {
    const sv = loadSave();
    const data = this.params;
    const byFac = (fid: string) => keys.filter((k) => factionOf(gd.enemies[k]) === fid);
    const open = (fid: string) => byFac(fid).length > 0;
    const fac = FACTIONS.find((f) => f.id === data.faction) ?? FACTIONS.find((f) => open(f.id)) ?? FACTIONS[0];
    const troop = TROOPS.some((t) => t.id === data.troop) ? data.troop! : 'all';
    const go = (p: Partial<CodexParams>) => this.scene.restart({ ...data, tab: 'units', faction: fac.id, troop, ...p });

    // ── 2단-1: 세력 칩(해금 순) ──
    const FW = 152;
    const FH = 44;
    const fy = 78;
    FACTIONS.forEach((f, i) => {
      const x = 40 + i * (FW + 8);
      const isOpen = open(f.id);
      const sel = f.id === fac.id;
      const list = byFac(f.id);
      const n = list.filter((k) => sv.codex[k]).length;
      const bg = this.add.rectangle(x, fy, FW, FH, sel ? 0x5a4520 : isOpen ? C.ink2 : 0x14110d, sel ? 0.95 : 0.85).setOrigin(0).setStrokeStyle(sel ? 2 : 1, sel ? C.goldHi : isOpen ? 0x8a6a28 : 0x3a3026).setDepth(2);
      this.add.text(x + 10, fy + FH / 2, f.hanja, { fontFamily: FONT_TITLE, fontSize: '18px', color: sel ? CSS.gold : isOpen ? '#c9a24f' : '#5a5040', fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3);
      const tx = x + 14 + (f.hanja.length > 1 ? 40 : 22);
      fitText(this.add.text(tx, fy + 6, f.name, { fontFamily: FONT_TITLE, fontSize: '15px', color: isOpen ? '#fff4d0' : CSS.mute, fontStyle: 'bold' }).setDepth(3), x + FW - 8 - tx);
      fitText(this.add.text(tx, fy + 26, isOpen ? TXT.found(n, list.length) : `🔒 ${TXT.factionLock(f.short)}`, { fontFamily: FONT, fontSize: '11px', color: isOpen ? CSS.jade : '#8a4a3a', fontStyle: 'bold' }).setDepth(3), x + FW - 8 - tx);
      if (!sel) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.9));
        bg.on('pointerout', () => bg.setFillStyle(isOpen ? C.ink2 : 0x14110d, 0.85));
        bg.on('pointerdown', () => go({ faction: f.id, troop: 'all' }));
      }
    });
    // 세력 진행도 막대(오른쪽)
    const list = byFac(fac.id);
    const seenN = list.filter((k) => sv.codex[k]).length;
    const px = 40 + 5 * (FW + 8) + 24;
    const pw = W - 40 - px;
    this.add.text(px, fy + 4, TXT.progress(fac.name), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setDepth(3);
    this.add.text(px + pw, fy + 2, list.length ? TXT.found(seenN, list.length) : '—', { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(3);
    this.add.rectangle(px, fy + 28, pw, 10, C.hpBg, 0.9).setOrigin(0).setStrokeStyle(1, 0x5a4a2a).setDepth(3);
    if (list.length && seenN) this.add.rectangle(px + 1, fy + 29, (pw - 2) * (seenN / list.length), 8, C.gold, 1).setOrigin(0).setDepth(3);

    // ── 2단-2: 병종 필터(잠긴 세력은 숨김) ──
    const ty = 130;
    const chips = open(fac.id) ? [{ id: 'all', name: TXT.all, glyph: '全', color: 0x5a4520 }, ...TROOPS] : [];
    const CWd = 128;
    chips.forEach((t, i) => {
      const x = 40 + i * (CWd + 6);
      const n = t.id === 'all' ? list.length : list.filter((k) => troopOf(gd.enemies[k]) === t.id).length;
      const sel = t.id === troop;
      const bg = this.add.rectangle(x, ty, CWd, 28, sel ? 0x5a4520 : C.ink2, sel ? 0.95 : 0.8).setOrigin(0).setStrokeStyle(sel ? 2 : 1, sel ? C.goldHi : 0x4a3c26).setDepth(2);
      this.add.rectangle(x + 4, ty + 4, 20, 20, t.color, n ? 1 : 0.4).setOrigin(0).setStrokeStyle(1, C.gold, n ? 0.8 : 0.3).setDepth(3);
      this.add.text(x + 14, ty + 14, t.glyph, { fontFamily: FONT_TITLE, fontSize: '13px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      fitText(this.add.text(x + 30, ty + 14, `${t.name} ${n}`, { fontFamily: FONT, fontSize: '13px', color: sel ? '#fff1c8' : n ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3), CWd - 34);
      if (!sel) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.9));
        bg.on('pointerout', () => bg.setFillStyle(C.ink2, 0.8));
        bg.on('pointerdown', () => go({ troop: t.id }));
      }
    });

    // ── 카드 ──
    const gy = 170;
    if (!open(fac.id)) {
      const { bg } = frame(this, W / 2 - 330, gy + 70, 660, 220, { depth: 1, alpha: 0.7, accent: C.ink3, fill: C.ink });
      void bg;
      this.add.text(W / 2, gy + 130, fac.hanja, { fontFamily: FONT_TITLE, fontSize: '54px', color: '#4a4032', fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
      this.add.text(W / 2, gy + 196, TXT.factionLockedTitle(fac.name), { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
      this.add.text(W / 2, gy + 232, TXT.factionLockedBody(fac.chapter), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0.5).setDepth(3);
      return;
    }
    const order = ['inf', 'arc', 'cav', 'mys', 'leader', 'boss'];
    const shown = list.filter((k) => troop === 'all' || troopOf(gd.enemies[k]) === troop);
    shown.sort((a, b) => order.indexOf(troopOf(gd.enemies[a])) - order.indexOf(troopOf(gd.enemies[b])) || keys.indexOf(a) - keys.indexOf(b));
    if (!shown.length) {
      this.add.text(W / 2, gy + 200, TXT.emptyTroop, { fontFamily: FONT, fontSize: '16px', color: CSS.mute }).setOrigin(0.5);
      return;
    }
    const CW = 226;
    const CH = 150;
    shown.forEach((k, i) => {
      const d = gd.enemies[k];
      const seen = !!sv.codex[k];
      const tr = TROOPS.find((t) => t.id === troopOf(d)) ?? TROOPS[0];
      const big = tr.id === 'leader' || tr.id === 'boss';
      const x = 43 + (i % 5) * (CW + 16);
      const y = gy + Math.floor(i / 5) * (CH + 10);
      const accent = !seen ? C.ink3 : tr.id === 'boss' ? C.vermHi : big ? C.goldHi : C.gold;
      const { bg } = frame(this, x, y, CW, CH, { depth: 1, alpha: seen ? 0.92 : 0.6, accent, fill: seen ? C.ink2 : C.ink });
      enemyIcon(this, k, d, x + CW / 2, y + 56, big ? 27 : 25, seen).setDepth(3);
      // 병종 아이콘(왼쪽 위)
      if (seen) {
        this.add.rectangle(x + 8, y + 8, 22, 22, tr.color, 1).setOrigin(0).setStrokeStyle(1, C.goldHi, 0.8).setDepth(3);
        this.add.text(x + 19, y + 19, tr.glyph, { fontFamily: FONT_TITLE, fontSize: '14px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
        fitText(this.add.text(x + 34, y + 19, tr.name, { fontFamily: FONT, fontSize: '12px', color: big ? '#f0a890' : CSS.dim, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3), 60);
        if (d.power) this.add.text(x + CW - 10, y + 19, tl('무력 {0}', [d.power]), { fontFamily: FONT, fontSize: '12px', color: CSS.gold }).setOrigin(1, 0.5).setDepth(3);
      }
      fitText(this.add.text(x + CW / 2, y + 108, seen ? d.name : '???', { fontFamily: FONT_TITLE, fontSize: '19px', color: seen ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3), CW - 20);
      // 약점 망루
      const weak = seen ? (d.report?.weak ?? []).filter((f) => FAMILY_STYLE[f]) : [];
      if (!seen) this.add.text(x + CW / 2, y + 133, tl('미발견'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setOrigin(0.5).setDepth(3);
      else if (weak.length) {
        const lab = this.add.text(0, y + 133, TXT.weak, { fontFamily: FONT, fontSize: '12px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3);
        const itemW = (f: keyof typeof FAMILY_STYLE) => {
          const t = this.add.text(0, 0, FAMILY_STYLE[f].name, { fontFamily: FONT, fontSize: '12px' });
          const tw = t.width;
          t.destroy();
          return 26 + tw + 10;
        };
        const total = lab.width + 8 + weak.reduce((a, f) => a + itemW(f), 0) - 10;
        let bx = x + CW / 2 - total / 2;
        lab.setX(bx);
        bx += lab.width + 8;
        for (const f of weak) {
          const st = FAMILY_STYLE[f];
          this.add.rectangle(bx, y + 133, 20, 20, st.color).setOrigin(0, 0.5).setStrokeStyle(1, C.goldHi).setDepth(3);
          this.add.text(bx + 10, y + 133, st.short, { fontFamily: FONT, fontSize: '12px', color: '#fff', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
          const nm = this.add.text(bx + 26, y + 133, st.name, { fontFamily: FONT, fontSize: '12px', color: CSS.paper }).setOrigin(0, 0.5).setDepth(3);
          bx += 26 + nm.width + 10;
        }
      }
      if (seen) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.6));
        bg.on('pointerout', () => bg.setFillStyle(C.ink2, 0.5));
        bg.on('pointerdown', () => this.show(gd, k));
      }
    });
  }

  /** 장수 탭: 3형제(+경험치가 있는 장수) 카드. 초상·레벨·경험치·능력치·무기·스킬·주전기 */
  private drawHeroes(gd: GameData) {
    const sv = loadSave();
    const ids = xpRoster(gd);
    const n = Math.max(3, ids.length);
    const GAP = 20;
    const CW = Math.floor((W - 80 - GAP * (n - 1)) / n);
    const CH = 556;
    const y = 86;
    const lead = sv.mainHero ?? null;
    ids.forEach((id, i) => {
      const h = gd.heroes[id];
      const x = 40 + i * (CW + GAP);
      const isLead = id === lead;
      const col = typeof h.color === 'number' ? h.color : parseInt(String(h.color).replace('#', ''), 16);
      frame(this, x, y, CW, CH, { depth: 1, alpha: 0.92, accent: isLead ? C.vermHi : C.gold, fill: C.ink2 });
      // 초상(대기 자세)
      const ph = 230;
      this.add.rectangle(x + 12, y + 12, CW - 24, ph, 0x120f0c, 0.9).setOrigin(0).setDepth(2);
      this.add.rectangle(x + 12, y + 12 + ph - 4, CW - 24, 4, col).setOrigin(0).setDepth(3);
      if (this.textures.exists(`hero_${id}`)) {
        const meta = gd.sprites[id];
        const sp = this.add.sprite(x + CW / 2, y + 12 + ph - 6, `hero_${id}`, h.idleFrame ?? 0).setOrigin(meta.origin.x, meta.origin.y).setScale(Math.max(0.72, meta.displayScale ?? 0.5) * 1.02).setDepth(3);
        const mg = this.make.graphics({}, false).fillRect(x + 12, y + 12, CW - 24, ph);
        sp.setMask(mg.createGeometryMask());
        this.masks.push(mg);
      } else this.add.circle(x + CW / 2, y + 12 + ph / 2, 60, col).setDepth(3);
      if (isLead) this.add.text(x + CW - 20, y + 22, TXT.mainTag, { fontFamily: FONT_TITLE, fontSize: '14px', color: '#fbe3da', fontStyle: 'bold', backgroundColor: '#8a2a1f', padding: { x: 7, y: 3 } }).setOrigin(1, 0).setDepth(4);
      // 이름·역할
      let ty = y + ph + 24;
      const nm = this.add.text(x + 20, ty, h.name, { fontFamily: FONT_TITLE, fontSize: '26px', color: CSS.gold, fontStyle: 'bold' }).setDepth(3);
      fitText(this.add.text(x + 28 + nm.width, ty + 10, `${h.title} · ${h.role}`, { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setDepth(3), CW - 48 - nm.width);
      // 레벨·경험치
      ty += 42;
      const xp = xpOf(id);
      const lv = levelFromXp(gd, xp);
      const span = xpSpan(gd, xp);
      this.add.rectangle(x + 20, ty, 44, 24, C.verm, 1).setOrigin(0).setDepth(3);
      this.add.text(x + 42, ty + 12, TXT.lv(lv), { fontFamily: FONT, fontSize: '13px', color: '#fbeee0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      const bx = x + 74;
      const bw = CW - 74 - 20;
      this.add.rectangle(bx, ty + 14, bw, 10, C.hpBg, 0.9).setOrigin(0).setStrokeStyle(1, 0x5a4a2a).setDepth(3);
      const r = span ? Math.min(1, (xp - span[0]) / Math.max(1, span[1] - span[0])) : 1;
      if (r > 0) this.add.rectangle(bx + 1, ty + 15, (bw - 2) * r, 8, C.jadeHi, 1).setOrigin(0).setDepth(3);
      this.add.text(bx + bw, ty + 10, span ? TXT.xp(xp, span[1]) : TXT.xpMax(xp), { fontFamily: FONT, fontSize: '11px', color: CSS.dim }).setOrigin(1, 1).setDepth(3);
      // 능력치(현재 레벨 기본값, 장비·주전 보정 제외)
      ty += 38;
      const g = 1 + gd.heroRules.levelGrowth * (lv - 1);
      fitText(this.add.text(x + 20, ty, TXT.stats(h.might, Math.round(h.hp * g), `${Math.round(h.dmgMin * g)}~${Math.round(h.dmgMax * g)}`), { fontFamily: FONT, fontSize: '14px', color: CSS.paper }).setDepth(3), CW - 40);
      ty += 26;
      const w = gd.gear.weapons[id];
      if (w) fitText(this.add.text(x + 20, ty, TXT.weaponLine(w.name, sv.forge[id] ?? 0, w.levels.length), { fontFamily: FONT, fontSize: '14px', color: CSS.paper }).setDepth(3), CW - 40);
      ty += 26;
      this.add.text(x + 20, ty, TXT.skills(h.skills.map((s) => s.name).join(' · ')), { fontFamily: FONT, fontSize: '13px', color: CSS.dim, wordWrap: { width: CW - 40, useAdvancedWrap: true } }).setDepth(3);
      // 주전기
      const bn = gd.heroRules.lead?.banners[id];
      if (bn) {
        const by = y + CH - 114;
        this.add.rectangle(x + 14, by, CW - 28, 100, isLead ? 0x3a1a14 : 0x17130f, 0.95).setOrigin(0).setStrokeStyle(isLead ? 2 : 1, isLead ? C.vermHi : 0x4a3c26).setDepth(2);
        const role = this.add.text(x + CW - 26, by + 13, bn.role, { fontFamily: FONT, fontSize: '12px', color: isLead ? '#f0a890' : CSS.mute }).setOrigin(1, 0).setDepth(3);
        fitText(this.add.text(x + 26, by + 10, TXT.banner(bn.name), { fontFamily: FONT_TITLE, fontSize: '17px', color: isLead ? CSS.gold : CSS.dim, fontStyle: 'bold' }).setDepth(3), CW - 52 - role.width - 12);
        const desc = this.add.text(x + 26, by + 36, bn.desc, { fontFamily: FONT, fontSize: '13px', color: isLead ? CSS.paper : CSS.mute, wordWrap: { width: CW - 52, useAdvancedWrap: true } }).setDepth(3);
        this.add.text(x + 26, Math.max(by + 72, desc.y + desc.height + 4), isLead ? TXT.bannerOn : TXT.bannerOff, { fontFamily: FONT, fontSize: '11px', color: isLead ? CSS.jade : CSS.mute, fontStyle: 'bold' }).setDepth(3);
      }
    });
  }

  /** 장비 탭: 2단 필터(부위 · 장) + 진행도 + 카드 4열. 미획득은 흐린 그림 + ??? + 획득 조건. 미해금 장은 🔒·수 비공개 */
  private drawGear(all: GearEntry[]) {
    const data = this.params;
    const openCh = (id: string) => all.some((g) => g.chapter === id);
    const chap = CHAPTERS.some((c) => c.id === data.chap && openCh(c.id)) ? data.chap! : 'all';
    const base = chap === 'all' ? all : all.filter((g) => g.chapter === chap);
    const parts = GEAR_PARTS;
    const part = parts.some((p) => p.id === data.part) ? data.part! : 'all';
    const inPart = (id: string) => (id === 'all' ? base : base.filter((g) => g.part === id));
    const go = (p: Partial<CodexParams>) => this.scene.restart({ ...data, tab: 'gear', part, chap, ...p });
    const chip = (x: number, y: number, w: number, h: number, sel: boolean, open: boolean, onClick: () => void) => {
      const bg = this.add.rectangle(x, y, w, h, sel ? 0x5a4520 : open ? C.ink2 : 0x14110d, sel ? 0.95 : 0.8).setOrigin(0).setStrokeStyle(sel ? 2 : 1, sel ? C.goldHi : open ? 0x4a3c26 : 0x2a241d).setDepth(2);
      if (!sel && open) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.9));
        bg.on('pointerout', () => bg.setFillStyle(C.ink2, 0.8));
        bg.on('pointerdown', onClick);
      }
    };
    // ── 2단-1: 부위 칩 ──
    const fy = 78;
    const PW = 176;
    parts.forEach((p, i) => {
      const x = 40 + i * (PW + 8);
      const l = inPart(p.id);
      const n = l.filter((g) => g.have).length;
      const sel = p.id === part;
      chip(x, fy, PW, 36, sel, true, () => go({ part: p.id }));
      this.add.rectangle(x + 6, fy + 6, 24, 24, p.color, 1).setOrigin(0).setStrokeStyle(1, C.gold, 0.8).setDepth(3);
      this.add.text(x + 18, fy + 18, p.glyph, { fontFamily: FONT_TITLE, fontSize: '15px', color: '#fff4d0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      fitText(this.add.text(x + 38, fy + 18, `${p.name} ${n}/${l.length}`, { fontFamily: FONT, fontSize: '14px', color: sel ? '#fff1c8' : CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3), PW - 44);
    });
    // ── 2단-2: 장 칩(열린 장만 수 표시, 미해금 🔒) ──
    const cy = 120;
    const CHW = 128;
    [{ id: 'all', name: TXT.all }, ...CHAPTERS].forEach((c, i) => {
      const x = 40 + i * (CHW + 6);
      const open = c.id === 'all' || openCh(c.id);
      const l = c.id === 'all' ? all : all.filter((g) => g.chapter === c.id);
      const sel = c.id === chap;
      chip(x, cy, CHW, 28, sel, open, () => go({ chap: c.id }));
      const label = open ? `${c.name} ${l.filter((g) => g.have).length}/${l.length}` : `🔒 ${c.name}`;
      fitText(this.add.text(x + CHW / 2, cy + 14, label, { fontFamily: FONT, fontSize: '13px', color: sel ? '#fff1c8' : open ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3), CHW - 10);
    });
    // 선택 범위 진행도 막대(오른쪽)
    const list = inPart(part);
    const got = list.filter((g) => g.have).length;
    const cur = parts.find((p) => p.id === part)!;
    const px = 40 + parts.length * (PW + 8) + 24;
    const pw = W - 40 - px;
    const scope = `${chap === 'all' ? '' : `${CHAPTERS.find((c) => c.id === chap)!.name} `}${cur.id === 'all' ? TXT.gearAll : cur.name}`;
    this.add.text(px, fy - 2, TXT.progress(scope), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setDepth(3);
    this.add.text(px + pw, fy - 4, TXT.gotOf(got, list.length), { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(3);
    this.add.rectangle(px, fy + 22, pw, 10, C.hpBg, 0.9).setOrigin(0).setStrokeStyle(1, 0x5a4a2a).setDepth(3);
    if (list.length && got) this.add.rectangle(px + 1, fy + 23, (pw - 2) * (got / list.length), 8, C.gold, 1).setOrigin(0).setDepth(3);
    this.add.text(W - 40, cy + 14, TXT.chapLocked, { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setOrigin(1, 0.5).setDepth(3);
    // 정렬: 장 → 무기 → 방어구 → 보물(같은 부위 안에서는 기본 장비 → 전리품)
    const order = ['weapon', 'armor', 'treasure'];
    const shown = [...list].sort((a, b) => Number(a.chapter) - Number(b.chapter) || order.indexOf(a.part) - order.indexOf(b.part) || Number(a.loot) - Number(b.loot));
    const CW = 286;
    const CH = 236;
    shown.forEach((g, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = 40 + col * (CW + 13);
      const y = 160 + row * (CH + 10);
      const accent = !g.have ? C.ink3 : g.loot ? C.vermHi : C.gold;
      frame(this, x, y, CW, CH, { depth: 1, alpha: g.have ? 0.92 : 0.6, accent, fill: g.have ? C.ink2 : C.ink });
      // 획득처(왼쪽 위) · 상태(오른쪽 위)
      const stT = g.have && g.status ? this.add.text(x + CW - 12, y + 10, g.status, { fontFamily: FONT, fontSize: '12px', color: CSS.jade, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(3) : null;
      fitText(this.add.text(x + 12, y + 9, g.origin, { fontFamily: FONT, fontSize: '12px', color: '#fbe3da', fontStyle: 'bold', backgroundColor: g.loot ? '#8a2a1f' : '#4a3a20', padding: { x: 5, y: 2 } }).setDepth(3), CW - 36 - (stT?.width ?? 0));
      itemIcon(this, x + CW / 2, y + 74, g.icon, 88, { dim: !g.have, active: g.have, depth: 3 });
      if (!g.have) this.add.text(x + CW / 2, y + 74, '?', { fontFamily: FONT_TITLE, fontSize: '40px', color: CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      fitText(this.add.text(x + CW / 2, y + 134, g.have ? g.name : TXT.unknown, { fontFamily: FONT_TITLE, fontSize: '19px', color: g.have ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3), CW - 20);
      this.add.text(x + CW / 2, y + 156, g.cat, { fontFamily: FONT, fontSize: '13px', color: CSS.gold }).setOrigin(0.5).setDepth(3);
      if (g.have) this.add.text(x + CW / 2, y + 174, g.desc, { fontFamily: FONT, fontSize: '13px', color: CSS.jade, align: 'center', wordWrap: { width: CW - 28, useAdvancedWrap: true } }).setOrigin(0.5, 0).setDepth(3);
      this.add.text(x + CW / 2, y + CH - 12, g.src, { fontFamily: FONT, fontSize: '12px', color: CSS.dim, align: 'center', wordWrap: { width: CW - 28, useAdvancedWrap: true } }).setOrigin(0.5, 1).setDepth(3);
    });
  }

  private show(gd: GameData, k: string) {
    this.close();
    const pw = 780;
    const body = reportBody(this, k, gd.enemies[k], 0, 0, pw);
    const ph = body.h + 110;
    const px = W / 2 - pw / 2;
    const py = H / 2 - ph / 2;
    const ui = this.add.container(0, 0).setDepth(10);
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', () => this.close());
    ui.add(dim);
    ui.add(themedPanel(this, px, py, pw, ph, gd.enemies[k].kind === '보스' ? C.vermHi : C.gold));
    ui.add(this.add.text(px + 20, py + 23, TXT.unitDetail, { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5));
    ui.add(this.add.container(px + 10, py + 58, body.objs));
    ui.add(this.add.text(W / 2, py + ph - 24, tl('닫기 (클릭·ESC)'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0.5));
    this.detail = ui;
  }

  private close() {
    this.detail?.destroy();
    this.detail = null;
  }
}

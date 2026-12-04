import Phaser from 'phaser';
import type { GameData } from '../types';
import { enemyIcon, ensureUnitAnims, preloadUnitSheets, reportBody, themedPanel } from '../game/report';
import { gearUnlocked, loadSave } from '../game/save';
import { itemIcon } from '../ui/itemIcons';
import { C, CSS, FONT, FONT_TITLE, UiButton, ensureUiTextures, fitText, frame } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const H = 720;

/** 도감 문구(다국어화 때 이 표만 옮기면 됨) */
const TXT = {
  tabUnits: (got: number, all: number) => tl('황건군 {0}/{1}', [got, all]),
  tabGear: (got: number, all: number) => tl('장비 {0}/{1}', [got, all]),
  hintUnits: tl('전투에서 처음 만난 적이 적 정보 카드로 등록됩니다'),
  hintGear: tl('무기 단련·갑옷·일기토 전리품으로 얻은 장비가 등록됩니다'),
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
  srcArmor: (stage: string) => tl('{0} 첫 클리어 보상', [stage]),
};

interface GearEntry {
  icon: string;
  name: string;
  cat: string;
  desc: string;
  src: string;
  have: boolean;
  status: string;
  loot: boolean;
}

/** 장비 목록: 3형제 무기 → 갑옷 → 일기토 전리품(loot.json 순서) */
export function gearEntries(gd: GameData): GearEntry[] {
  const sv = loadSave();
  const unlocked = gearUnlocked(gd);
  const ua = gd.gear.unlockAfter;
  const out: GearEntry[] = [];
  for (const [hid, w] of Object.entries(gd.gear.weapons)) {
    const lv = sv.forge[hid] ?? 0;
    out.push({ icon: `weapon_${hid}`, name: w.name, cat: TXT.heroWeapon(gd.heroes[hid]?.name ?? hid), desc: w.levels[Math.max(0, lv - 1)]?.desc ?? '', src: unlocked ? TXT.srcForge : TXT.condUnlock(ua), have: unlocked, status: TXT.forge(lv, w.levels.length), loot: false });
  }
  for (const [aid, a] of Object.entries(gd.gear.armors)) {
    const n = sv.armors[aid] ?? 0;
    out.push({ icon: `armor_${aid}`, name: a.name, cat: TXT.armor, desc: a.desc, src: n > 0 ? TXT.srcArmor(ua) : TXT.condUnlock(ua), have: n > 0, status: TXT.owned(n), loot: false });
  }
  for (const [lid, it] of Object.entries(gd.loot?.items ?? {})) {
    const have = !!sv.loot?.[lid];
    const leader = gd.enemies[it.leader]?.name ?? it.leader;
    out.push({ icon: lid, name: it.name, cat: `${TXT.lootTag} · ${gd.loot.slots[it.slot]}`, desc: it.desc, src: have ? it.lore : TXT.condLoot(leader), have, status: have && sv.lootEquip?.[lid] ? tl('{0} 장착 중', [gd.heroes[sv.lootEquip[lid]]?.name ?? '']) : '', loot: true });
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

/** 도감 진입 인자: 탭 + 돌아갈 장면(기본 천하 지도) */
export interface CodexParams {
  tab?: 'units' | 'gear';
  from?: string;
  fromData?: object;
}

/** 도감(기획안 9장): 유닛 탭(적 정보 카드로 등록한 적) + 장비 탭(무기·갑옷·보물). 초상은 전투와 같은 동작 스프라이트 */
export class CodexScene extends Phaser.Scene {
  private detail: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('codex');
  }

  preload() {
    preloadUnitSheets(this, this.registry.get('gameData') as GameData);
  }

  create(data: CodexParams = {}) {
    const tab = data.tab ?? 'units';
    const back = () => this.scene.start(data.from ?? 'menu', data.fromData);
    this.detail = null;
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
    // 탭: 황건군 / 장비
    const tabs: ['units' | 'gear', string][] = [
      ['units', TXT.tabUnits(got, keys.length)],
      ['gear', TXT.tabGear(gearGot, gear.length)],
    ];
    tabs.forEach(([k, label], i) => {
      new UiButton(this, 100 + i * 176, 33, 166, 38, label, () => k !== tab && this.scene.restart({ ...data, tab: k }), { origin: 'left', size: 15, depth: 5, tone: k === tab ? 'gold' : 'ink' });
    });
    this.add.text(W - 28, 33, tab === 'units' ? TXT.hintUnits : TXT.hintGear, { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(1, 0.5);
    new UiButton(this, 28, H - 40, 220, 42, tl('← 돌아가기 (ESC)'), back, { origin: 'left', size: 16, depth: 5 });
    this.input.keyboard?.on('keydown-ESC', () => (this.detail ? this.close() : back()));
    if (tab === 'gear') {
      this.drawGear(gear);
      return;
    }
    const order = ['일반', '적장', '보스'];
    keys.sort((a, b) => order.indexOf(gd.enemies[a].kind) - order.indexOf(gd.enemies[b].kind));
    keys.forEach((k, i) => {
      const d = gd.enemies[k];
      const seen = !!sv.codex[k];
      const big = d.kind !== '일반';
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 40 + col * 242;
      const y = 88 + row * 172;
      const accent = !seen ? C.ink3 : d.kind === '보스' ? C.vermHi : big ? C.goldHi : C.gold;
      const { bg } = frame(this, x, y, 226, 158, { depth: 1, alpha: seen ? 0.92 : 0.6, accent, fill: seen ? C.ink2 : C.ink });
      enemyIcon(this, k, d, x + 113, y + 62, big ? 30 : 27, seen).setDepth(3);
      if (big && seen) this.add.text(x + 12, y + 10, tl(d.kind), { fontFamily: FONT, fontSize: '12px', color: '#fbe3da', backgroundColor: d.kind === '보스' ? '#7a1f1f' : '#8a2a1f', padding: { x: 5, y: 2 } }).setDepth(3);
      fitText(this.add.text(x + 113, y + 118, seen ? d.name : '???', { fontFamily: FONT_TITLE, fontSize: '20px', color: seen ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3), 206);
      this.add.text(x + 113, y + 141, seen ? `${tl(d.kind)}${d.power ? tl(' · 무력 {0}', [d.power]) : ''}` : tl('미발견'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5).setDepth(3);
      if (seen) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerover', () => bg.setFillStyle(C.ink3, 0.6));
        bg.on('pointerout', () => bg.setFillStyle(C.ink2, 0.5));
        bg.on('pointerdown', () => this.show(gd, k));
      }
    });
  }

  /** 장비 카드 4열. 미획득은 흐린 그림 + ??? + 획득 조건 */
  private drawGear(list: GearEntry[]) {
    const CW = 286;
    const CH = 270;
    list.forEach((g, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = 40 + col * (CW + 13);
      const y = 88 + row * (CH + 14);
      const accent = !g.have ? C.ink3 : g.loot ? C.vermHi : C.gold;
      frame(this, x, y, CW, CH, { depth: 1, alpha: g.have ? 0.92 : 0.6, accent, fill: g.have ? C.ink2 : C.ink });
      if (g.loot && g.have) this.add.text(x + 12, y + 10, TXT.lootTag, { fontFamily: FONT, fontSize: '12px', color: '#fbe3da', backgroundColor: '#8a2a1f', padding: { x: 5, y: 2 } }).setDepth(3);
      if (g.have && g.status) this.add.text(x + CW - 12, y + 12, g.status, { fontFamily: FONT, fontSize: '12px', color: CSS.jade, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(3);
      itemIcon(this, x + CW / 2, y + 78, g.icon, 104, { dim: !g.have, active: g.have, depth: 3 });
      if (!g.have) this.add.text(x + CW / 2, y + 78, '?', { fontFamily: FONT_TITLE, fontSize: '40px', color: CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      this.add.text(x + CW / 2, y + 148, g.have ? g.name : TXT.unknown, { fontFamily: FONT_TITLE, fontSize: '20px', color: g.have ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
      this.add.text(x + CW / 2, y + 172, g.cat, { fontFamily: FONT, fontSize: '13px', color: CSS.gold }).setOrigin(0.5).setDepth(3);
      if (g.have) this.add.text(x + CW / 2, y + 196, g.desc, { fontFamily: FONT, fontSize: '13px', color: CSS.jade, align: 'center', wordWrap: { width: CW - 28, useAdvancedWrap: true } }).setOrigin(0.5, 0).setDepth(3);
      this.add.text(x + CW / 2, y + CH - 14, g.src, { fontFamily: FONT, fontSize: '12px', color: CSS.dim, align: 'center', wordWrap: { width: CW - 28, useAdvancedWrap: true } }).setOrigin(0.5, 1).setDepth(3);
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
    ui.add(this.add.text(px + 20, py + 23, tl('圖鑑 · 유닛'), { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5));
    ui.add(this.add.container(px + 10, py + 58, body.objs));
    ui.add(this.add.text(W / 2, py + ph - 24, tl('닫기 (클릭·ESC)'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0.5));
    this.detail = ui;
  }

  private close() {
    this.detail?.destroy();
    this.detail = null;
  }
}

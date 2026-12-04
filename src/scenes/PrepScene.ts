import Phaser from 'phaser';
import { bgm } from '../game/audio';
import type { GameData, Loadout, StageDef } from '../types';
import { FAMILY_STYLE, FONT } from '../game/entities';
import { heroLoot, lootBonus, ownedLoot } from '../game/loot';
import { openLoot } from '../ui/lootDialog';
import { itemIcon } from '../ui/itemIcons';
import { isModalOpen } from '../ui/modal';
import { defaultLoadout, forge, forgeCost, gearUnlocked, loadSave, resetForge, writeSave } from '../game/save';
import { enemyIcon, ensureUnitAnims, preloadUnitSheets } from '../game/report';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures, fitText } from '../ui/theme';
import { currentDiff, diffDef } from '../game/difficulty';
import { deployPool, leadDeploy, restBrothers } from '../game/deploy';
import { TXT as TOWER_TXT, drawTowerTab, preloadTowerImages } from '../ui/towerTab';
import { battleLevel, chapterOf, levelFromXp, stageXpLog, xpOf, xpRoster, xpSpan } from '../game/growth';
import { tl } from '../i18n';

const W = 1280;
const H = 720;

/** 출진 준비(기획안 5-4·9장, v1.1 장비): 영웅 2명 · 계책 최대 3장 · 갑옷 장착·무기 단련 · 스테이지 첩보 */
export class PrepScene extends Phaser.Scene {
  private gd!: GameData;
  private stage!: StageDef;
  private lo!: Loadout;
  private root: Phaser.GameObjects.Container | null = null;
  private msg = '';
  private btns: UiButton[] = [];
  private masks: Phaser.GameObjects.Graphics[] = [];
  /** 상세 패널에 보이는 장수 */
  private focus: string | null = null;
  private tab: 'strat' | 'intel' | 'exp' = 'strat';
  /** 왼쪽 큰 탭: 장수(명부·상세) / 망루(4계열 현황) */
  private view: 'hero' | 'tower' = 'hero';
  private page = 0;

  constructor() {
    super('prep');
  }

  init(p: { stageId: string; loadout?: Loadout }) {
    this.gd = this.registry.get('gameData') as GameData;
    this.stage = this.gd.stages.find((s) => s.id === p.stageId)!;
    this.lo = p.loadout ? JSON.parse(JSON.stringify(p.loadout)) : defaultLoadout(this.gd, this.stage);
    this.msg = '';
    this.focus = null;
    this.tab = 'strat';
    this.view = 'hero';
    this.page = 0;
    this.btns = [];
    this.masks = [];
  }

  preload() {
    if (this.stage.background && !this.textures.exists(`menu_${this.stage.id}`)) this.load.image(`menu_${this.stage.id}`, this.stage.background);
    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (meta.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
    preloadUnitSheets(this, this.gd);
    preloadTowerImages(this, this.gd);
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'map');
    ensureUnitAnims(this, this.gd);
    const bgKey = `menu_${this.stage.id}`;
    if (this.textures.exists(bgKey)) this.add.image(W / 2, H / 2, bgKey).setDisplaySize(W, H).setAlpha(0.22);
    this.add.rectangle(W / 2, H / 2, W, H, 0x1b1713, this.textures.exists(bgKey) ? 0.86 : 1);
    this.render();
    // 전리품 창 등 모달이 떠 있으면 장면 키 무시(모달이 Esc·Enter 처리)
    this.input.keyboard?.on('keydown-ENTER', () => !isModalOpen(this) && this.go());
    this.input.keyboard?.on('keydown-ESC', () => !isModalOpen(this) && this.scene.start('menu'));
  }

  // ───────── 그리기 도우미 (모두 this.root 컨테이너 또는 this.btns 에 모아 다시 그릴 때 정리) ─────────
  private T(x: number, y: number, s: string, size = 14, color: string = CSS.paper, bold = false, wrap?: number, font = FONT) {
    const t = this.add.text(x, y, s, { fontFamily: font, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal', wordWrap: wrap ? { width: wrap, useAdvancedWrap: true } : undefined, lineSpacing: 3 });
    this.root!.add(t);
    return t;
  }

  /** 장비 아이콘(그림 없으면 false) */
  private I(x: number, y: number, id: string, size: number, o: { frame?: boolean; dim?: boolean; active?: boolean } = {}) {
    const objs = itemIcon(this, x, y, id, size, o);
    if (!objs) return false;
    for (const g of objs) this.root!.add(g);
    return true;
  }

  private R(x: number, y: number, w: number, h: number, fill: number, alpha = 1) {
    const r = this.add.rectangle(x, y, w, h, fill, alpha).setOrigin(0);
    this.root!.add(r);
    return r;
  }

  /** 칠기 패널 + 금 테두리 + (선택) 인장 제목 */
  private panel(x: number, y: number, w: number, h: number, seal?: string, title?: string, accent: number = C.gold) {
    const c = this.root!;
    c.add(this.add.tileSprite(x, y, w, h, 'ui_lacquer').setOrigin(0).setAlpha(0.95));
    c.add(this.add.rectangle(x, y, w, h, C.ink, 0.5).setOrigin(0));
    const g = this.add.graphics();
    drawFrame(g, x, y, w, h, accent);
    c.add(g);
    if (seal && title) {
      c.add(this.add.rectangle(x + 16, y + 14, 24, 24, C.verm).setOrigin(0).setStrokeStyle(1, 0xf3e9d2, 0.5));
      this.T(x + 28, y + 26, seal, 14, '#f8eedb', true, undefined, FONT_TITLE).setOrigin(0.5);
      this.T(x + 50, y + 14, title, 17, CSS.gold, true, undefined, FONT_TITLE);
    }
  }

  private B(x: number, y: number, w: number, h: number, label: string, cb: () => void, o: { tone?: 'ink' | 'gold' | 'jade' | 'verm'; size?: number; on?: boolean } = {}) {
    const b = new UiButton(this, x + w / 2, y + h / 2, w, h, label, cb, { depth: 5, tone: o.tone ?? 'ink', size: o.size ?? 14 });
    if (o.on === false) b.setEnabled(false);
    this.btns.push(b);
    return b;
  }

  /** 클릭 영역(투명) */
  private hit(x: number, y: number, w: number, h: number, cb: () => void, hover?: Phaser.GameObjects.Rectangle) {
    const z = this.add.rectangle(x, y, w, h, 0xffffff, 0.001).setOrigin(0).setInteractive({ useHandCursor: true });
    z.on('pointerdown', cb);
    if (hover) {
      z.on('pointerover', () => hover.setAlpha(1));
      z.on('pointerout', () => hover.setAlpha(0));
    }
    this.root!.add(z);
    return z;
  }

  /** 영웅 초상: 스프라이트 대기 프레임을 사각 틀 안에 잘라 표시(없으면 색 원) */
  private portrait(id: string, x: number, y: number, w: number, h: number, scale: number, dim = false) {
    const h0 = this.gd.heroes[id];
    const col = typeof h0.color === 'number' ? h0.color : parseInt(h0.color.replace('#', ''), 16);
    this.R(x, y, w, h, 0x120f0c, 0.9);
    this.R(x, y + h - 4, w, 4, col);
    if (this.textures.exists(`hero_${id}`)) {
      const meta = this.gd.sprites[id];
      const sp = this.add.sprite(x + w / 2, y + h - 6, `hero_${id}`, h0.idleFrame ?? 0).setOrigin(meta.origin.x, meta.origin.y).setScale((meta.displayScale ?? 0.5) * scale);
      const mg = this.make.graphics({}, false).fillRect(x, y, w, h);
      sp.setMask(mg.createGeometryMask());
      this.masks.push(mg);
      if (dim) sp.setTint(0x6a6258);
      this.root!.add(sp);
    } else this.root!.add(this.add.circle(x + w / 2, y + h / 2, Math.min(w, h) / 3, col));
  }

  private heroStats(id: string) {
    const gd = this.gd;
    const st = this.stage;
    const sv = loadSave();
    const h = gd.heroes[id];
    const bl = battleLevel(gd, st, id);
    const lvl = bl.level;
    const g = 1 + gd.heroRules.levelGrowth * (lvl - 1);
    const wl = (sv.forge[id] ?? 0) > 0 && st.gear ? gd.gear.weapons[id]?.levels[(sv.forge[id] ?? 1) - 1] : null;
    const armorId = this.lo.armor[id];
    const armor = armorId && st.gear ? gd.gear.armors[armorId] : null;
    const lb = lootBonus(gd, id); // 일기토 전리품(모든 스테이지)
    // 주전 제도: 단독 출전 보정(공격·HP), 장비 주전기 HP +10%
    const ld = leadDeploy(gd, st);
    const lr = gd.heroRules.lead;
    const solo = ld && ld.d.count === 1 && id === ld.lead && lr ? { atk: lr.soloAtk[id] ?? 1, hp: lr.soloHp } : { atk: 1, hp: 1 };
    const bhp = ld && id === ld.lead ? lr?.banners[id]?.hpMult ?? 1 : 1;
    const atk = (1 + (wl?.atk ?? 0) + lb.atk) * g * solo.atk;
    return {
      lvl,
      bl,
      hp: Math.round(h.hp * g * solo.hp * bhp * (1 + lb.hp)),
      atk: `${Math.round(h.dmgMin * atk)}~${Math.round(h.dmgMax * atk)}`,
      aspd: h.attackSpeed,
      armor: Math.round((h.armor + (armor?.armorAdd ?? 0) + lb.armor) * 100),
      speed: Math.round(h.speed * (armor?.speedMult ?? 1)),
      wl,
      armorName: armor?.name ?? null,
    };
  }

  /** 영웅의 이 스테이지 출전 상태 */
  private heroState(id: string): 'picked' | 'fixed' | 'pickable' | 'reinf' | 'out' | 'lead' | 'late' {
    const st = this.stage;
    const ld = leadDeploy(this.gd, st);
    if (ld) {
      // 주전 제도: 주전 고정, 남은 형제는 원군·조건부 합류(편성이 다 찼을 때)
      if (id === ld.lead) return 'lead';
      if (this.lo.heroes.includes(id)) return 'picked';
      if (ld.d.count === 1 || !deployPool(this.gd, ld.d).includes(id)) return 'out';
      if (this.lo.heroes.length >= ld.d.count && restBrothers(this.gd, this.lo.heroes).includes(id)) return ld.d.reinforce ? 'reinf' : ld.d.lateJoin ? 'late' : 'pickable';
      return 'pickable';
    }
    const pool = st.heroPool ?? null;
    if ((st.reinforcements ?? []).some((r) => r.hero === id)) return 'reinf';
    if (pool?.includes(id)) return this.lo.heroes.includes(id) ? 'picked' : 'pickable';
    return this.lo.heroes.includes(id) ? 'fixed' : 'out';
  }

  private render() {
    this.root?.destroy();
    for (const b of this.btns) b.destroy();
    for (const m of this.masks) m.destroy();
    this.btns = [];
    this.masks = [];
    const c = this.add.container(0, 0);
    this.root = c;
    const gd = this.gd;
    const st = this.stage;
    const sv = loadSave();
    const unlocked = gearUnlocked(gd);
    const ld = leadDeploy(gd, st);
    const need = ld ? ld.d.count : st.heroes?.length ?? 2;
    const roster = Object.keys(gd.heroes);
    if (!this.focus || !gd.heroes[this.focus]) this.focus = this.lo.heroes[0] ?? roster[0];

    // ───── 머리띠 ─────
    c.add(this.add.tileSprite(0, 0, W, 60, 'ui_lacquer').setOrigin(0));
    this.R(0, 59, W, 1.5, C.gold, 0.8);
    this.T(28, 13, '出陣準備', 26, CSS.gold, true, undefined, FONT_TITLE);
    this.T(152, 19, tl('출진 준비  ·  {0} {1}', [st.id, st.name]), 20, CSS.paper, true);
    const dd = diffDef(gd, currentDiff());
    const armT = this.T(W - 28, 20, tl('병장기 {0}', [sv.armament]), 16, CSS.gold, true).setOrigin(1, 0);
    const armX = W - 28 - armT.width - 18;
    const hasArmIcon = this.I(armX, 30, 'armament', 30, { frame: false });
    this.T(hasArmIcon ? armX - 22 : armX + 12, 20, tl('난이도 {0}   ·', [dd.name]), 16, CSS.gold, true).setOrigin(1, 0);

    // ───── ① 출전 편성(무엇을 들고 가는지 한 줄) ─────
    const fy = 72;
    this.panel(20, fy, W - 40, 150, '陣', tl('출전 편성'));
    const leadName = ld ? gd.heroes[ld.lead].name : '';
    const lr = gd.heroRules.lead;
    const rec = ld ? (ld.d.recommend ?? []).find((h) => h !== ld.lead) : undefined;
    if (ld) this.T(170, fy + 17, ld.d.count === 1 ? tl('주전 {0} 단독 출전 — 단기 보정 공격 ×{1} · HP ×{2} · 시작 금 +{3}', [leadName, lr?.soloAtk[ld.lead] ?? 1, lr?.soloHp ?? 1, lr?.soloGold ?? 0]) : tl('주전 {0} 고정 + 장수 {1}명 선택{2} · 계책 최대 {3}장  —  명부에서 눌러 교체', [leadName, need - 1, rec ? tl(' · 추천 {0}', [gd.heroes[rec].name]) : '', gd.stratagemSlots]), 13, CSS.dim);
    else this.T(170, fy + 17, st.heroPool ? tl('장수 {0}명 · 계책 최대 {1}장  —  아래 명부에서 장수를 눌러 출전시키세요', [need, gd.stratagemSlots]) : tl('장수 {0}명(이 스테이지 고정) · 계책 최대 {1}장', [need, gd.stratagemSlots]), 13, CSS.dim);
    // 장수 칸
    const slotW = 236;
    const rest = ld && this.lo.heroes.length >= need ? restBrothers(gd, this.lo.heroes) : [];
    const reinf = ld ? (ld.d.reinforce ? rest : []) : (st.reinforcements ?? []).map((r) => r.hero).filter((id) => gd.heroes[id]);
    const late = ld?.d.lateJoin ? rest : [];
    const slots: { id: string | null; reinf?: boolean; late?: boolean; lead?: boolean }[] = [];
    for (let i = 0; i < need; i++) slots.push({ id: this.lo.heroes[i] ?? null, lead: !!ld && i === 0 });
    for (const r of reinf) slots.push({ id: r, reinf: true });
    for (const r of late) slots.push({ id: r, late: true });
    const lj = ld?.d.lateJoin;
    const lateLabel = lj ? (lj.earlyWave && lj.duelLeader ? tl('W{0} 합류 ({1} 일기토 승 W{2})', [lj.wave, gd.enemies[lj.duelLeader]?.name ?? tl('적장'), lj.earlyWave]) : tl('W{0} 합류', [lj.wave])) : '';
    slots.forEach((sl, i) => {
      const x = 36 + i * (slotW + 10);
      const y = fy + 46;
      const focused = sl.id && sl.id === this.focus;
      const box = this.R(x, y, slotW, 92, sl.id ? (sl.late ? 0x1f2a20 : 0x2a231c) : 0x17130f, 0.95).setStrokeStyle(focused ? 2.5 : sl.lead ? 2 : 1, focused ? C.goldHi : sl.lead ? C.gold : sl.reinf || sl.late ? C.jadeHi : 0x5a4a32);
      if (!sl.id) {
        box.setStrokeStyle(1, 0x5a4a32, 0.9);
        this.T(x + slotW / 2, y + 46, tl('＋ 장수 {0}', [i + 1]), 15, CSS.mute, true).setOrigin(0.5);
        return;
      }
      const h = gd.heroes[sl.id];
      const s = this.heroStats(sl.id);
      this.portrait(sl.id, x + 4, y + 4, 72, 84, 0.5);
      this.T(x + 86, y + 8, h.name, 20, '#fff4d0', true, undefined, FONT_TITLE);
      if (sl.lead) {
        // 주전 인장 「主」
        this.R(x + 4, y + 4, 24, 24, C.verm).setStrokeStyle(1, 0xf3e9d2, 0.7);
        this.T(x + 16, y + 16, '主', 14, '#f8eedb', true, undefined, FONT_TITLE).setOrigin(0.5);
      }
      const sub = sl.reinf ? tl('원군 · {0}초 소환', [ld?.d.reinforce?.duration ?? 30]) : sl.late ? lateLabel : `Lv${s.lvl} · ${sl.lead ? tl('주전') : h.role}`;
      fitText(this.T(x + 86 + this.measure(h.name, 20) + 8, y + 14, sl.late ? '' : sub, 12, sl.reinf ? CSS.jade : sl.lead ? CSS.gold : CSS.dim), slotW - 86 - this.measure(h.name, 20) - 14);
      if (sl.late) this.T(x + 86, y + 30, sub, 11, CSS.jade, false, slotW - 92);
      if (!sl.late) this.T(x + 86, y + 40, tl('HP {0}  ·  공격 {1}', [s.hp, s.atk]), 13, CSS.paper);
      const fl = sv.forge[sl.id] ?? 0;
      const armorKey = this.lo.armor[sl.id];
      const lootArmor = heroLoot(gd, sl.id).armor; // 전리품 갑옷도 칩에 표시
      const chips: [string, boolean, string | null][] = [
        [tl('무기 {0}/{1}', [fl, gd.gear.weapons[sl.id]?.levels.length ?? 0]), fl > 0 && !!st.gear, `weapon_${sl.id}`],
        s.armorName
          ? [s.armorName, true, armorKey ? `armor_${armorKey}` : null]
          : lootArmor
            ? [tl('전리품'), true, lootArmor.id]
            : [tl('갑옷 없음'), false, null],
      ];
      let cx = x + 86;
      for (const [label, on, icon] of chips) {
        const ic = icon ? 18 : 0;
        const w = this.measure(label, 11) + 14 + ic;
        this.R(cx, y + 64, w, 20, on ? 0x2f4a32 : 0x231d17).setStrokeStyle(1, on ? C.jadeHi : 0x4a4032);
        if (icon && !this.I(cx + 12, y + 74, icon, 20, { frame: false, dim: !on })) {
          this.T(cx + (w - ic) / 2, y + 74, label, 11, on ? '#e6f3dc' : CSS.mute, true).setOrigin(0.5);
        } else this.T(cx + ic + (w - ic) / 2, y + 74, label, 11, on ? '#e6f3dc' : CSS.mute, true).setOrigin(0.5);
        cx += w + 6;
      }
      const id = sl.id;
      this.hit(x, y, slotW, 92, () => {
        this.focus = id;
        this.render();
      });
    });
    // 계책 칸
    const sx0 = 36 + slots.length * (slotW + 10) + 18;
    this.R(sx0 - 12, fy + 50, 1.5, 84, C.gold, 0.35);
    const sw = Math.min(150, Math.floor((W - 56 - sx0 - (gd.stratagemSlots - 1) * 8) / gd.stratagemSlots));
    for (let j = 0; j < gd.stratagemSlots; j++) {
      const x = sx0 + j * (sw + 8);
      const y = fy + 46;
      const sid = this.lo.stratagems[j];
      const d = sid ? gd.stratagems[sid] : null;
      this.R(x, y, sw, 92, d ? 0x3a1f14 : 0x17130f, 0.95).setStrokeStyle(1, d ? C.goldHi : 0x5a4a32, 0.9);
      this.T(x + 10, y + 8, 'ZXC'[j] ?? '', 11, CSS.mute, true);
      if (!d) {
        this.T(x + sw / 2, y + 46, tl('＋ 계책'), 15, CSS.mute, true).setOrigin(0.5);
        this.hit(x, y, sw, 92, () => {
          this.tab = 'strat';
          this.render();
        });
        continue;
      }
      if (!this.I(x + sw / 2, y + 29, `strat_${sid}`, 42, { active: true })) {
        this.R(x + sw / 2 - 18, y + 12, 36, 36, C.verm).setStrokeStyle(1, 0xf3e9d2, 0.6);
        this.T(x + sw / 2, y + 30, d.name[0], 20, '#f8eedb', true, undefined, FONT_TITLE).setOrigin(0.5);
      }
      this.T(x + sw / 2, y + 56, d.name, 14, '#fff4d0', true).setOrigin(0.5, 0);
      this.T(x + sw / 2, y + 74, tl('쿨 {0}초', [d.cooldown]), 11, CSS.dim).setOrigin(0.5, 0);
    }

    // ───── ② 장수 명부(장수가 늘어도 칸만 늘어나는 격자) ─────
    const by = 234;
    const bh = 388;
    if (this.view === 'tower') {
      this.panel(20, by, 854, bh);
      this.viewTabs(36, by + 12);
      drawTowerTab(this, this.root!, gd, st, 36, by + 54, 822, bh - 54, () => this.render());
    } else this.heroBoard(by, bh, sv, unlocked, roster);

    // ───── ④ 계책 / 첩보 탭 ─────
    this.sideTabs(886, by, W - 20 - 886, bh, sv);
    // ───── 하단 ─────
    const ok = this.lo.heroes.length === need && this.lo.stratagems.length > 0;
    this.B(20, 640, 170, 56, tl('← 천하 지도'), () => this.scene.start('menu'), { size: 16 });
    const spent = Object.values(sv.forge).reduce((a, b) => a + b, 0) > 0;
    this.B(202, 640, 200, 56, tl('단련 초기화 (전액 환급)'), () => {
      const back = resetForge(this.gd);
      this.msg = tl('단련 초기화: 병장기 {0} 환급', [back]);
      this.render();
    }, { size: 14, on: spent });
    // 준비 상태 점검
    const checks: [string, boolean][] = [
      [tl('장수 {0}/{1}', [this.lo.heroes.length, need]), this.lo.heroes.length === need],
      [tl('계책 {0}/{1}', [this.lo.stratagems.length, gd.stratagemSlots]), this.lo.stratagems.length > 0],
    ];
    let cx = 424;
    for (const [label, on] of checks) {
      const t = this.T(cx, 652, `${on ? '✔' : '✕'} ${label}`, 16, on ? CSS.jade : CSS.verm, true);
      cx += t.width + 22;
    }
    this.T(424, 678, this.msg || (ok ? tl('준비 완료. Enter 로 출진합니다') : this.lo.heroes.length !== need ? tl('장수 {0}명을 고르세요', [need]) : tl('계책을 1장 이상 장착하세요')), 13, this.msg ? CSS.gold : CSS.dim);
    this.B(W - 20 - 300, 634, 300, 66, tl('出陣  출진!'), () => this.go(), { tone: 'verm', size: 22, on: ok });
  }

  /** 장수/망루 큰 탭 머리 */
  private viewTabs(x: number, y: number) {
    const tabs: ['hero' | 'tower', string][] = [
      ['hero', TOWER_TXT.tabHero],
      ['tower', TOWER_TXT.tabTower],
    ];
    tabs.forEach(([k, label], i) => {
      const on = this.view === k;
      const tx = x + i * 108;
      this.R(tx, y, 104, 32, on ? 0x5a4520 : 0x1b1713, 0.95).setStrokeStyle(1, on ? C.goldHi : 0x4a4032);
      this.T(tx + 52, y + 16, label, 15, on ? '#fff1c8' : CSS.mute, true).setOrigin(0.5);
      this.hit(tx, y, 104, 32, () => {
        this.view = k;
        this.render();
      });
    });
  }

  /** 장수 탭: ② 장수 명부 + ③ 장수 상세 */
  private heroBoard(by: number, bh: number, sv: ReturnType<typeof loadSave>, unlocked: boolean, roster: string[]) {
    const gd = this.gd;
    const st = this.stage;
    this.panel(20, by, 430, bh);
    this.viewTabs(36, by + 12);
    this.T(256, by + 20, tl('{0}명', [roster.length]), 13, CSS.dim);
    const COLS = 4;
    const TW = 94;
    const TH = 104;
    const PER = COLS * 3;
    const pages = Math.max(1, Math.ceil(Math.max(roster.length, 8) / PER));
    this.page = Math.min(this.page, pages - 1);
    const slice = roster.slice(this.page * PER, this.page * PER + PER);
    const cells = Math.max(slice.length, this.page === 0 ? 8 : 0);
    for (let k = 0; k < cells; k++) {
      const x = 36 + (k % COLS) * (TW + 6);
      const y = by + 48 + Math.floor(k / COLS) * (TH + 6);
      const id = slice[k];
      if (!id) {
        this.R(x, y, TW, TH, 0x120f0c, 0.6).setStrokeStyle(1, 0x3a3026, 0.9);
        this.T(x + TW / 2, y + TH / 2 - 8, '?', 24, '#4a4032', true, undefined, FONT_TITLE).setOrigin(0.5);
        this.T(x + TW / 2, y + TH - 22, tl('미등용'), 11, '#5a5040').setOrigin(0.5, 0);
        continue;
      }
      const h = gd.heroes[id];
      const state = this.heroState(id);
      const out = state === 'out';
      this.portrait(id, x, y, TW, TH - 22, 0.42, out);
      const bar = this.R(x, y + TH - 22, TW, 22, 0x1b1713, 0.95);
      bar.setStrokeStyle(0);
      this.T(x + TW / 2, y + TH - 11, h.name, 14, out ? CSS.mute : '#fff4d0', true).setOrigin(0.5);
      // 경험치 막대(다음 레벨까지) + 레벨
      if (gd.heroRules.growth && st.deploy) {
        const xp = xpOf(id);
        const sp = xpSpan(gd, xp);
        const r = sp ? (xp - sp[0]) / (sp[1] - sp[0]) : 1;
        this.R(x, y + TH - 3, TW, 3, 0x0d0b09, 1);
        this.R(x, y + TH - 3, TW * r, 3, C.jadeHi, 1);
        this.R(x + 3, y + 3, 30, 16, 0x14110d, 0.85);
        this.T(x + 18, y + 11, `Lv${levelFromXp(gd, xp)}`, 10, CSS.gold, true).setOrigin(0.5);
      }
      const tag: Record<typeof state, [string, number] | null> = { picked: [tl('출전'), C.verm], fixed: [tl('출전'), C.verm], reinf: [tl('원군'), C.jade], late: [tl('합류'), C.jade], lead: [tl('주전'), 0x8a6a28], pickable: null, out: [tl('미출전'), 0x3a3026] };
      const tg = tag[state];
      if (tg) {
        const tw = this.measure(tg[0], 11) + 10;
        this.R(x + TW - tw - 3, y + 3, tw, 18, tg[1], 0.95);
        this.T(x + TW - tw / 2 - 3, y + 12, tg[0], 11, '#fbeee0', true).setOrigin(0.5);
      }
      const ring = this.R(x, y, TW, TH, 0, 0).setStrokeStyle(this.focus === id ? 3 : 1, this.focus === id ? C.goldHi : 0x5a4a32);
      ring.setFillStyle(0, 0);
      const hov = this.R(x, y, TW, TH, 0xffffff, 0.06).setAlpha(0);
      this.hit(x, y, TW, TH, () => {
        this.focus = id;
        this.render();
      }, hov);
    }
    if (pages > 1) {
      this.B(300, by + 12, 30, 26, '◀', () => { this.page = (this.page + pages - 1) % pages; this.render(); }, { size: 12, on: this.page > 0 });
      this.T(350, by + 17, `${this.page + 1}/${pages}`, 13, CSS.dim).setOrigin(0.5, 0);
      this.B(370, by + 12, 30, 26, '▶', () => { this.page = (this.page + 1) % pages; this.render(); }, { size: 12, on: this.page < pages - 1 });
    }
    this.T(36, by + bh - 24, tl('장수를 누르면 오른쪽에 상세 정보가 나옵니다'), 12, CSS.mute);

    // ───── ③ 장수 상세(선택한 1명만) ─────
    this.heroDetail(462, by, 412, bh, sv, unlocked);

  }

  private measure(s: string, size: number) {
    const t = this.add.text(0, 0, s, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold' });
    const w = t.width;
    t.destroy();
    return w;
  }

  private heroDetail(x: number, y: number, w: number, h: number, sv: ReturnType<typeof loadSave>, unlocked: boolean) {
    const gd = this.gd;
    const st = this.stage;
    const id = this.focus!;
    const hd = gd.heroes[id];
    const s = this.heroStats(id);
    const state = this.heroState(id);
    this.panel(x, y, w, h, '將', tl('장수 상세'));
    this.portrait(id, x + 16, y + 48, 116, 150, 0.85, state === 'out');
    this.T(x + 146, y + 46, hd.name, 30, '#fff4d0', true, undefined, FONT_TITLE);
    fitText(this.T(x + 146 + this.measure(hd.name, 30) + 10, y + 60, hd.title, 15, CSS.dim, false, undefined, FONT_TITLE), w - 16 - 128 - 8 - (146 + this.measure(hd.name, 30) + 10));
    fitText(this.T(x + 146, y + 84, tl('{0}  ·  무력 {1}  ·  Lv{2}', [hd.role, hd.might, s.lvl]), 13, CSS.dim), w - 146 - 16);
    // 장수 성장: 누적 경험치·권장 보정/장별 상한 표시
    if (gd.heroRules.growth && st.deploy) {
      const xp = xpOf(id);
      const sp = xpSpan(gd, xp);
      const tag = s.bl.floored ? tl(' · 권장 보정 {0}→{1}', [s.bl.own, s.lvl]) : s.bl.capped ? tl(' · 장 상한(누적 Lv{0})', [s.bl.own]) : '';
      const pts = s.bl.own - 1;
      const skill = pts > 0 ? tl(' · 스킬P {0}{1}', [pts, Number(st.id.split('-')[0]) <= 1 ? tl('(2장 개방)') : '']) : '';
      const gw = 110;
      this.R(x + 146, y + 106, gw, 8, 0x0d0b09, 1).setStrokeStyle(1, 0x4a4032);
      this.R(x + 147, y + 107, (gw - 2) * (sp ? (xp - sp[0]) / (sp[1] - sp[0]) : 1), 6, C.jadeHi, 1);
      fitText(this.T(x + 146 + gw + 6, y + 103, `${sp ? `${xp - sp[0]}/${sp[1] - sp[0]}` : tl('최대')}${tag}${skill}`, 11, s.bl.floored ? CSS.jade : CSS.mute), w - 146 - gw - 6 - 16);
    }
    // 일기토 전리품 장착 창
    const lootN = ownedLoot(gd).length;
    const lootOn = Object.keys(heroLoot(gd, id)).length;
    this.B(x + w - 16 - 128, y + 44, 128, 30, `戰利品 ${lootOn}/${lootN}`, () => {
      const aId = this.lo.armor[id];
      openLoot(this, gd, id, { armorTaken: aId ? gd.gear.armors[aId]?.name ?? null : null, onChange: () => this.render(), onCodex: () => this.scene.start('codex', { tab: 'gear', from: 'prep', fromData: { stageId: this.stage.id, loadout: this.lo } }) });
    }, { tone: lootOn ? 'gold' : 'ink', size: 13, on: lootN > 0 });
    // 능력치 2×2
    const stats: [string, string, string?][] = [
      ['HP', `${s.hp}`],
      [s.wl ? tl('공격 (단련 +5%)') : tl('공격'), s.atk, tl('{0}초', [s.aspd])],
      [tl('방어'), `${s.armor}%`, s.armorName ? s.armorName : undefined],
      [tl('이동'), `${s.speed}`],
    ];
    stats.forEach(([k, v, sub], i) => {
      const bx = x + 146 + (i % 2) * 126;
      const byy = y + 120 + Math.floor(i / 2) * 44;
      this.R(bx, byy, 118, 38, 0x14110d, 0.85).setStrokeStyle(1, 0x4a4032);
      this.T(bx + 8, byy + 4, k, 11, CSS.mute);
      this.T(bx + 110, byy + 14, v, 17, CSS.paper, true, undefined, FONT_TITLE).setOrigin(1, 0);
      if (sub) this.T(bx + 8, byy + 22, sub, 10, s.armorName && k === tl('방어') ? CSS.jade : CSS.dim);
    });
    // 스킬
    const sk = hd.skills.filter((k) => k.active);
    this.T(x + 16, y + 204, tl('스킬'), 12, CSS.gold, true);
    this.T(x + 56, y + 204, sk.map((k) => k.name).join('  ·  ') || '-', 13, CSS.paper, true, w - 72);
    // 장비: 무기 단련 / 갑옷
    const wpn = gd.gear.weapons[id];
    const fl = sv.forge[id] ?? 0;
    const cost = forgeCost(gd, id);
    // 장비 3줄(무기·갑옷·보물), 줄 높이 RH
    const RH = 36;
    const ry = y + 224;
    this.R(x + 16, ry, w - 32, RH, 0x14110d, 0.85).setStrokeStyle(1, 0x4a4032);
    const wIc = this.I(x + 37, ry + RH / 2, `weapon_${id}`, 32, { dim: !unlocked, active: fl > 0 }) ? 40 : 0;
    fitText(this.T(x + 26 + wIc, ry + 2, tl('무기 「{0}」  단련 {1}/{2}', [wpn?.name ?? '-', fl, wpn?.levels.length ?? 0]), 13, CSS.gold, true), w - 16 - 104 - 26 - wIc - 8);
    const lw = heroLoot(gd, id).weapon;
    if (lw) fitText(this.T(x + 26 + wIc, ry + 19, tl('✔ 전리품 「{0}」 · {1}', [lw.item.name, lw.item.desc]), 11, CSS.jade), w - 16 - 104 - 26 - wIc - 8);
    else fitText(this.T(x + 26 + wIc, ry + 19, !unlocked ? tl('{0} 클리어 시 해금', [gd.gear.unlockAfter]) : fl > 0 ? `✔ ${wpn!.levels[fl - 1].desc}` : wpn ? tl('다음: {0}', [wpn.levels[0].desc]) : '', 11, fl > 0 ? CSS.jade : CSS.dim), w - 16 - 104 - 26 - wIc - 8);
    const canForge = unlocked && cost != null && sv.armament >= cost;
    this.B(x + w - 16 - 104, ry + 5, 96, 26, !unlocked ? tl('잠김') : cost == null ? tl('최대') : tl('단련 · {0}', [cost]), () => this.doForge(id), { tone: 'gold', size: 12, on: canForge });
    const aKeys = Object.keys(gd.gear.armors);
    const a0 = aKeys[0];
    const ad = gd.gear.armors[a0];
    const owned = sv.armors[a0] ?? 0;
    const usedBy = Object.entries(this.lo.armor).filter(([, a]) => a === a0).map(([hh]) => hh);
    const wearing = this.lo.armor[id] === a0;
    const picked = this.lo.heroes.includes(id);
    const canWear = unlocked && !!st.gear && picked && (wearing || usedBy.length < owned);
    const ay = ry + RH + 3;
    const hl = heroLoot(gd, id);
    const openLootDlg = () => {
      const aId = this.lo.armor[id];
      openLoot(this, gd, id, { armorTaken: aId ? gd.gear.armors[aId]?.name ?? null : null, onChange: () => this.render(), onCodex: () => this.scene.start('codex', { tab: 'gear', from: 'prep', fromData: { stageId: this.stage.id, loadout: this.lo } }) });
    };
    if (hl.armor) {
      // 전리품 갑옷을 입은 경우: 갑옷 줄에 전리품 표시(해제·교체는 전리품 창)
      const la = hl.armor;
      this.R(x + 16, ay, w - 32, RH, 0x14110d, 0.85).setStrokeStyle(1, 0x4a4032);
      const lIc = this.I(x + 37, ay + RH / 2, la.id, 32, { active: true }) ? 40 : 0;
      fitText(this.T(x + 26 + lIc, ay + 2, tl('갑옷 「{0}」  전리품', [la.item.name]), 13, CSS.gold, true), w - 16 - 104 - 26 - lIc - 8);
      fitText(this.T(x + 26 + lIc, ay + 19, `✔ ${la.item.desc}`, 11, CSS.jade), w - 16 - 104 - 26 - lIc - 8);
      this.B(x + w - 16 - 104, ay + 5, 96, 26, tl('전리품'), openLootDlg, { tone: 'gold', size: 12, on: true });
    } else {
      this.R(x + 16, ay, w - 32, RH, 0x14110d, 0.85).setStrokeStyle(1, 0x4a4032);
      const aIc = this.I(x + 37, ay + RH / 2, `armor_${a0}`, 32, { dim: !unlocked || owned === 0, active: wearing }) ? 40 : 0;
      fitText(this.T(x + 26 + aIc, ay + 2, tl('갑옷 「{0}」  보유 {1}', [ad.name, owned]), 13, CSS.gold, true), w - 16 - 104 - 26 - aIc - 8);
      const aNote = !unlocked ? tl('{0} 클리어 시 해금', [gd.gear.unlockAfter]) : !st.gear ? tl('장비 효과는 1-3에서만 적용') : !picked ? tl('출전 장수만 장착') : owned === 0 ? tl('보유 없음 · {0}', [ad.desc]) : !wearing && usedBy.length >= owned ? tl('{0} 착용 중 · {1}', [gd.heroes[usedBy[0]]?.name ?? '', ad.desc]) : ad.desc;
      fitText(this.T(x + 26 + aIc, ay + 19, aNote, 11, wearing ? CSS.jade : CSS.dim), w - 16 - 104 - 26 - aIc - 8);
      this.B(x + w - 16 - 104, ay + 5, 96, 26, wearing ? tl('해제') : tl('장착'), () => this.toggleArmor(id, a0), { tone: wearing ? 'jade' : 'ink', size: 12, on: canWear });
    }
    // 보물: 일기토 전리품 중 보물 부위(전리품 창에서 장착)
    const ty = ay + RH + 3;
    const tr = hl.treasure;
    const trDef = Object.entries(gd.loot.items).find(([, it]) => it.slot === 'treasure');
    const trHave = !!trDef && !!sv.loot?.[trDef[0]];
    this.R(x + 16, ty, w - 32, RH, 0x14110d, 0.85).setStrokeStyle(1, 0x4a4032);
    const tIc = this.I(x + 37, ty + RH / 2, tr ? tr.id : trDef?.[0] ?? 'zhang_bao_treasure', 32, { dim: !tr, active: !!tr }) ? 40 : 0;
    fitText(this.T(x + 26 + tIc, ty + 2, tr ? tl('보물 「{0}」', [tr.item.name]) : tl('보물  비어 있음'), 13, CSS.gold, true), w - 16 - 104 - 26 - tIc - 8);
    const leaderName = trDef ? gd.enemies[trDef[1].leader]?.name ?? '' : '';
    const tNote = tr ? `✔ ${tr.item.desc}` : trHave ? tl('「{0}」 보유 · 전리품 창에서 장착', [trDef![1].name]) : tl('적장 {0} 일기토 승리 시 획득', [leaderName]);
    fitText(this.T(x + 26 + tIc, ty + 19, tNote, 11, tr ? CSS.jade : CSS.dim), w - 16 - 104 - 26 - tIc - 8);
    this.B(x + w - 16 - 104, ty + 5, 96, 26, tl('전리품'), openLootDlg, { tone: tr ? 'gold' : 'ink', size: 12, on: lootN > 0 });
    // 출전 버튼
    const ld = leadDeploy(gd, st);
    const label: Record<typeof state, string> = {
      picked: ld ? tl('출전 해제') : tl('출전 해제'),
      pickable: tl('出戰  출전시키기'),
      fixed: tl('이 스테이지 고정 출전'),
      reinf: ld ? tl('원군 → 출전으로 교체') : tl('원군 (전투 중 30초 소환)'),
      late: tl('합류 → 처음부터 출전으로 교체'),
      lead: tl('주전 · 모든 전투 필수 출전'),
      out: ld && ld.d.count === 1 ? tl('이 전투는 주전 단독 출전') : tl('이 스테이지 미출전'),
    };
    const on = state === 'picked' || state === 'pickable' || (!!ld && (state === 'reinf' || state === 'late'));
    this.B(x + 16, y + h - 40, w - 32, 32, label[state], () => this.toggleHero(id), { tone: state === 'picked' ? 'ink' : 'verm', size: 16, on });
  }

  private sideTabs(x: number, y: number, w: number, h: number, sv: ReturnType<typeof loadSave>) {
    const gd = this.gd;
    const st = this.stage;
    this.panel(x, y, w, h);
    const tabs: ['strat' | 'intel' | 'exp', string][] = [
      ['strat', tl('策 계책 {0}/{1}', [this.lo.stratagems.length, gd.stratagemSlots])],
      ['intel', tl('斥 첩보')],
    ];
    if (gd.heroRules.growth) tabs.push(['exp', tl('經 경험치')]);
    const tw = (w - 32) / tabs.length;
    tabs.forEach(([k, label], i) => {
      const on = this.tab === k;
      const tx = x + 16 + i * tw;
      this.R(tx, y + 12, tw - 4, 32, on ? 0x5a4520 : 0x1b1713, 0.95).setStrokeStyle(1, on ? C.goldHi : 0x4a4032);
      this.T(tx + (tw - 4) / 2, y + 28, label, tabs.length > 2 ? 14 : 15, on ? '#fff1c8' : CSS.mute, true).setOrigin(0.5);
      this.hit(tx, y + 12, tw - 4, 32, () => {
        this.tab = k;
        this.render();
      });
    });
    const cy = y + 54;
    if (this.tab === 'strat') {
      const avail = st.stratagems ?? [];
      Object.entries(gd.stratagems).forEach(([id, d], i) => {
        const ry = cy + i * 62;
        const on = this.lo.stratagems.includes(id);
        const usable = d.implemented && avail.includes(id);
        this.R(x + 16, ry, w - 32, 56, on ? 0x3a1f14 : 0x14110d, 0.9).setStrokeStyle(on ? 2 : 1, on ? C.goldHi : 0x3a3026);
        if (!this.I(x + 42, ry + 28, `strat_${id}`, 44, { dim: !usable, active: on })) {
          this.R(x + 24, ry + 10, 36, 36, usable ? C.verm : 0x2a241d).setStrokeStyle(1, 0xf3e9d2, usable ? 0.6 : 0.15);
          this.T(x + 42, ry + 28, d.name[0], 18, usable ? '#f8eedb' : '#5a5040', true, undefined, FONT_TITLE).setOrigin(0.5);
        }
        this.T(x + 70, ry + 7, d.name, 15, usable ? '#fff4d0' : CSS.mute, true);
        this.T(x + 70 + this.measure(d.name, 15) + 8, ry + 10, tl('쿨 {0}초', [d.cooldown]), 11, usable ? CSS.dim : '#5a5040');
        this.T(x + 70, ry + 27, d.desc, 10, usable ? CSS.dim : '#5a5040', false, w - 32 - 62 - 62).setMaxLines(2).setLineSpacing(0);
        if (usable) this.B(x + w - 16 - 58, ry + 13, 50, 30, on ? tl('해제') : tl('장착'), () => this.toggleStrat(id), { tone: on ? 'ink' : 'gold', size: 12 });
        else this.T(x + w - 16 - 33, ry + 28, tl('{0}\n해금', [d.unlock]), 11, '#6a5f4c', true).setOrigin(0.5).setAlign('center');
      });
      this.T(x + 16, y + h - 26, tl('전투 중 단축키 Z · X · C'), 12, CSS.mute);
      return;
    }
    if (this.tab === 'exp') {
      this.expGraph(x, cy, w, h - 54);
      return;
    }
    // 첩보: 한지 쪽지
    {
      const px = x + 16;
      const pw = w - 32;
      const ph = h - 70;
      this.root!.add(this.add.tileSprite(px, cy, pw, ph, 'ui_paper').setOrigin(0));
      this.R(px, cy, pw, ph, 0, 0).setStrokeStyle(2, 0x7a1f1a);
      const cats = new Map<string, number>();
      const bigs: string[] = [];
      for (const wv of st.waves)
        for (const sp of wv.spawns) {
          const d = gd.enemies[sp.enemy];
          if (!d) continue;
          if (d.kind !== '일반') {
            if (!bigs.includes(sp.enemy)) bigs.push(sp.enemy);
            continue;
          }
          const cat = d.category ?? (d.cavalry ? tl('기병') : tl('보병'));
          cats.set(cat, (cats.get(cat) ?? 0) + sp.count);
        }
      const rows: [string, string][] = [
        [tl('웨이브'), `${st.waves.length}`],
        [tl('시작 금'), `${st.startGold}`],
        [tl('생명'), `${st.lives}`],
        [tl('부지'), `${st.slots.length}`],
        [tl('일기토'), tl('{0}회', [st.duels ?? 0])],
        [tl('망루 단계'), tl('{0}단계까지', [st.towerTierCap])],
      ];
      rows.forEach(([k, v], i) => {
        const rx = px + 12 + (i % 3) * ((pw - 24) / 3);
        const ry = cy + 10 + Math.floor(i / 3) * 42;
        this.T(rx, ry, k, 11, '#6a5030');
        this.T(rx, ry + 15, v, 17, '#231f1c', true, undefined, FONT_TITLE);
      });
      const lines = [
        tl('지형  {0}', [st.terrain ?? '-']),
        tl('적 계열  {0}', [[...cats].map(([k, n]) => `${k} ${n}`).join(' · ')]),
        tl('망루  {0}', [st.families.map((f) => FAMILY_STYLE[f as keyof typeof FAMILY_STYLE]?.name ?? f).join('·')]),
        tl('맵 오브젝트  {0}', [(st.objects ?? []).map((o) => o.name).join(', ') || tl('없음')]),
      ];
      this.R(px + 12, cy + 96, pw - 24, 1, 0x7a1f1a, 0.4);
      this.T(px + 12, cy + 104, lines.join('\n'), 12, '#231f1c', false, pw - 24);
      const ey = cy + 196;
      this.R(px + 12, ey, pw - 24, 1, 0x7a1f1a, 0.4);
      this.T(px + 12, ey + 8, tl('적장 · 보스'), 13, '#7a1f1a', true);
      bigs.forEach((k, i) => {
        const d = gd.enemies[k];
        const seen = !!sv.codex[k];
        const ex = px + 34 + i * 150;
        this.root!.add(enemyIcon(this, k, d, ex, ey + 62, 14, seen));
        this.T(ex + 30, ey + 46, seen ? d.name : '???', 14, '#231f1c', true);
        this.T(ex + 30, ey + 64, seen ? `${tl(d.kind)}${d.power ? tl(' 무력 {0}', [d.power]) : ''}` : tl('미확인'), 11, '#5a4a30');
      });
    }
  }

  /** 경험치 그래프: 장수별 누적 경험치(스테이지별 색 막대) + 레벨 눈금 + 스테이지별 획득 기록 */
  private expGraph(x: number, cy: number, w: number, h: number) {
    const gd = this.gd;
    const gr = gd.heroRules.growth!;
    const st = this.stage;
    const cap = gr.cap[chapterOf(st)] ?? 10;
    const ids = xpRoster(gd);
    const order = gd.stages.filter((s) => !s.test).map((s) => s.id);
    const logged = order.filter((sid) => stageXpLog(sid));
    const PAL = [0x6a9a62, 0xc9a24a, 0xc0583a, 0x5f8fb8, 0x9a7ac0, 0x4fa8a0, 0xd08a4a];
    const colOf = (sid: string) => PAL[order.indexOf(sid) % PAL.length];
    const xs = ids.map((id) => xpOf(id));
    const curve = gr.xpCurve;
    const scale = Math.max(curve[Math.min(cap, curve.length - 1)] ?? 1, ...xs, 1);
    const bx = x + 16;
    const bw = w - 32;
    this.T(bx, cy, tl('누적 경험치  ·  {0}장 레벨 상한 Lv{1}', [chapterOf(st), cap]), 12, CSS.dim);
    const RH = 50;
    ids.forEach((id, i) => {
      const ry = cy + 24 + i * RH;
      const xp = xs[i];
      const own = levelFromXp(gd, xp);
      const bl = battleLevel(gd, st, id);
      this.T(bx, ry, gd.heroes[id].name, 14, '#fff4d0', true);
      this.T(bx + 44, ry + 2, `Lv${own}${bl.level !== own ? tl(' (이번 전투 Lv{0})', [bl.level]) : ''}`, 11, bl.floored ? CSS.jade : CSS.gold, true);
      this.T(bx + bw, ry + 2, `${xp} XP`, 11, CSS.dim).setOrigin(1, 0);
      const gy = ry + 20;
      this.R(bx, gy, bw, 14, 0x120f0c, 0.95).setStrokeStyle(1, 0x4a4032);
      // 스테이지별 누적 조각
      let acc = 0;
      for (const sid of logged) {
        const v = stageXpLog(sid)![id] ?? 0;
        if (v <= 0) continue;
        this.R(bx + 1 + (bw - 2) * (acc / scale), gy + 1, Math.max(1, (bw - 2) * (v / scale)), 12, colOf(sid), 0.95);
        acc += v;
      }
      if (xp > acc) this.R(bx + 1 + (bw - 2) * (acc / scale), gy + 1, (bw - 2) * ((xp - acc) / scale), 12, 0x6a5f4c, 0.9);
      // 레벨 눈금
      curve.forEach((need, k) => {
        if (k === 0 || need > scale) return;
        const tx = bx + (bw - 2) * (need / scale);
        this.R(tx, gy - 3, 1, 20, k + 1 > cap ? 0x7a1f1a : 0xf3e9d2, 0.7);
        if (i === ids.length - 1) this.T(tx, gy + 18, `Lv${k + 1}`, 10, k + 1 > cap ? CSS.verm : CSS.mute).setOrigin(0.5, 0);
      });
    });
    // 범례
    let ly = cy + 24 + ids.length * RH + 16;
    let lx = bx;
    for (const sid of logged) {
      this.R(lx, ly + 2, 10, 10, colOf(sid), 1);
      this.T(lx + 14, ly, sid, 11, CSS.dim);
      lx += 56;
    }
    if (!logged.length) this.T(bx, ly, tl('아직 승리한 전투가 없습니다'), 11, CSS.mute);
    // 스테이지별 획득 기록(첫 클리어)
    ly += 26;
    this.R(bx, ly, bw, 1, C.gold, 0.35);
    this.T(bx, ly + 8, tl('전투별 획득 경험치 (첫 승리만 · 재도전 0)'), 12, CSS.gold, true);
    const cw = (bw - 50) / ids.length;
    ly += 30;
    this.T(bx, ly, tl('전투'), 11, CSS.mute);
    ids.forEach((id, k) => this.T(bx + 50 + cw * k + cw / 2, ly, gd.heroes[id].name, 11, CSS.mute).setOrigin(0.5, 0));
    logged.slice(-Math.max(1, Math.floor((cy + h - ly - 30) / 20))).forEach((sid, r) => {
      const yy = ly + 20 + r * 20;
      const lg = stageXpLog(sid)!;
      this.R(bx, yy + 3, 8, 8, colOf(sid), 1);
      this.T(bx + 12, yy, sid, 12, CSS.paper, true);
      ids.forEach((id, k) => this.T(bx + 50 + cw * k + cw / 2, yy, lg[id] ? `+${lg[id]}` : '-', 12, lg[id] ? CSS.paper : CSS.mute).setOrigin(0.5, 0));
    });
  }

  private toggleHero(id: string) {
    const st = this.stage;
    const ld = leadDeploy(this.gd, st);
    if (ld) {
      // 주전 제도: 주전은 빼지 못함. 자리가 차 있으면 마지막 자유 슬롯과 교체
      const hs = this.lo.heroes;
      if (id === ld.lead) this.msg = tl('주전은 모든 전투에 반드시 출전합니다');
      else if (hs.includes(id)) {
        this.lo.heroes = hs.filter((h) => h !== id);
        delete this.lo.armor[id];
      } else if (ld.d.count > 1) {
        if (hs.length >= ld.d.count) {
          const outId = hs[hs.length - 1];
          hs.splice(hs.length - 1, 1, id);
          delete this.lo.armor[outId];
          this.msg = tl('{0} ↔ {1} 교체', [this.gd.heroes[outId].name, this.gd.heroes[id].name]);
        } else hs.push(id);
      }
      this.render();
      return;
    }
    const need = st.heroes?.length ?? 2;
    const hs = this.lo.heroes;
    if (hs.includes(id)) {
      this.lo.heroes = hs.filter((h) => h !== id);
      delete this.lo.armor[id];
    } else if (hs.length < need) {
      hs.push(id);
      if (st.heroPool) hs.sort((a, b) => st.heroPool!.indexOf(a) - st.heroPool!.indexOf(b));
    }
    else {
      this.msg = tl('출전은 {0}명까지입니다. 먼저 한 명을 빼세요', [need]);
    }
    this.render();
  }

  private toggleArmor(id: string, a: string) {
    const lootArmor = heroLoot(this.gd, id).armor;
    if (this.lo.armor[id] !== a && lootArmor) {
      this.msg = tl('{0}은(는) 전리품 「{1}」을 입고 있습니다. 전리품 창에서 해제 후 장착하세요', [this.gd.heroes[id].name, lootArmor.item.name]);
      this.render();
      return;
    }
    if (this.lo.armor[id] === a) delete this.lo.armor[id];
    else this.lo.armor[id] = a;
    this.render();
  }

  private toggleStrat(id: string) {
    const s = this.lo.stratagems;
    if (s.includes(id)) this.lo.stratagems = s.filter((x) => x !== id);
    else if (s.length < this.gd.stratagemSlots) s.push(id);
    this.render();
  }

  private doForge(id: string) {
    if (forge(this.gd, id)) this.msg = tl('{0} 「{1}」 단련 1단계 완료', [this.gd.heroes[id].name, this.gd.gear.weapons[id].name]);
    this.render();
  }

  private go() {
    const st = this.stage;
    const ld = leadDeploy(this.gd, st);
    if (this.lo.heroes.length !== (ld ? ld.d.count : st.heroes?.length ?? 0) || !this.lo.stratagems.length) return;
    // 영웅 순서: 스테이지 기본 순서 유지(시작 위치 대응). 주전 제도는 주전이 1번
    if (st.heroPool && !ld) this.lo.heroes.sort((a, b) => st.heroPool!.indexOf(a) - st.heroPool!.indexOf(b));
    const sv = loadSave();
    sv.loadouts[st.id] = this.lo;
    writeSave();
    this.scene.start('game', { stageId: st.id, loadout: this.lo });
  }
}

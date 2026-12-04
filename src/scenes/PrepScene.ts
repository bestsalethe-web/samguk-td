import Phaser from 'phaser';
import { bgm } from '../game/audio';
import type { GameData, Loadout, StageDef } from '../types';
import { FAMILY_STYLE, FONT } from '../game/entities';
import { defaultLoadout, forge, forgeCost, gearUnlocked, loadSave, resetForge, writeSave } from '../game/save';
import { enemyIcon, ensureUnitAnims, preloadUnitSheets } from '../game/report';
import { ensureUiTextures } from '../ui/theme';

const W = 1280;
const H = 720;
const GOLD = 0xc9a04a;

type Btn = { bg: Phaser.GameObjects.Rectangle; t: Phaser.GameObjects.Text };

/** 출진 준비(기획안 5-4·9장, v1.1 장비): 영웅 2명 · 계책 최대 3장 · 갑옷 장착·무기 단련 · 스테이지 첩보 */
export class PrepScene extends Phaser.Scene {
  private gd!: GameData;
  private stage!: StageDef;
  private lo!: Loadout;
  private root: Phaser.GameObjects.Container | null = null;
  private msg = '';

  constructor() {
    super('prep');
  }

  init(p: { stageId: string; loadout?: Loadout }) {
    this.gd = this.registry.get('gameData') as GameData;
    this.stage = this.gd.stages.find((s) => s.id === p.stageId)!;
    this.lo = p.loadout ? JSON.parse(JSON.stringify(p.loadout)) : defaultLoadout(this.gd, this.stage);
    this.msg = '';
  }

  preload() {
    if (this.stage.background && !this.textures.exists(`menu_${this.stage.id}`)) this.load.image(`menu_${this.stage.id}`, this.stage.background);
    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      if (meta.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
    preloadUnitSheets(this, this.gd);
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'map');
    ensureUnitAnims(this, this.gd);
    const bgKey = `menu_${this.stage.id}`;
    if (this.textures.exists(bgKey)) this.add.image(W / 2, H / 2, bgKey).setDisplaySize(W, H).setAlpha(0.22);
    this.add.rectangle(W / 2, H / 2, W, H, 0x1b1713, this.textures.exists(bgKey) ? 0.86 : 1);
    this.render();
    this.input.keyboard?.on('keydown-ENTER', () => this.go());
    this.input.keyboard?.on('keydown-ESC', () => this.scene.start('menu'));
  }

  private btn(c: Phaser.GameObjects.Container, x: number, y: number, w: number, h: number, label: string, on: boolean, cb: () => void, color = 0x3a2a14, size = 14): Btn {
    const bg = this.add.rectangle(x, y, w, h, on ? color : 0x2a2a2a).setOrigin(0).setStrokeStyle(2, on ? GOLD : 0x555555);
    const t = this.add.text(x + w / 2, y + h / 2, label, { fontFamily: FONT, fontSize: `${size}px`, color: on ? '#fff4d0' : '#8a8a8a', fontStyle: 'bold', align: 'center' }).setOrigin(0.5);
    if (on) {
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerover', () => bg.setStrokeStyle(3, 0xffffff));
      bg.on('pointerout', () => bg.setStrokeStyle(2, GOLD));
      bg.on('pointerdown', cb);
    }
    c.add([bg, t]);
    return { bg, t };
  }

  private txt(c: Phaser.GameObjects.Container, x: number, y: number, s: string, size = 14, color = '#f2efe6', bold = false, wrap?: number) {
    const t = this.add.text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal', wordWrap: wrap ? { width: wrap } : undefined, lineSpacing: 3 });
    c.add(t);
    return t;
  }

  private render() {
    this.root?.destroy();
    const c = this.add.container(0, 0);
    this.root = c;
    const gd = this.gd;
    const st = this.stage;
    const sv = loadSave();
    const unlocked = gearUnlocked(gd);
    c.add(this.add.rectangle(0, 0, W, 64, 0x2a1d14).setOrigin(0));
    this.txt(c, 28, 14, `出陣準備 · 출진 준비 — ${st.id} ${st.name}`, 26, '#f2d27a', true);
    this.txt(c, W - 28, 22, `병장기 ${sv.armament}`, 20, '#ffe066', true).setOrigin(1, 0);

    // ───── 영웅 ─────
    const pool = st.heroPool ?? null;
    const reinf = (st.reinforcements ?? []).map((r) => r.hero);
    this.txt(c, 28, 78, pool ? '출전 영웅 — 3명 중 2명 선택' : '출전 영웅 — 이 스테이지는 고정 (1-3부터 2명 선택)', 18, '#f2efe6', true);
    let gearNote: string;
    if (!unlocked) gearNote = `장비: ${gd.gear.unlockAfter} 클리어 시 해금 (무기 단련 1단계 · 찰갑)`;
    else if (!st.gear) gearNote = '장비 효과는 1-3에서만 적용됩니다 (단련은 여기서도 가능)';
    else gearNote = '장비 적용 스테이지: 무기 단련 효과 + 찰갑 1명 장착';
    this.txt(c, 28, 104, gearNote, 13, unlocked ? '#bfe8a0' : '#cfc2a0');
    const ids = ['liu_bei', 'guan_yu', 'zhang_fei'].filter((id) => gd.heroes[id]);
    const lvl = st.heroLevel ?? 1;
    const g = 1 + gd.heroRules.levelGrowth * (lvl - 1);
    ids.forEach((id, i) => {
      const h = gd.heroes[id];
      const x = 28 + i * 248;
      const y = 128;
      const picked = this.lo.heroes.includes(id);
      const isReinf = reinf.includes(id);
      const pickable = !!pool && pool.includes(id);
      const col = typeof h.color === 'number' ? h.color : parseInt(h.color.replace('#', ''), 16);
      c.add(this.add.rectangle(x, y, 236, 400, picked ? 0x262019 : 0x1f1d1a).setOrigin(0).setStrokeStyle(picked ? 4 : 2, picked ? 0xffe066 : 0x4a4236));
      c.add(this.add.rectangle(x, y, 236, 8, col).setOrigin(0));
      // 초상(스프라이트 대기 프레임, 없으면 색 원)
      if (this.textures.exists(`hero_${id}`)) {
        const meta = this.gd.sprites[id];
        const sp = this.add.sprite(x + 52, y + 118, `hero_${id}`, h.idleFrame ?? 0).setOrigin(meta.origin.x, meta.origin.y).setScale((meta.displayScale ?? 0.5) * 0.85);
        c.add(sp);
      } else c.add(this.add.circle(x + 50, y + 70, 30, col).setStrokeStyle(3, 0xf2d27a));
      this.txt(c, x + 100, y + 18, `${h.name}`, 24, '#fff4d0', true);
      this.txt(c, x + 100, y + 50, `${h.title} · ${h.role}`, 13, '#cfc2a0');
      this.txt(c, x + 100, y + 70, `무력 ${h.might} · Lv${lvl}`, 13, '#cfc2a0');
      const wl = (sv.forge[id] ?? 0) > 0 && st.gear ? gd.gear.weapons[id]?.levels[(sv.forge[id] ?? 1) - 1] : null;
      const armorId = this.lo.armor[id];
      const armor = armorId && st.gear ? gd.gear.armors[armorId] : null;
      const atk = (1 + (wl?.atk ?? 0)) * g;
      const lines = [
        `HP ${Math.round(h.hp * g)}`,
        `공격 ${Math.round(h.dmgMin * atk)}~${Math.round(h.dmgMax * atk)} / ${h.attackSpeed}초${wl ? ' (+5%)' : ''}`,
        `방어 ${Math.round((h.armor + (armor?.armorAdd ?? 0)) * 100)}%${armor ? ' (찰갑)' : ''} · 이속 ${Math.round(h.speed * (armor?.speedMult ?? 1))}`,
        `스킬 ${h.skills.filter((s) => s.active).map((s) => s.name).join(' · ')}`,
      ];
      this.txt(c, x + 14, y + 132, lines.join('\n'), 13, '#e8e4d8', false, 212);
      // 출전 상태
      let tag: string;
      if (pickable) tag = picked ? '✔ 출전' : '출전 선택';
      else if (isReinf) tag = '원군 (30초 소환)';
      else tag = picked ? '출전 (고정)' : '이 스테이지 미출전';
      this.btn(c, x + 14, y + 222, 208, 34, tag, pickable, () => this.toggleHero(id), picked ? 0x6a1a14 : 0x3a2a14, 15);
      // 무기
      const w = gd.gear.weapons[id];
      const fl = sv.forge[id] ?? 0;
      const cost = forgeCost(gd, id);
      this.txt(c, x + 14, y + 266, `무기 「${w?.name ?? '-'}」 단련 ${fl}/${w?.levels.length ?? 0}`, 14, '#f2d27a', true);
      this.txt(c, x + 14, y + 286, fl > 0 ? `✔ ${w!.levels[fl - 1].desc}` : w ? `다음: ${w.levels[0].desc}` : '', 12, fl > 0 ? '#bfe8a0' : '#bdb8a8', false, 212);
      const canForge = unlocked && cost != null && sv.armament >= cost;
      this.btn(c, x + 14, y + 318, 208, 30, !unlocked ? '단련 잠김 (1-2 클리어)' : cost == null ? '단련 최대 (MVP 1단계)' : `단련 · 병장기 ${cost}`, canForge, () => this.doForge(id), 0x5a3a14, 13);
      // 갑옷
      const aKeys = Object.keys(gd.gear.armors);
      const a0 = aKeys[0];
      const owned = sv.armors[a0] ?? 0;
      const usedBy = Object.entries(this.lo.armor).filter(([, a]) => a === a0).map(([hh]) => hh);
      const wearing = this.lo.armor[id] === a0;
      const canWear = unlocked && !!st.gear && picked && (wearing || usedBy.length < owned);
      const aLabel = !unlocked ? '갑옷 잠김' : !st.gear ? `${gd.gear.armors[a0].name}: 1-3에서 장착` : !picked ? `${gd.gear.armors[a0].name}: 출전 영웅만` : wearing ? `${gd.gear.armors[a0].name} 장착 중 (해제)` : usedBy.length >= owned ? `${gd.gear.armors[a0].name}: ${gd.heroes[usedBy[0]]?.name ?? ''} 착용 중` : `${gd.gear.armors[a0].name} 장착`;
      this.btn(c, x + 14, y + 356, 208, 30, aLabel, canWear, () => this.toggleArmor(id, a0), wearing ? 0x2a4a2a : 0x3a2a14, 13);
    });
    this.txt(c, 28, 536, `찰갑: ${gd.gear.armors[Object.keys(gd.gear.armors)[0]].desc} · 보유 ${sv.armors[Object.keys(gd.gear.armors)[0]] ?? 0}개 (출전 2명 중 1명)`, 13, '#bdb8a8');

    // ───── 계책 ─────
    const rx = 790;
    this.txt(c, rx, 78, `계책 — 최대 ${gd.stratagemSlots}장 장착 (전투 화면 오른쪽 아래, 단축키 Z·X·C)`, 16, '#f2efe6', true);
    const avail = st.stratagems ?? [];
    Object.entries(gd.stratagems).forEach(([id, d], i) => {
      const y = 106 + i * 50;
      const on = this.lo.stratagems.includes(id);
      const usable = d.implemented && avail.includes(id);
      c.add(this.add.rectangle(rx, y, 462, 44, on ? 0x3a1f12 : 0x221f1a).setOrigin(0).setStrokeStyle(on ? 3 : 1, on ? 0xffd25a : 0x4a4236));
      this.txt(c, rx + 12, y + 5, `${d.name}  ·  쿨타임 ${d.cooldown}초`, 15, usable ? '#fff4d0' : '#8a8a8a', true);
      this.txt(c, rx + 12, y + 25, d.desc, 12, usable ? '#cfc2a0' : '#6a6a6a');
      const state = !d.implemented ? `${d.unlock} 해금` : !avail.includes(id) ? `${d.unlock} 해금` : on ? '장착 ✔' : '장착';
      this.btn(c, rx + 372, y + 7, 80, 30, state, usable, () => this.toggleStrat(id), on ? 0x6a1a14 : 0x3a2a14, 13);
    });

    // ───── 첩보 ─────
    const iy = 368;
    c.add(this.add.rectangle(rx, iy, 462, 230, 0xe2cf9a).setOrigin(0).setStrokeStyle(3, 0x7a1f1a));
    for (let x = rx + 16; x < rx + 456; x += 16) c.add(this.add.rectangle(x, iy + 4, 2, 222, 0xc9b27a, 0.6).setOrigin(0));
    this.txt(c, rx + 16, iy + 10, '斥候 첩보 — 스테이지 정보', 16, '#7a1f1a', true);
    const cats = new Map<string, number>();
    const bigs: string[] = [];
    for (const w of st.waves)
      for (const sp of w.spawns) {
        const d = gd.enemies[sp.enemy];
        if (!d) continue;
        if (d.kind !== '일반') {
          if (!bigs.includes(sp.enemy)) bigs.push(sp.enemy);
          continue;
        }
        const cat = d.category ?? (d.cavalry ? '기병' : '보병');
        cats.set(cat, (cats.get(cat) ?? 0) + sp.count);
      }
    const info = [
      `웨이브 ${st.waves.length} · 시작 금 ${st.startGold} · 생명 ${st.lives} · 부지 ${st.slots.length}`,
      `지형: ${st.terrain ?? '-'}`,
      `적 계열: ${[...cats].map(([k, n]) => `${k} ${n}`).join(' · ')}`,
      `맵 오브젝트: ${(st.objects ?? []).map((o) => o.name).join(', ') || '없음'}`,
      `타워: ${st.families.map((f) => FAMILY_STYLE[f as keyof typeof FAMILY_STYLE]?.name ?? f).join('·')} (${st.towerTierCap}단계까지) · 일기토 ${st.duels ?? 0}회`,
    ];
    this.txt(c, rx + 16, iy + 38, info.join('\n'), 13, '#231f1c', false, 430);
    this.txt(c, rx + 16, iy + 152, '적장·보스', 13, '#7a1f1a', true);
    bigs.forEach((k, i) => {
      const d = gd.enemies[k];
      const seen = !!sv.codex[k];
      const x = rx + 40 + i * 140;
      c.add(enemyIcon(this, k, d, x, iy + 196, 14, seen));
      this.txt(c, x + 32, iy + 184, seen ? d.name : '???', 14, '#231f1c', true);
      this.txt(c, x + 32, iy + 202, seen ? `${d.kind}${d.power ? ` 무력 ${d.power}` : ''}` : '미확인', 11, '#5a4a30');
    });

    // ───── 하단 ─────
    if (this.msg) this.txt(c, 28, 562, this.msg, 15, '#ffe066', true);
    this.btn(c, 28, 640, 200, 52, '← 천하 지도', true, () => this.scene.start('menu'), 0x2c3036, 17);
    const spent = Object.values(sv.forge).reduce((a, b) => a + b, 0) > 0;
    this.btn(c, 248, 640, 250, 52, '단련 초기화 (100% 환급)', spent, () => {
      const back = resetForge(this.gd);
      this.msg = `단련 초기화: 병장기 ${back} 환급`;
      this.render();
    }, 0x3a2a14, 15);
    const ok = this.lo.heroes.length === (st.heroes?.length ?? 0) && this.lo.stratagems.length > 0;
    this.btn(c, W - 330, 630, 302, 66, ok ? '出陣  출진! (Enter)' : `영웅 ${st.heroes?.length ?? 2}명을 고르세요`, ok, () => this.go(), 0x8a1f1a, 22);
  }

  private toggleHero(id: string) {
    const st = this.stage;
    const need = st.heroes?.length ?? 2;
    const hs = this.lo.heroes;
    if (hs.includes(id)) {
      this.lo.heroes = hs.filter((h) => h !== id);
      delete this.lo.armor[id];
    } else if (hs.length < need) hs.push(id);
    else {
      this.msg = `출전은 ${need}명까지입니다. 먼저 한 명을 빼세요`;
    }
    this.render();
  }

  private toggleArmor(id: string, a: string) {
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
    if (forge(this.gd, id)) this.msg = `${this.gd.heroes[id].name} 「${this.gd.gear.weapons[id].name}」 단련 1단계 완료`;
    this.render();
  }

  private go() {
    const st = this.stage;
    if (this.lo.heroes.length !== (st.heroes?.length ?? 0) || !this.lo.stratagems.length) return;
    // 영웅 순서: 스테이지 기본 순서 유지(시작 위치 대응)
    if (st.heroPool) this.lo.heroes.sort((a, b) => st.heroPool!.indexOf(a) - st.heroPool!.indexOf(b));
    const sv = loadSave();
    sv.loadouts[st.id] = this.lo;
    writeSave();
    this.scene.start('game', { stageId: st.id, loadout: this.lo });
  }
}

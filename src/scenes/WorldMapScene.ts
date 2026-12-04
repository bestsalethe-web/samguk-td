import Phaser from 'phaser';
import { bgm } from '../game/audio';
import type { GameData } from '../types';
import { C, CSS, FONT, FONT_TITLE, UiButton, ensureUiTextures, frame, mapLabel, fitText } from '../ui/theme';
import { isModalOpen } from '../ui/modal';
import { openDifficulty, openSettings } from '../ui/dialogs';
import { stageXpLog } from '../game/growth';
import { ALL_NODES, CHAPTERS, chapterOf, currentNode, nodeState, type CampaignNode, type NodeState } from '../game/campaign';
import { devUnlock, loadSave } from '../game/save';
import { currentDiff, diffDef } from '../game/difficulty';
import { deployHeroes, leadDeploy, restBrothers } from '../game/deploy';
import { tl } from '../i18n';

const W = 1280;
const H = 720;
const TOP = 58;
/** 오른쪽 정보 패널 */
const PX = 972;
const PW = 290;
const MAP_SHIFT = 70;
/** 3형제 군 표시 위치(노드 왼쪽 아래: 노드 이름표를 가리지 않게) */
const ARMY_DX = -62;
const ARMY_DY = 22;

interface NodeView {
  n: CampaignNode;
  st: NodeState;
  ring: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text | null;
}

/**
 * 천하 지도(스테이지 선택). 씬 키는 기존 'menu' 유지 → 출진 준비·결과·도감의 "돌아가기"가 그대로 이리로 온다.
 * 장별 노드: 승리(옥색 ✓·별) / 다음 싸움터(인주 깃발, 맥동) / 잠김 / 아직 모르는 곳(?)
 */
export class WorldMapScene extends Phaser.Scene {
  private gd!: GameData;
  private views: NodeView[] = [];
  private sel!: CampaignNode;
  private panel: Phaser.GameObjects.GameObject[] = [];
  private army!: Phaser.GameObjects.Container;
  private fromId: string | null = null;
  private intro = false;
  /** 3형제 군이 서 있는(또는 마지막으로 지난) 노드 */
  private armyAt!: CampaignNode;
  /** 행군 중 남은 경로 점(노드 좌표 기준) · 도착 노드 · 도착 후 출진 여부 */
  private marchPts: Phaser.Math.Vector2[] = [];
  private marchTo: CampaignNode | null = null;
  private marchHeading: CampaignNode | null = null;
  private sortieOnArrive = false;
  /** 군의 길 위 위치(노드 좌표계)와 노드 옆 대기 자리 오프셋 비율(행군 중 0 = 길 위를 달림, 도착 후 1) */
  private routePos = new Phaser.Math.Vector2();
  private off = { k: 1 };

  constructor() {
    super('menu');
  }

  init(d: { from?: string; intro?: boolean } = {}) {
    this.fromId = d.from ?? null;
    this.intro = !!d.intro;
    this.marchPts = [];
    this.marchTo = null;
    this.marchHeading = null;
    this.sortieOnArrive = false;
  }

  preload() {
    if (!this.textures.exists('worldmap')) this.load.image('worldmap', 'ui/worldmap.jpg');
    for (const [id, meta] of Object.entries(this.gd0().sprites)) {
      if (meta.url && !this.textures.exists(`hero_${id}`)) this.load.spritesheet(`hero_${id}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
  }

  private gd0(): GameData {
    return this.registry.get('gameData') as GameData;
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'map');
    this.gd = this.gd0();
    if (new URLSearchParams(location.search).get('unlockall') === '1') devUnlock(this.gd);
    for (const [id, meta] of Object.entries(this.gd.sprites)) {
      for (const a of meta.anims) if (!this.anims.exists(a.key) && this.textures.exists(`hero_${id}`)) this.anims.create({ key: a.key, frames: this.anims.generateFrameNumbers(`hero_${id}`, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
    }
    this.drawMap();
    this.drawRoutes();
    this.views = ALL_NODES.map((n) => this.drawNode(n));
    this.sel = currentNode(this.gd);
    this.drawArmy();
    this.drawTopBar();
    this.renderPanel();
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      if (isModalOpen(this)) return;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') this.cycle(1);
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') this.cycle(-1);
      else if (ev.key === 'Enter' || ev.key === ' ') this.sortie();
      else if (ev.key === 'Escape') this.go('title');
    });
    this.cameras.main.fadeIn(400, 10, 8, 6);
    if (this.fromId) this.playAdvance(this.fromId);
    else if (this.intro) this.time.delayedCall(450, () => this.banner(tl('184년 — 황건의 난'), tl('탁현에서 의병을 일으키다')));
  }

  // ───────────────────────── 지도 ─────────────────────────
  private drawMap() {
    this.add.rectangle(0, 0, W, H, 0xd8d4c4).setOrigin(0);
    if (this.textures.exists('worldmap')) {
      // 오른쪽 바다 일부는 정보 패널 아래로: 지도를 왼쪽으로 70px 밀어 동쪽 해안 노드가 패널에 가리지 않게
      const im = this.add.image(W / 2 - MAP_SHIFT, H / 2, 'worldmap');
      im.setScale(Math.max(W / im.width, H / im.height));
    } else {
      this.add.rectangle(W / 2, H / 2, W, H, 0x6b6a4a);
    }
    // 한지 질감 + 가장자리 먹 번짐
    if (this.textures.exists('ui_paper')) this.add.tileSprite(0, 0, W, H, 'ui_paper').setOrigin(0).setAlpha(0.1).setBlendMode(Phaser.BlendModes.MULTIPLY);
    const v = this.add.graphics();
    v.fillGradientStyle(0x14110d, 0x14110d, 0x14110d, 0x14110d, 0.55, 0.55, 0, 0).fillRect(0, 0, W, 120);
    v.fillGradientStyle(0x14110d, 0x14110d, 0x14110d, 0x14110d, 0, 0, 0.6, 0.6).fillRect(0, H - 90, W, 90);
    v.fillGradientStyle(0x14110d, 0x14110d, 0x14110d, 0x14110d, 0.45, 0, 0.45, 0).fillRect(0, 0, 90, H);
    // 잠긴 장(2~5장)은 안개
    const fog = this.add.graphics();
    for (const c of CHAPTERS.slice(1)) for (const n of c.nodes) fog.fillStyle(0xe8e2d0, 0.1).fillCircle(n.x, n.y, 46);
  }

  private drawRoutes() {
    const g = this.add.graphics().setDepth(2);
    const sv = loadSave();
    for (let i = 1; i < ALL_NODES.length; i++) {
      const a = ALL_NODES[i - 1];
      const b = ALL_NODES[i];
      const done = (sv.stars[a.id] ?? 0) > 0 && nodeState(this.gd, b) !== 'unknown';
      const known = nodeState(this.gd, b) !== 'unknown';
      this.dashed(g, a, b, done ? C.verm : known ? 0x2a1d14 : 0x3a3026, done ? 4 : 3, done ? 1 : known ? 0.75 : 0.35, done ? 0 : known ? 10 : 6);
    }
  }

  /** 붓 점선(gap 0 = 실선) */
  /** 두 노드 사이 길(살짝 휜 곡선). 점선 그리기와 3형제 행군이 같은 곡선을 쓴다 */
  private routeCurve(a: { x: number; y: number }, b: { x: number; y: number }) {
    const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.12;
    const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.12;
    return new Phaser.Curves.QuadraticBezier(new Phaser.Math.Vector2(a.x, a.y), new Phaser.Math.Vector2(mx, my), new Phaser.Math.Vector2(b.x, b.y));
  }

  /** 이웃한 두 노드 사이 길의 점들(그린 점선과 같은 곡선, 역방향이면 뒤집음) */
  private segPts(from: CampaignNode, to: CampaignNode, n?: number) {
    const fwd = ALL_NODES.indexOf(from) < ALL_NODES.indexOf(to);
    const c = fwd ? this.routeCurve(from, to) : this.routeCurve(to, from);
    const pts = c.getSpacedPoints(n ?? Math.max(8, Math.round(c.getLength() / 6)));
    return fwd ? pts : pts.reverse();
  }

  private dashed(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, col: number, w: number, al: number, gap: number) {
    const curve = this.routeCurve(a, b);
    const pts = curve.getSpacedPoints(Math.max(8, Math.round(curve.getLength() / 6)));
    g.lineStyle(w, col, al);
    for (let k = 1; k < pts.length; k++) {
      if (gap > 0 && Math.floor((k * 6) / gap) % 2 === 1) continue;
      g.lineBetween(pts[k - 1].x, pts[k - 1].y, pts[k].x, pts[k].y);
    }
  }

  private drawNode(n: CampaignNode): NodeView {
    const st = nodeState(this.gd, n);
    const sv = loadSave();
    const R = st === 'unknown' ? 15 : 21;
    const cont = this.add.container(n.x, n.y).setDepth(5);
    // 선택 고리
    const ring = this.add.circle(0, 0, R + 9).setStrokeStyle(2.5, C.goldHi, 0.95).setVisible(false);
    cont.add(ring);
    cont.add(this.add.circle(2, 3, R + 2, 0x000000, 0.35));
    if (st === 'cleared') {
      cont.add(this.add.circle(0, 0, R, 0x2f4a32).setStrokeStyle(2.5, C.goldHi, 1));
      cont.add(this.add.text(0, 0, '✓', { fontFamily: FONT, fontSize: '22px', color: '#e6f3dc', fontStyle: 'bold' }).setOrigin(0.5));
      const s = sv.stars[n.id] ?? 0;
      cont.add(this.add.text(0, R + 10, '★'.repeat(s) + '☆'.repeat(3 - s), mapLabel(13, CSS.gold)).setOrigin(0.5));
    } else if (st === 'next') {
      const pulse = this.add.circle(0, 0, R + 4, C.verm, 0.35);
      cont.add(pulse);
      this.tweens.add({ targets: pulse, scale: 1.7, alpha: 0, duration: 1300, repeat: -1, ease: 'Sine.Out' });
      cont.add(this.add.circle(0, 0, R, C.verm).setStrokeStyle(2.5, C.goldHi, 1));
      cont.add(this.add.text(0, 0, '戰', { fontFamily: FONT_TITLE, fontSize: '20px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    } else if (st === 'locked') {
      cont.add(this.add.circle(0, 0, R, C.ink2).setStrokeStyle(2, C.gold, 0.8));
      cont.add(this.add.text(0, 0, n.id, { fontFamily: FONT_TITLE, fontSize: '14px', color: CSS.dim, fontStyle: 'bold' }).setOrigin(0.5));
    } else {
      cont.add(this.add.circle(0, 0, R, 0x1b1713, 0.85).setStrokeStyle(1.5, C.gold, 0.55));
      cont.add(this.add.text(0, 0, '?', { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5));
    }
    let label: Phaser.GameObjects.Text | null = null;
    if (st !== 'unknown') {
      const ly = n.labelBelow ? n.y + R + (st === 'cleared' ? 32 : 16) : n.y - R - 16;
      label = this.add.text(n.x, ly, n.name, mapLabel(15, st === 'next' ? CSS.gold : CSS.paper)).setOrigin(0.5).setDepth(6);
    }
    const hit = this.add.circle(n.x, n.y, R + 10, 0x000000, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => {
      if (isModalOpen(this)) return;
      cont.setScale(1.12);
    });
    hit.on('pointerout', () => cont.setScale(1));
    hit.on('pointerdown', () => {
      if (isModalOpen(this)) return;
      if (this.sel === n && (st === 'next' || st === 'cleared')) return this.sortie();
      this.select(n);
    });
    return { n, st, ring, label };
  }

  /** 출전 영웅 표시: 주전 제도면 스테이지 출전 인원(deploy.count)대로, 남은 형제는 원군·합류로 */
  private rosterText(stage: GameData['stages'][number]): string {
    const nm = (id: string) => this.gd.heroes[id]?.name ?? id;
    const d = stage.deploy;
    if (!d) return (stage.heroes ?? []).map(nm).join(' · ') || '-';
    const ld = leadDeploy(this.gd, stage);
    if (!ld) return d.count === 1 ? tl('주전 단독') : tl('주전 포함 {0}명', [d.count]);
    const heroes = deployHeroes(this.gd, stage, ld.lead, loadSave().loadouts[stage.id]?.heroes);
    const rest = restBrothers(this.gd, heroes);
    const tail = rest.length && d.reinforce ? tl(' +{0} 원군', [rest.map(nm).join('·')]) : rest.length && d.lateJoin ? tl(' +{0} 합류', [rest.map(nm).join('·')]) : '';
    return (heroes.length === 1 ? tl('{0} 단독', [nm(heroes[0])]) : heroes.map(nm).join(' · ')) + tail;
  }

  /** 시작 금: 단독 출전이면 단기 보정(soloGold) 포함 — 전투 시작 금과 같게 */
  private startGoldOf(stage: GameData['stages'][number]): number {
    return stage.startGold + (stage.deploy?.count === 1 ? (this.gd.heroRules.lead?.soloGold ?? 0) : 0);
  }

  // ───────────────────────── 3형제 군 ─────────────────────────
  private drawArmy() {
    const n = this.sel;
    this.armyAt = n;
    this.routePos.set(n.x, n.y);
    this.off.k = 1;
    this.army = this.add.container(n.x + ARMY_DX, n.y + ARMY_DY).setDepth(8);
    // 깃대 + 劉 깃발
    const flag = this.add.container(-6, -6);
    flag.add(this.add.rectangle(0, 0, 3, 62, 0x3a2a1a).setOrigin(0.5, 1));
    flag.add(this.add.rectangle(2, -60, 30, 36, C.verm).setOrigin(0, 0).setStrokeStyle(1.5, C.goldHi, 0.9));
    flag.add(this.add.text(17, -42, '劉', { fontFamily: FONT_TITLE, fontSize: '20px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    this.tweens.add({ targets: flag, angle: 3, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    this.army.add(flag);
    const ids = ['zhang_fei', 'guan_yu', 'liu_bei'];
    ids.forEach((id, i) => {
      const key = `hero_${id}`;
      if (!this.textures.exists(key)) return;
      const spr = this.add.sprite(6 + i * 14, 4 + (i === 2 ? 4 : 0), key, 0).setOrigin(0.5, 0.98).setScale(0.2);
      if (this.anims.exists(`${id}_idle`)) spr.play({ key: `${id}_idle`, startFrame: i });
      this.army.add(spr);
    });
  }

  /** 승리 후 복귀: 이긴 곳에서 다음 노드로 행군 + 새 싸움터 열림 알림 */
  private playAdvance(from: string) {
    const a = ALL_NODES.find((n) => n.id === from);
    const to = this.sel;
    if (!a || a === to || nodeState(this.gd, to) !== 'next') return;
    this.armyAt = a;
    this.routePos.set(a.x, a.y);
    this.placeArmy();
    this.time.delayedCall(500, () => this.marchTo_(to, () => this.banner(tl('새 싸움터'), `${to.name} — ${to.place}`)));
  }

  private arriveCb: (() => void) | null = null;

  /** 3형제가 길을 따라 달려서 n 으로 이동(지나는 노드를 거쳐). 행군 중 다른 곳을 고르면 그 자리에서 방향을 바꾼다 */
  private marchTo_(n: CampaignNode, onArrive?: () => void) {
    this.arriveCb = onArrive ?? null;
    const cur = this.routePos.clone();
    const ia = ALL_NODES.indexOf(this.armyAt);
    const ib = ALL_NODES.indexOf(n);
    const pts: Phaser.Math.Vector2[] = [];
    let start = ia;
    if (this.marchHeading && this.marchHeading !== this.armyAt) {
      // 행군 도중: 가던 노드 또는 출발 노드 중 목적지 쪽으로 먼저 돌아 들어간다
      const ih = ALL_NODES.indexOf(this.marchHeading);
      const back = Math.abs(ib - ia) < Math.abs(ib - ih) || ib === ia;
      const pivot = back ? this.armyAt : this.marchHeading;
      // 현재 위치에서 가까운 곡선 위 점부터 pivot 까지
      const sp = back ? this.segPts(this.marchHeading, this.armyAt, 40) : this.segPts(this.armyAt, this.marchHeading, 40);
      let k0 = 0;
      let best = Infinity;
      sp.forEach((p, k) => {
        const d = Phaser.Math.Distance.BetweenPoints(p, cur);
        if (d < best) {
          best = d;
          k0 = k;
        }
      });
      pts.push(...sp.slice(k0 + 1));
      start = ALL_NODES.indexOf(pivot);
      if (pivot !== this.armyAt) this.armyAt = pivot;
    }
    const step = ib > start ? 1 : -1;
    for (let i = start; i !== ib; i += step) {
      pts.push(...this.segPts(ALL_NODES[i], ALL_NODES[i + step]).slice(1));
    }
    if (!pts.length) {
      this.marchPts = [];
      this.finishMarch(n);
      return;
    }
    this.marchPts = pts;
    this.marchTo = n;
    this.marchHeading = ALL_NODES[start + step] ?? n;
    this.armyAnim('run');
    this.tweens.killTweensOf(this.off);
    this.tweens.add({ targets: this.off, k: 0, duration: 220, ease: 'Sine.Out', onUpdate: () => this.placeArmy() });
  }

  private placeArmy() {
    this.army.setPosition(this.routePos.x + ARMY_DX * this.off.k, this.routePos.y + ARMY_DY * this.off.k);
  }

  private armyAnim(kind: 'run' | 'idle') {
    for (const s of this.army.list) if (s instanceof Phaser.GameObjects.Sprite) {
      const id = s.texture.key.replace('hero_', '');
      const key = `${id}_${kind}`;
      if (this.anims.exists(key) && s.anims.currentAnim?.key !== key) s.play({ key, startFrame: Math.floor(Math.random() * 3) });
    }
  }

  private finishMarch(n: CampaignNode) {
    this.armyAt = n;
    this.marchTo = null;
    this.marchHeading = null;
    this.armyAnim('idle');
    for (const sp of this.army.list) if (sp instanceof Phaser.GameObjects.Sprite) sp.setFlipX(false);
    this.tweens.killTweensOf(this.off);
    this.tweens.add({ targets: this.off, k: 1, duration: 260, ease: 'Sine.InOut', onUpdate: () => this.placeArmy() });
    const cb = this.arriveCb;
    this.arriveCb = null;
    cb?.();
    if (this.sortieOnArrive) {
      this.sortieOnArrive = false;
      this.sortie();
    }
  }

  /** 행군: 초당 약 160px, 달리는 방향으로 몸을 돌리고 살짝 들썩인다 */
  update(_t: number, dtMs: number) {
    if (!this.marchTo || !this.army) return;
    let budget = (Math.min(dtMs, 50) / 1000) * 160;
    let x = this.routePos.x;
    let y = this.routePos.y;
    let dxSum = 0;
    while (budget > 0 && this.marchPts.length) {
      const p = this.marchPts[0];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= budget) {
        dxSum += p.x - x;
        x = p.x;
        y = p.y;
        budget -= d;
        this.marchPts.shift();
        // 거쳐 가는 노드에 닿으면 기준 노드 갱신
        const hit = ALL_NODES.find((q) => Math.abs(q.x - x) < 0.5 && Math.abs(q.y - y) < 0.5);
        if (hit && hit !== this.armyAt) {
          this.armyAt = hit;
          const i = ALL_NODES.indexOf(hit);
          const ib = ALL_NODES.indexOf(this.marchTo);
          this.marchHeading = i === ib ? hit : ALL_NODES[i + (ib > i ? 1 : -1)];
        }
      } else {
        const r = budget / d;
        dxSum += (p.x - x) * r;
        x += (p.x - x) * r;
        y += (p.y - y) * r;
        budget = 0;
      }
    }
    this.routePos.set(x, y);
    this.placeArmy();
    if (Math.abs(dxSum) > 0.05) for (const s of this.army.list) if (s instanceof Phaser.GameObjects.Sprite) s.setFlipX(dxSum < 0);
    if (!this.marchPts.length) this.finishMarch(this.marchTo);
  }

  private banner(title: string, sub: string) {
    const c = this.add.container(PX / 2, 128).setDepth(50).setAlpha(0);
    const w = 420;
    if (this.textures.exists('ui_lacquer')) c.add(this.add.tileSprite(0, 0, w, 70, 'ui_lacquer').setAlpha(0.95));
    c.add(this.add.rectangle(0, 0, w, 70, C.ink, 0.4).setStrokeStyle(1.5, C.gold, 0.9));
    c.add(this.add.rectangle(-w / 2 + 26, 0, 26, 26, C.verm).setAngle(45));
    c.add(this.add.text(0, -12, title, { fontFamily: FONT_TITLE, fontSize: '24px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5));
    c.add(this.add.text(0, 17, sub, { fontFamily: FONT, fontSize: '14px', color: CSS.paper }).setOrigin(0.5));
    this.tweens.add({ targets: c, alpha: 1, y: 118, duration: 300 });
    this.tweens.add({ targets: c, alpha: 0, delay: 2600, duration: 500, onComplete: () => c.destroy() });
  }

  // ───────────────────────── 상단 바 ─────────────────────────
  private drawTopBar() {
    if (this.textures.exists('ui_lacquer')) this.add.tileSprite(0, 0, W, TOP, 'ui_lacquer').setOrigin(0).setDepth(20);
    this.add.rectangle(0, 0, W, TOP, C.ink2, 0.45).setOrigin(0).setDepth(20);
    this.add.rectangle(0, TOP, W, 1.5, C.gold, 0.85).setOrigin(0).setDepth(20);
    new UiButton(this, 18, TOP / 2, 112, 36, tl('← 타이틀'), () => this.go('title'), { origin: 'left', size: 14, depth: 21 });
    this.add.text(150, TOP / 2, '天下', { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(21);
    this.add.text(214, TOP / 2, tl('천하 지도'), { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(21);
    const sv = loadSave();
    const cleared = CHAPTERS[0].nodes.filter((n) => (sv.stars[n.id] ?? 0) > 0).length;
    const stars = CHAPTERS[0].nodes.reduce((a, n) => a + (sv.stars[n.id] ?? 0), 0);
    this.add.text(340, TOP / 2, tl('1장 도원결의  {0}/3 승리 · ★ {1}/9 · 병장기 {2}', [cleared, stars, sv.armament]), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(21);
    const d = diffDef(this.gd, currentDiff());
    const keys = Object.keys(this.gd.enemies).filter((k) => this.gd.enemies[k].report);
    new UiButton(this, W - 18, TOP / 2, 74, 36, tl('설정'), () => openSettings(this, this.gd, { onChange: () => this.scene.restart(), onReset: () => this.scene.restart() }), { origin: 'right', size: 14, depth: 21 });
    new UiButton(this, W - 100, TOP / 2, 128, 36, tl('圖鑑 도감 {0}/{1}', [keys.filter((k) => sv.codex[k]).length, keys.length]), () => this.go('codex'), { origin: 'right', size: 14, depth: 21 });
    new UiButton(this, W - 236, TOP / 2, 150, 36, tl('난이도: {0}', [d.name]), () =>
      openDifficulty(this, this.gd, { mode: 'change', onPick: () => this.scene.restart() }), { origin: 'right', size: 14, depth: 21, tone: currentDiff() === 'normal' ? 'ink' : currentDiff() === 'hard' ? 'verm' : 'jade' });
  }

  // ───────────────────────── 정보 패널 ─────────────────────────
  private select(n: CampaignNode) {
    this.sel = n;
    this.sortieOnArrive = false;
    this.renderPanel();
    // 갈 수 있는 곳(승리·다음 싸움터)을 고르면 3형제가 그곳까지 달려간다
    const st = nodeState(this.gd, n);
    if ((st === 'next' || st === 'cleared') && (n !== this.armyAt || this.marchTo)) this.marchTo_(n);
  }

  private cycle(d: number) {
    const open = ALL_NODES.filter((n) => nodeState(this.gd, n) !== 'unknown');
    const i = open.indexOf(this.sel);
    this.select(open[(i + d + open.length) % open.length] ?? open[0]);
  }

  private renderPanel() {
    for (const o of this.panel) o.destroy();
    this.panel = [];
    const before = new Set(this.children.list);
    for (const v of this.views) {
      v.ring.setVisible(v.n === this.sel);
    }
    const n = this.sel;
    const st = nodeState(this.gd, n);
    const ch = chapterOf(n.id)!;
    const sv = loadSave();
    const y0 = TOP + 16;
    const PH = H - y0 - 16;
    frame(this, PX, y0, PW, PH, { depth: 30, alpha: 0.93 });
    const x = PX + 22;
    let y = y0 + 22;
    this.add.text(x, y, tl('{0}장  {1}', [ch.no, ch.title]), { fontFamily: FONT_TITLE, fontSize: '15px', color: CSS.gold, fontStyle: 'bold' }).setDepth(31);
    this.add.text(PX + PW - 22, y + 1, ch.hanja, { fontFamily: FONT_TITLE, fontSize: '14px', color: CSS.mute }).setOrigin(1, 0).setDepth(31);
    y += 30;
    const known = st !== 'unknown';
    fitText(this.add.text(x, y, known ? n.name : tl('아직 모르는 곳'), { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.paper, fontStyle: 'bold' }).setDepth(31), PW - 44);
    y += 46;
    this.add.text(x, y, known ? tl('{0}  ·  {1}년', [n.place, n.year]) : tl('{0}년 무렵', [n.year]), { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setDepth(31);
    y += 30;
    const g = this.add.graphics().setDepth(31);
    g.lineStyle(1, C.gold, 0.35).lineBetween(x, y, PX + PW - 22, y);
    g.fillStyle(C.verm, 1).fillRect(x, y - 2, 5, 5);
    y += 16;
    if (known) {
      const stage = this.gd.stages.find((s) => s.id === n.id)!;
      this.add.text(x, y, n.story ?? stage.note, { fontFamily: FONT, fontSize: '14px', color: CSS.paper, lineSpacing: 6, wordWrap: { width: PW - 44, useAdvancedWrap: true } }).setDepth(31);
      y += 104;
      const facts: [string, string][] = [
        [tl('웨이브'), `${stage.waves.length}`],
        [tl('시작 금 · 생명'), `${this.startGoldOf(stage)} · ${stage.lives}`],
        [tl('출전 영웅'), this.rosterText(stage)],
        [tl('적장'), n.boss ? tl('{0} (보스)', [n.boss]) : stage.duels ? tl('있음 · 일기토') : '-'],
        [tl('최고 기록'), (sv.stars[n.id] ?? 0) > 0 ? '★'.repeat(sv.stars[n.id]) + '☆'.repeat(3 - sv.stars[n.id]) : tl('미클리어')],
      ];
      for (const [k, v] of facts) {
        const kt = this.add.text(x, y, k, { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setDepth(31);
        const vt = this.add.text(PX + PW - 22, y, v, { fontFamily: FONT, fontSize: '13px', color: k === tl('최고 기록') ? CSS.gold : CSS.paper, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(31);
        fitText(vt, PW - 44 - kt.width - 10);
        y += 25;
      }
      // 첫 승리 때 받은 경험치(장수 성장)
      const xl = stageXpLog(n.id);
      if (xl && Object.keys(xl).length) {
        this.add.text(x, y, tl('획득 경험치'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setDepth(31);
        y += 20;
        this.add
          .text(PX + PW - 22, y, Object.entries(xl).map(([id, v]) => `${this.gd.heroes[id]?.name ?? id} +${v}`).join(' · '), { fontFamily: FONT, fontSize: '12px', color: CSS.jade, fontStyle: 'bold' })
          .setOrigin(1, 0)
          .setDepth(31);
        y += 25;
      }
      y += 12;
      if (st === 'locked') {
        const prev = ALL_NODES[ALL_NODES.indexOf(n) - 1];
        this.add.text(PX + PW / 2, y + 22, tl('{0} 승리 후 열립니다', [prev?.name ?? tl('이전 전투')]), { fontFamily: FONT, fontSize: '14px', color: CSS.verm, fontStyle: 'bold' }).setOrigin(0.5).setDepth(31);
      } else {
        new UiButton(this, PX + PW / 2, y + 24, PW - 44, 50, st === 'cleared' ? tl('다시 출진 준비  ▶') : tl('출진 준비  ▶'), () => this.sortie(), { size: 18, depth: 32, tone: st === 'next' ? 'verm' : 'gold' });
      }
    } else {
      this.add
        .text(x, y, tl('{0}장 「{1}」({2}년)\n\n앞선 싸움을 이겨 나가면\n이 땅의 이야기가 열립니다.\n\n체험판은 1장까지 플레이할 수 있습니다.', [ch.no, ch.title, ch.years]), { fontFamily: FONT, fontSize: '14px', color: CSS.dim, lineSpacing: 5, wordWrap: { width: PW - 44 } })
        .setDepth(31);
    }
    // 범례
    const ly = H - 16 - 146;
    this.add.graphics().setDepth(31).lineStyle(1, C.gold, 0.25).lineBetween(x, ly - 10, PX + PW - 22, ly - 10);
    const legend: [number, string, string][] = [
      [0x2f4a32, '✓', tl('승리한 곳')],
      [C.verm, '戰', tl('다음 싸움터')],
      [C.ink2, '1-3', tl('아직 잠긴 싸움터')],
      [0x1b1713, '?', tl('아직 모르는 곳')],
    ];
    legend.forEach(([col, t, lab], i) => {
      const lx = x + (i % 2) * 132;
      const yy = ly + 14 + Math.floor(i / 2) * 32;
      this.add.circle(lx + 11, yy, 11, col).setStrokeStyle(1.5, C.gold, 0.8).setDepth(31);
      this.add.text(lx + 11, yy, t, { fontFamily: FONT_TITLE, fontSize: t.length > 1 ? '9px' : '12px', color: '#f3e9d2', fontStyle: 'bold' }).setOrigin(0.5).setDepth(31);
      this.add.text(lx + 28, yy, lab, { fontFamily: FONT, fontSize: '12px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(31);
    });
    const fy = ly + 82;
    this.add.rectangle(x + 11, fy, 18, 22, C.verm).setStrokeStyle(1, C.goldHi, 0.9).setDepth(31);
    this.add.text(x + 11, fy, '劉', { fontFamily: FONT_TITLE, fontSize: '12px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5).setDepth(31);
    this.add.text(x + 28, fy, tl('3형제 군 (현재 위치)'), { fontFamily: FONT, fontSize: '12px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(31);
    // 실측용 장각 스테이지(개발)
    const boss = this.gd.stages.find((s) => s.test);
    if (boss)
      this.add
        .text(PX + PW - 22, fy, tl('실측: 장각 ›'), { fontFamily: FONT, fontSize: '11px', color: CSS.mute })
        .setOrigin(1, 0.5)
        .setDepth(31)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => !isModalOpen(this) && this.go('game', { stageId: boss.id }));
    this.add.text(PX + PW / 2, H - 34, tl('← → 싸움터 고르기 · Enter 출진 · Esc 타이틀'), { fontFamily: FONT, fontSize: '11px', color: CSS.mute }).setOrigin(0.5, 0).setDepth(31);
    this.panel = this.children.list.filter((o) => !before.has(o));
  }

  private sortie() {
    const st = nodeState(this.gd, this.sel);
    if (st !== 'next' && st !== 'cleared') return;
    // 아직 달려가는 중이면 도착한 뒤 출진
    if (this.marchTo) {
      this.sortieOnArrive = true;
      return;
    }
    this.go('prep', { stageId: this.sel.id });
  }

  private go(key: string, data?: object) {
    this.cameras.main.fadeOut(260, 10, 8, 6);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(key, data));
  }
}

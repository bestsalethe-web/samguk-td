// 적 정보 카드(기획안 9장): 신규 적·적장 첫 등장 시 일시정지 카드 → 확인 시 도감 등록
// 일반 신규 적 카드는 스테이지당 2장 상한. 적장 카드는 일기토 신청 화면과 통합(상한 제외).
// 상한을 넘거나 적장과 같은 웨이브에 처음 나오는 일반 적은 카드 없이 등록(적장 카드에 한 줄 병기)
import Phaser from 'phaser';
import type { EnemyDef, GameData, SpawnDef, SpriteMeta, StageDef } from '../types';
import { ENEMY_COLORS, FAMILY_STYLE, FONT } from './entities';
import type { Enemy } from './entities';
import { loadSave, registerCodex, writeSave } from './save';
import { C, CSS, FONT_TITLE, drawFrame } from '../ui/theme';
import { tl } from '../i18n';

const W = 1280;
const H = 720;

/** 적·병사 동작 시트 로드(도감·출진 준비 등 전투 밖 화면의 preload에서 호출) */
export function preloadUnitSheets(sc: Phaser.Scene, gd: GameData) {
  for (const meta of Object.values(gd.unitSprites)) {
    if (meta.url && !sc.textures.exists(`unit_${meta.key}`)) sc.load.spritesheet(`unit_${meta.key}`, meta.url, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
  }
}

/** 걷기 애니메이션 등록(전투 화면과 같은 키, 이미 있으면 건너뜀) */
export function ensureUnitAnims(sc: Phaser.Scene, gd: GameData) {
  for (const meta of Object.values(gd.unitSprites)) {
    const tex = `unit_${meta.key}`;
    if (!sc.textures.exists(tex)) continue;
    for (const a of meta.anims) {
      const key = `${tex}_${a.key.split('_').pop()}`;
      if (!sc.anims.exists(key)) sc.anims.create({ key, frames: sc.anims.generateFrameNumbers(tex, { frames: a.frames }), frameRate: a.frameRate, repeat: a.repeat });
    }
  }
}

/**
 * 적 초상(전투 화면과 같은 동작 스프라이트). 시트가 없으면 예전 도형으로 대체.
 * size = 반지름 기준 크기. seen=false 면 먹 실루엣(도감 미발견).
 */
export function enemyIcon(sc: Phaser.Scene, key: string, def: EnemyDef, x: number, y: number, size = 30, seen = true): Phaser.GameObjects.Container {
  const boss = def.kind === '보스';
  const leader = def.kind === '적장';
  const r = size;
  const gd = sc.registry.get('gameData') as GameData | undefined;
  const meta: SpriteMeta | undefined = def.sprite ? gd?.unitSprites[def.sprite] : undefined;
  const tex = meta ? `unit_${meta.key}` : '';
  if (meta && sc.textures.exists(tex)) {
    const ring = boss ? C.verm : leader ? C.goldHi : C.gold;
    const parts: Phaser.GameObjects.GameObject[] = [
      sc.add.circle(0, 0, r + 14, C.ink, 0.92).setStrokeStyle(leader || boss ? 3 : 2, ring, seen ? 0.95 : 0.4),
      sc.add.circle(0, 0, r + 9, 0x000000, 0).setStrokeStyle(1, ring, seen ? 0.35 : 0.15),
      sc.add.ellipse(0, r * 0.95, r * 1.6, r * 0.42, 0x000000, 0.45),
    ];
    // 발 기준점을 원 아래쪽에 맞추고 몸 높이를 원 지름 정도로
    const bodyPx = (meta as SpriteMeta & { bodyHeightPx?: number }).bodyHeightPx ?? meta.frameHeight * 0.8;
    const want = (r + 10) * 2 * (boss ? 1.05 : 0.95);
    const air = def.flying ? r * 0.25 : 0;
    const spr = sc.add.sprite(0, r * 0.98 - air, tex, 0).setOrigin(meta.origin.x, meta.origin.y).setScale(want / bodyPx);
    if (seen && sc.anims.exists(`${tex}_walk`)) spr.play(`${tex}_walk`);
    if (!seen) spr.setTintFill(0x0d0b09).setAlpha(0.85);
    if (meta.faceLeft) spr.setFlipX(true);
    parts.push(spr);
    return sc.add.container(x, y, parts);
  }
  const color = boss ? 0x7a1f1f : leader ? 0xc0392b : ENEMY_COLORS[key] ?? 0xc9b458;
  const parts: Phaser.GameObjects.GameObject[] = [sc.add.circle(0, 0, r + 12, 0x000000, 0.35)];
  if (leader) parts.push(sc.add.circle(0, 0, r + 8, 0xf2d27a, 0.18).setStrokeStyle(3, 0xf2d27a));
  // Polygon은 점 좌표의 경계 상자 중심이 원점이 되므로 양수 좌표로 그림
  if (def.flying) parts.push(sc.add.polygon(0, 0, [r, 0, 2 * r, r + 4, r, 2 * r + 8, 0, r + 4], color).setStrokeStyle(3, 0xffffff));
  else if (leader) {
    const pts: number[] = [];
    for (let k = 0; k < 6; k++) pts.push(r + Math.cos((Math.PI / 3) * k) * r, r + Math.sin((Math.PI / 3) * k) * r);
    parts.push(sc.add.polygon(0, 0, pts, color).setStrokeStyle(3, 0xf2d27a));
  } else if (def.cavalry) parts.push(sc.add.triangle(0, 0, 0, 2 * r, 2 * r, 2 * r, r, 0, color).setStrokeStyle(3, 0x222222));
  else if (def.archerReduction) parts.push(sc.add.rectangle(0, 0, r * 2, r * 2, color).setStrokeStyle(3, 0x4a3a20));
  else parts.push(sc.add.circle(0, 0, r, color).setStrokeStyle(3, 0x222222));
  if (boss || leader) parts.push(sc.add.text(0, 0, def.name[0], { fontFamily: FONT, fontSize: `${Math.round(r * 0.95)}px`, color: leader ? '#fff4d0' : '#f2d27a', fontStyle: 'bold' }).setOrigin(0.5));
  else if (def.speedAura) parts.push(sc.add.text(0, 0, tl('북'), { fontFamily: FONT, fontSize: `${Math.round(r * 0.8)}px`, color: '#2a0f1a', fontStyle: 'bold' }).setOrigin(0.5));
  const c = sc.add.container(x, y, parts);
  if (!seen) c.setAlpha(0.25);
  return c;
}

/** 카드 본문(아이콘·이름·특성 3줄·약점 타워·정사/연의). 높이 반환 */
export function reportBody(sc: Phaser.Scene, key: string, def: EnemyDef, x: number, y: number, w: number, extra: string[] = []): { objs: Phaser.GameObjects.GameObject[]; h: number } {
  const rp = def.report;
  const objs: Phaser.GameObjects.GameObject[] = [];
  objs.push(enemyIcon(sc, key, def, x + 52, y + 56, def.kind === '일반' ? 26 : 30));
  const kind = def.kind === '일반' ? (def.flying ? tl('공중') : def.cavalry ? tl('기병') : tl('보병')) : tl(def.kind);
  const tagBg = def.kind === '보스' ? '#7a1f1f' : def.kind === '적장' ? '#8a2a1f' : '#3a3026';
  const name = sc.add.text(x + 112, y + 6, def.name, { fontFamily: FONT_TITLE, fontSize: '32px', color: CSS.paper, fontStyle: 'bold' });
  objs.push(name);
  objs.push(
    sc.add.text(x + 112 + name.width + 12, y + 16, `${kind}${def.power ? tl(' · 무력 {0}', [def.power]) : ''}`, { fontFamily: FONT, fontSize: '15px', color: '#fbe3da', backgroundColor: tagBg, padding: { x: 7, y: 3 } }),
  );
  const stat = tl('체력 {0} · 이속 {1} · 물리방어 {2}% · 술법저항 {3}% · 목숨 {4} · 사기 저항 {5}', [def.hp.toLocaleString(), def.speed, Math.round(def.armor * 100), Math.round(def.magicResist * 100), def.livesCost, tl(def.morale ?? '하')]);
  objs.push(sc.add.text(x + 112, y + 52, stat, { fontFamily: FONT, fontSize: '13px', color: CSS.dim }));
  let yy = y + 82;
  for (const t of rp?.traits ?? []) {
    objs.push(sc.add.text(x + 112, yy, `• ${t}`, { fontFamily: FONT, fontSize: '17px', color: CSS.paper }));
    yy += 27;
  }
  yy += 4;
  objs.push(sc.add.text(x + 112, yy + 4, tl('약점 타워'), { fontFamily: FONT, fontSize: '14px', color: CSS.gold, fontStyle: 'bold' }));
  let bx = x + 196;
  for (const f of rp?.weak ?? []) {
    const st = FAMILY_STYLE[f];
    if (!st) continue;
    objs.push(sc.add.rectangle(bx, yy, 28, 28, st.color).setOrigin(0).setStrokeStyle(1.5, C.goldHi));
    objs.push(sc.add.text(bx + 14, yy + 14, st.short, { fontFamily: FONT, fontSize: '15px', color: '#fff', fontStyle: 'bold' }).setOrigin(0.5));
    objs.push(sc.add.text(bx + 34, yy + 5, st.name, { fontFamily: FONT, fontSize: '15px', color: CSS.paper }));
    bx += 98;
  }
  yy += 40;
  if (rp?.history) {
    objs.push(sc.add.text(x + 20, yy, `史  ${rp.history}`, { fontFamily: FONT, fontSize: '14px', color: CSS.dim, fontStyle: 'italic', wordWrap: { width: w - 40 } }));
    yy += 26;
  }
  for (const e of extra) {
    objs.push(sc.add.text(x + 20, yy, e, { fontFamily: FONT, fontSize: '15px', color: '#ffd9a0', wordWrap: { width: w - 40 } }));
    yy += 24;
  }
  return { objs, h: yy - y + 6 };
}

/** 칠기 패널(공통 테마): 나무결 + 먹 바탕 + 금 테두리 + 상단 머리띠. 컨테이너에 담을 수 있게 반환 */
export function themedPanel(sc: Phaser.Scene, x: number, y: number, w: number, h: number, accent: number = C.gold, head: number = C.ink3): Phaser.GameObjects.Container {
  const objs: Phaser.GameObjects.GameObject[] = [];
  objs.push(sc.add.rectangle(x + 6, y + 8, w, h, 0x000000, 0.45).setOrigin(0));
  if (sc.textures.exists('ui_lacquer')) objs.push(sc.add.tileSprite(x, y, w, h, 'ui_lacquer').setOrigin(0));
  objs.push(sc.add.rectangle(x, y, w, h, C.ink, 0.55).setOrigin(0));
  objs.push(sc.add.rectangle(x, y, w, 46, head, 0.85).setOrigin(0));
  const g = sc.add.graphics();
  g.lineStyle(1, accent, 0.5).lineBetween(x + 6, y + 46, x + w - 6, y + 46);
  drawFrame(g, x, y, w, h, accent, true);
  objs.push(g);
  return sc.add.container(0, 0, objs);
}

export interface ReportCtx {
  scene: Phaser.Scene;
  gd: GameData;
  stage: StageDef;
  setModal(on: boolean): void;
  toast(msg: string, secs?: number): void;
}

/** 적장 카드에 병기할 정보(일기토 화면 겸용) */
export interface LeaderIntro {
  key: string;
  def: EnemyDef;
  extra: string[];
}

export class ReportSystem {
  enabled: boolean;
  shown: string[] = [];
  registered: string[] = [];
  cap = 2;
  private seen: Set<string>;
  private deferred = new Set<string>();
  private open: Phaser.GameObjects.Container | null = null;
  private dimLayer: Phaser.GameObjects.Rectangle | null = null;
  /** 카드의 「다시 보지 않기」 체크 상태(닫을 때 설정에 반영) */
  private dontShow = false;
  private onClose: (() => void) | null = null;

  constructor(private ctx: ReportCtx) {
    const s = loadSave();
    this.enabled = s.settings.reportCards && !ctx.stage.test;
    this.seen = new Set(Object.keys(s.codex));
  }

  get busy(): boolean {
    return this.open != null;
  }

  isNew(key: string): boolean {
    return !this.seen.has(key);
  }

  /** 웨이브 시작: 미확인 적장과 같은 웨이브에 처음 나오는 일반 적은 적장 카드에 병기 */
  onWave(spawns: SpawnDef[]) {
    this.deferred.clear();
    const en = this.ctx.gd.enemies;
    const leaderNew = spawns.some((s) => en[s.enemy]?.kind === '적장' && this.isNew(s.enemy));
    if (!leaderNew) return;
    for (const s of spawns) if (en[s.enemy]?.kind === '일반' && this.isNew(s.enemy) && !en[s.enemy]?.report?.basic) this.deferred.add(s.enemy);
  }

  private mark(key: string) {
    this.seen.add(key);
    if (this.ctx.stage.test) return;
    if (registerCodex(key)) this.registered.push(key);
  }

  /**
   * 적 등장 처리. 일반 적 카드는 여기서 띄우고, 적장·보스는 정보만 돌려줌(호출부에서 일기토 화면 또는 카드)
   * 반환: 적장·보스 첫 등장이면 LeaderIntro, 아니면 null
   */
  onSpawn(e: Enemy): LeaderIntro | null {
    const key = e.key;
    if (!this.isNew(key)) return null;
    const def = e.def;
    this.mark(key);
    if (def.kind !== '일반') {
      const extra = [...this.deferred].map((k) => tl('신규 병력 「{0}」: {1}', [this.ctx.gd.enemies[k].name, this.ctx.gd.enemies[k].report?.traits[0] ?? '']));
      for (const k of this.deferred) this.mark(k);
      this.deferred.clear();
      return this.enabled ? { key, def, extra } : null;
    }
    if (!this.enabled || def.report?.basic) return null;
    if (this.deferred.has(key)) {
      // 카드 없이 등록, 적장 카드에 한 줄 병기(deferred 유지)
      this.ctx.toast(tl('신규 적 「{0}」 등장 · 적장 보고에 함께 기록', [def.name]), 2.5);
      return null;
    }
    if (this.shown.length >= this.cap) {
      this.ctx.toast(tl('신규 적 「{0}」 도감 등록 (보고 카드는 스테이지당 {1}장)', [def.name, this.cap]), 2.5);
      return null;
    }
    this.shown.push(key);
    this.show(key, def, []);
    return null;
  }

  /** 일반 카드(일반 신규 적·보스·일기토 횟수 소진 적장) */
  show(key: string, def: EnemyDef, extra: string[], footer?: string) {
    if (this.open) return;
    const sc = this.ctx.scene;
    const pw = 760;
    const body = reportBody(sc, key, def, 0, 0, pw, extra);
    const ph = 60 + body.h + (footer ? 30 : 0) + 70;
    const px = W / 2 - pw / 2;
    const py = H / 2 - ph / 2;
    const ui = sc.add.container(0, 0).setDepth(210);
    // 배경 어둡게(약하게): 카드 밖 클릭이 전투로 새지 않게
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.35).setInteractive().setDepth(209);
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    this.dimLayer = dim;
    ui.add(themedPanel(sc, px, py, pw, ph, def.kind === '보스' ? C.vermHi : C.gold, def.kind === '보스' ? 0x5a1a14 : C.ink3));
    ui.add(sc.add.text(px + 20, py + 23, def.kind === '보스' ? tl('敵情 · 적 정보 — 보스 출현') : tl('敵情 · 적 정보 — 신규 적'), { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5));
    ui.add(sc.add.text(px + pw - 20, py + 23, tl('확인 시 도감 등록'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(1, 0.5));
    const inner = sc.add.container(px + 10, py + 56, body.objs);
    ui.add(inner);
    if (footer) ui.add(sc.add.text(px + 30, py + 56 + body.h, footer, { fontFamily: FONT, fontSize: '15px', color: '#ff9a8a', fontStyle: 'bold' }));
    const bx = W / 2;
    const by = py + ph - 36;
    const ok = sc.add.rectangle(bx, by, 220, 46, 0x6a231c, 0.95).setStrokeStyle(1.5, C.vermHi).setInteractive({ useHandCursor: true });
    ok.on('pointerover', () => ok.setFillStyle(0x842c23, 0.95));
    ok.on('pointerout', () => ok.setFillStyle(0x6a231c, 0.95));
    ok.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.close();
    });
    ui.add(ok);
    ui.add(sc.add.text(bx, by, tl('확인 (스페이스)'), { fontFamily: FONT, fontSize: '18px', color: '#fbe3da', fontStyle: 'bold' }).setOrigin(0.5));
    // 「다시 보지 않기」 체크(왼쪽 아래). 체크 후 닫으면 적 정보 카드 꺼짐(설정에서 다시 켬)
    this.dontShow = false;
    const cx = px + 26;
    const box = sc.add.rectangle(cx, by, 24, 24, C.ink, 0.9).setStrokeStyle(1.5, C.gold, 0.9).setInteractive({ useHandCursor: true });
    const tick = sc.add.text(cx, by - 1, '✓', { fontFamily: FONT, fontSize: '20px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5).setVisible(false);
    const lbl = sc.add.text(cx + 20, by, tl('다시 보지 않기'), { fontFamily: FONT, fontSize: '17px', color: CSS.paper }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
    const toggle = (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev?.stopPropagation?.();
      this.dontShow = !this.dontShow;
      tick.setVisible(this.dontShow);
      box.setStrokeStyle(1.5, this.dontShow ? C.goldHi : C.gold, 0.9);
    };
    box.on('pointerdown', toggle);
    lbl.on('pointerdown', toggle);
    ui.add([box, tick, lbl]);
    // 크기 축소(화면 중앙 기준 72%)
    const k = 0.72;
    ui.setScale(k).setPosition(((1 - k) * W) / 2, ((1 - k) * H) / 2);
    ui.setAlpha(0);
    sc.tweens.add({ targets: ui, alpha: 1, duration: 160 });
    this.open = ui;
    this.ctx.setModal(true);
  }

  close() {
    if (!this.open) return;
    this.open.destroy();
    this.open = null;
    this.dimLayer?.destroy();
    this.dimLayer = null;
    if (this.dontShow) {
      this.dontShow = false;
      this.enabled = false;
      loadSave().settings.reportCards = false;
      writeSave();
      this.ctx.toast(tl('적 정보 카드를 껐습니다 (설정에서 다시 켤 수 있음)'), 3);
    }
    this.ctx.setModal(false);
    this.onClose?.();
    this.onClose = null;
  }
}

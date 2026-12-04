// 적정 보고 카드(기획안 9장): 신규 적·적장 첫 등장 시 일시정지 카드 → 확인 시 도감 등록
// 일반 신규 적 카드는 스테이지당 2장 상한. 적장 카드는 일기토 신청 화면과 통합(상한 제외).
// 상한을 넘거나 적장과 같은 웨이브에 처음 나오는 일반 적은 카드 없이 등록(적장 카드에 한 줄 병기)
import Phaser from 'phaser';
import type { EnemyDef, GameData, SpawnDef, StageDef } from '../types';
import { ENEMY_COLORS, FAMILY_STYLE, FONT } from './entities';
import type { Enemy } from './entities';
import { loadSave, registerCodex } from './save';

const W = 1280;
const H = 720;

/** 적 아이콘(전투 화면 도형과 같은 모양·색) */
export function enemyIcon(sc: Phaser.Scene, key: string, def: EnemyDef, x: number, y: number, size = 30): Phaser.GameObjects.Container {
  const boss = def.kind === '보스';
  const leader = def.kind === '적장';
  const r = size;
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
  else if (def.speedAura) parts.push(sc.add.text(0, 0, '북', { fontFamily: FONT, fontSize: `${Math.round(r * 0.8)}px`, color: '#2a0f1a', fontStyle: 'bold' }).setOrigin(0.5));
  return sc.add.container(x, y, parts);
}

/** 카드 본문(아이콘·이름·특성 3줄·약점 타워·정사/연의). 높이 반환 */
export function reportBody(sc: Phaser.Scene, key: string, def: EnemyDef, x: number, y: number, w: number, extra: string[] = []): { objs: Phaser.GameObjects.GameObject[]; h: number } {
  const rp = def.report;
  const objs: Phaser.GameObjects.GameObject[] = [];
  objs.push(enemyIcon(sc, key, def, x + 52, y + 56, def.kind === '일반' ? 26 : 30));
  const kind = def.kind === '일반' ? (def.flying ? '공중' : def.cavalry ? '기병' : '보병') : def.kind;
  const tagBg = def.kind === '보스' ? '#7a1f1f' : def.kind === '적장' ? '#8a1f1a' : '#3a3f48';
  objs.push(sc.add.text(x + 110, y + 8, def.name, { fontFamily: FONT, fontSize: '30px', color: '#fff4d0', fontStyle: 'bold' }));
  objs.push(
    sc.add.text(x + 112 + def.name.length * 31 + 8, y + 16, `${kind}${def.power ? ` · 무력 ${def.power}` : ''}`, { fontFamily: FONT, fontSize: '15px', color: '#fff', backgroundColor: tagBg, padding: { x: 6, y: 3 } }),
  );
  const stat = `체력 ${def.hp.toLocaleString()} · 이속 ${def.speed} · 물리방어 ${Math.round(def.armor * 100)}% · 술법저항 ${Math.round(def.magicResist * 100)}% · 목숨 ${def.livesCost} · 사기 저항 ${def.morale ?? '하'}`;
  objs.push(sc.add.text(x + 112, y + 52, stat, { fontFamily: FONT, fontSize: '13px', color: '#bdb8a8' }));
  let yy = y + 82;
  for (const t of rp?.traits ?? []) {
    objs.push(sc.add.text(x + 112, yy, `• ${t}`, { fontFamily: FONT, fontSize: '17px', color: '#f2efe6' }));
    yy += 27;
  }
  yy += 4;
  objs.push(sc.add.text(x + 112, yy + 4, '약점 타워', { fontFamily: FONT, fontSize: '14px', color: '#f2d27a', fontStyle: 'bold' }));
  let bx = x + 196;
  for (const f of rp?.weak ?? []) {
    const st = FAMILY_STYLE[f];
    if (!st) continue;
    objs.push(sc.add.rectangle(bx, yy, 28, 28, st.color).setOrigin(0).setStrokeStyle(2, 0xf2efe6));
    objs.push(sc.add.text(bx + 14, yy + 14, st.short, { fontFamily: FONT, fontSize: '15px', color: '#fff', fontStyle: 'bold' }).setOrigin(0.5));
    objs.push(sc.add.text(bx + 34, yy + 5, st.name, { fontFamily: FONT, fontSize: '15px', color: '#f2efe6' }));
    bx += 98;
  }
  yy += 40;
  if (rp?.history) {
    objs.push(sc.add.text(x + 20, yy, `史  ${rp.history}`, { fontFamily: FONT, fontSize: '14px', color: '#cfc2a0', fontStyle: 'italic', wordWrap: { width: w - 40 } }));
    yy += 26;
  }
  for (const e of extra) {
    objs.push(sc.add.text(x + 20, yy, e, { fontFamily: FONT, fontSize: '15px', color: '#ffd9a0', wordWrap: { width: w - 40 } }));
    yy += 24;
  }
  return { objs, h: yy - y + 6 };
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
      const extra = [...this.deferred].map((k) => `신규 병력 「${this.ctx.gd.enemies[k].name}」: ${this.ctx.gd.enemies[k].report?.traits[0] ?? ''}`);
      for (const k of this.deferred) this.mark(k);
      this.deferred.clear();
      return this.enabled ? { key, def, extra } : null;
    }
    if (!this.enabled || def.report?.basic) return null;
    if (this.deferred.has(key)) {
      // 카드 없이 등록, 적장 카드에 한 줄 병기(deferred 유지)
      this.ctx.toast(`신규 적 「${def.name}」 등장 · 적장 보고에 함께 기록`, 2.5);
      return null;
    }
    if (this.shown.length >= this.cap) {
      this.ctx.toast(`신규 적 「${def.name}」 도감 등록 (보고 카드는 스테이지당 ${this.cap}장)`, 2.5);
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
    const dim = sc.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    ui.add(dim);
    const border = def.kind === '보스' ? 0xd9443a : 0xc9a04a;
    ui.add(sc.add.rectangle(px, py, pw, ph, 0x1c1812, 0.98).setOrigin(0).setStrokeStyle(4, border));
    ui.add(sc.add.rectangle(px, py, pw, 44, def.kind === '보스' ? 0x5a1410 : 0x3a2a14).setOrigin(0));
    ui.add(sc.add.text(px + 18, py + 22, def.kind === '보스' ? '敵情報告 · 적정 보고 — 보스 출현' : '敵情報告 · 적정 보고 — 신규 적', { fontFamily: FONT, fontSize: '19px', color: '#ffe9a8', fontStyle: 'bold' }).setOrigin(0, 0.5));
    ui.add(sc.add.text(px + pw - 18, py + 22, '확인 시 도감 등록', { fontFamily: FONT, fontSize: '13px', color: '#cfc2a0' }).setOrigin(1, 0.5));
    const inner = sc.add.container(px + 10, py + 56, body.objs);
    ui.add(inner);
    if (footer) ui.add(sc.add.text(px + 30, py + 56 + body.h, footer, { fontFamily: FONT, fontSize: '15px', color: '#ff9a8a', fontStyle: 'bold' }));
    const bx = W / 2;
    const by = py + ph - 36;
    const ok = sc.add.rectangle(bx, by, 220, 46, 0x8a1f1a).setStrokeStyle(3, 0xffe066).setInteractive({ useHandCursor: true });
    ok.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.close();
    });
    ui.add(ok);
    ui.add(sc.add.text(bx, by, '확인 (스페이스)', { fontFamily: FONT, fontSize: '18px', color: '#fff', fontStyle: 'bold' }).setOrigin(0.5));
    ui.setAlpha(0);
    sc.tweens.add({ targets: ui, alpha: 1, duration: 160 });
    this.open = ui;
    this.ctx.setModal(true);
  }

  close() {
    if (!this.open) return;
    this.open.destroy();
    this.open = null;
    this.ctx.setModal(false);
    this.onClose?.();
    this.onClose = null;
  }
}

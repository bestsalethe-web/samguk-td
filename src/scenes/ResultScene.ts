import Phaser from 'phaser';
import { bgm } from '../game/audio';
import { FONT } from '../game/entities';
import { C, CSS, FONT_TITLE, UiButton, ensureUiTextures, frame } from '../ui/theme';
import { openResultDetail } from '../ui/resultDetail';
import type { Telemetry } from '../game/telemetry';
import type { GameData, Loadout } from '../types';
import type { XpLine } from '../game/growth';
import { loadSave } from '../game/save';
import { itemIcon } from '../ui/itemIcons';
import { tl } from '../i18n';

type Summary = ReturnType<Telemetry['summary']>;

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('result');
  }

  create(params: { summary: Summary; stageId: string; loadout?: Loadout; rewards?: string[]; xp?: XpLine[] | null }) {
    ensureUiTextures(this);
    const s = params.summary as Summary & Record<string, any>;
    // 상세 기록·기록 저장(JSON)에도 경험치 정산을 남김
    if (params.xp !== undefined) s.xp = params.xp;
    const W = 1280;
    this.add.rectangle(W / 2, 360, W, 720, 0x0d0b09, 0.78).setInteractive();
    const win = s.result === 'win';
    bgm(this, win ? 'victory' : 'defeat', 0);
    const PW = 1000;
    const PH = 620;
    const px = W / 2 - PW / 2;
    const py = 360 - PH / 2;
    frame(this, px, py, PW, PH, { depth: 1, alpha: 0.97, accent: win ? C.gold : C.vermHi });
    const stars = typeof s.stars === 'number' ? s.stars : 0;
    const rw = params.rewards ?? [];
    // 결과 인장 + 제목
    this.add.rectangle(W / 2, py + 62, 84, 84, win ? C.verm : 0x3a3026).setStrokeStyle(2, 0xf3e9d2, 0.7).setDepth(2).setAngle(-4);
    this.add.text(W / 2, py + 62, win ? '勝' : '敗', { fontFamily: FONT_TITLE, fontSize: '52px', color: '#f8eedb', fontStyle: 'bold' }).setOrigin(0.5).setDepth(3).setAngle(-4);
    this.add.text(W / 2, py + 130, `${s.stageId} ${win ? tl('승리') : tl('패배')}`, { fontFamily: FONT_TITLE, fontSize: '34px', color: win ? CSS.gold : CSS.verm, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2);
    if (win) {
      for (let k = 0; k < 3; k++) {
        const st = this.add.text(W / 2 + (k - 1) * 52, py + 182, '★', { fontFamily: FONT, fontSize: '46px', color: k < stars ? CSS.gold : '#3a3026', stroke: '#14110d', strokeThickness: 4 }).setOrigin(0.5).setDepth(2);
        if (k < stars) {
          st.setScale(0);
          this.tweens.add({ targets: st, scale: 1, delay: 250 + k * 220, duration: 260, ease: 'Back.Out' });
        }
      }
    }
    this.rewardStrip(W / 2, py + 232, PW - 60, rw, loadSave().armament);
    // 핵심 수치 타일
    const kills = (s.enemyTypes as { killed: number }[]).reduce((t, x) => t + x.killed, 0);
    const mm = Math.floor(s.playSeconds / 60);
    const ss = Math.round(s.playSeconds % 60);
    const tiles: [string, string][] = [
      [tl('남은 생명'), `${s.livesLeft ?? 0}`],
      [tl('처치'), `${kills}`],
      [tl('전투 시간'), `${mm}:${String(ss).padStart(2, '0')}`],
      [tl('잔여 금'), `${s.goldLeft}`],
    ];
    const TW = 200;
    tiles.forEach(([k, v], i) => {
      const tx = W / 2 - (TW * 4 + 18 * 3) / 2 + i * (TW + 18);
      const ty = py + 272;
      this.add.rectangle(tx, ty, TW, 80, C.ink2, 1).setOrigin(0).setStrokeStyle(1, C.gold, 0.45).setDepth(2);
      this.add.text(tx + TW / 2, ty + 18, k, { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5).setDepth(3);
      this.add.text(tx + TW / 2, ty + 50, v, { fontFamily: FONT_TITLE, fontSize: '32px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
    });

    // 전공(戰功): 영웅별 피해·처치
    const heroes = (s.heroes ?? []) as { name: string; level: number; damage: number; kills: number; deaths: number; reinforcement?: boolean }[];
    if (heroes.length) {
      const hy = py + 384;
      this.add.text(W / 2, hy, tl('戰功 · 영웅 전공'), { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2);
      const maxD = Math.max(1, ...heroes.map((h) => h.damage));
      heroes.forEach((h, i) => {
        const ry = hy + 32 + i * 30;
        const rx = W / 2 - 330;
        this.add.text(rx, ry, `${h.name} Lv${h.level}`, { fontFamily: FONT, fontSize: '14px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(2);
        this.add.rectangle(rx + 120, ry, 360, 10, C.hpBg).setOrigin(0, 0.5).setStrokeStyle(1, C.gold, 0.35).setDepth(2);
        const bar = this.add.rectangle(rx + 121, ry, 0, 8, C.verm).setOrigin(0, 0.5).setDepth(3);
        this.tweens.add({ targets: bar, width: 358 * (h.damage / maxD), duration: 600, delay: 300 + i * 120, ease: 'Quad.Out' });
        this.add.text(rx + 494, ry, tl('피해 {0} · 처치 {1}{2}', [h.damage, h.kills, h.deaths ? tl(' · 전사 {0}', [h.deaths]) : '']), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(2);
      });
    }

    // 장수 성장: 첫 클리어 경험치(재도전은 0)
    if (win && params.xp) {
      // 남은 형제: 원군 스테이지(1-2)는 「원군」, 조건부 합류 스테이지(1-3)는 「합류」
      const dep = (this.registry.get('gameData') as GameData).stages.find((st) => st.id === params.stageId)?.deploy;
      const roleTag: Record<XpLine['role'], string> = { deployed: '', support: dep?.lateJoin && !dep.reinforce ? tl('(합류)') : tl('(원군)'), rest: tl('(후방)') };
      const txt = params.xp.length
        ? '經驗 · ' + params.xp.map((l) => `${l.name}${roleTag[l.role]} +${l.gain}${l.lvAfter > l.lvBefore ? ` ▲Lv${l.lvAfter}` : ''}`).join('   ')
        : tl('經驗 · 이미 평정한 전장 — 경험치 없음');
      const xt = this.add.text(W / 2, py + PH - 92, txt, { fontFamily: FONT, fontSize: '14px', color: params.xp.length ? CSS.jade : CSS.dim, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2);
      xt.setAlpha(0);
      this.tweens.add({ targets: xt, alpha: 1, delay: 900, duration: 400 });
    }

    const BY = py + PH - 52;
    const btn = (x: number, w: number, label: string, cb: () => void, tone: 'ink' | 'gold' | 'jade' = 'ink') => new UiButton(this, x, BY, w, 44, label, cb, { depth: 3, tone, size: 16 });
    // 상세 기록(실측 텔레메트리): 표·카드형 모달
    btn(W / 2 - 300, 150, tl('상세 기록'), () => openResultDetail(this, s));
    btn(W / 2 - 120, 150, tl('다시 하기'), () => {
      this.scene.stop('game');
      this.scene.start('game', { stageId: params.stageId, loadout: params.loadout });
    }, win ? 'ink' : 'gold');
    // 승리 시 「출진 준비」는 다음 스테이지로(마지막·실측 스테이지면 같은 스테이지)
    const gd = this.registry.get('gameData') as GameData;
    const order = gd.stages.filter((st) => !st.test).map((st) => st.id);
    const at = order.indexOf(params.stageId);
    const nextId = win && at >= 0 && at < order.length - 1 ? order[at + 1] : null;
    // 1장 최종 전투(데모 마지막) 승리: 「출진 준비」 자리에 엔딩 크레딧. 처음 깨면 「천하 지도」도 엔딩을 거쳐 감
    const finale = win && order.length > 0 && at === order.length - 1;
    const toMap = { from: params.stageId };
    const playEnding = () => {
      this.scene.stop('game');
      this.scene.start('ending', { next: 'menu', nextData: toMap });
    };
    if (finale) {
      const b = btn(W / 2 + 60, 150, tl('엔딩 크레딧'), playEnding, 'jade');
      this.tweens.add({ targets: b.bg, alpha: 0.6, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else
      btn(W / 2 + 60, 150, nextId ? tl('다음 출진 {0}', [nextId]) : tl('출진 준비'), () => {
        this.scene.stop('game');
        this.scene.start('prep', nextId ? { stageId: nextId } : { stageId: params.stageId, loadout: params.loadout });
      }, nextId ? 'jade' : 'ink');
    btn(W / 2 + 240, 170, tl('천하 지도'), () => {
      if (finale && !loadSave().firsts['ending:demo']) return playEnding();
      this.scene.stop('game');
      this.scene.start('menu', win ? toMap : {});
    }, win ? 'gold' : 'ink');
  }

  /** 보상 줄: 항목마다 장비 아이콘 + 문구(전리품·병장기·장비 해금), 끝에 보유 병장기. 넘치면 축소 */
  private rewardStrip(cx: number, cy: number, maxW: number, lines: string[], armament: number) {
    const gd = this.registry.get('gameData') as GameData;
    const items: { icon: string | null; text: string; hi: boolean }[] = lines.map((ln) => {
      const loot = Object.entries(gd.loot?.items ?? {}).find(([, it]) => ln.includes(`「${it.name}」`));
      if (loot) return { icon: loot[0], text: tl('전리품 「{0}」 획득', [loot[1].name]), hi: true };
      if (ln.startsWith(tl('장비 해금'))) return { icon: Object.keys(gd.gear.armors).map((a) => `armor_${a}`)[0] ?? null, text: tl('장비 해금 · 무기 단련 · 갑옷'), hi: true };
      if (/\+\d/.test(ln)) return { icon: 'armament', text: ln, hi: false };
      return { icon: null, text: ln, hi: false };
    });
    items.push({ icon: 'armament', text: tl('보유 병장기 {0}', [armament]), hi: false });
    const c = this.add.container(cx, cy).setDepth(2);
    const IC = 34;
    let x = 0;
    const parts: { x: number; w: number; t: Phaser.GameObjects.Text; it: (typeof items)[number] }[] = [];
    for (const it of items) {
      const t = this.add.text(0, 0, it.text, { fontFamily: FONT, fontSize: '14px', color: it.hi ? CSS.paper : CSS.gold, fontStyle: it.hi ? 'bold' : 'normal' }).setOrigin(0, 0.5);
      const w = (it.icon ? IC + 6 : 0) + t.width + 18;
      parts.push({ x, w, t, it });
      x += w + 8;
    }
    const total = x - 8;
    for (const p of parts) {
      const left = p.x - total / 2;
      c.add(this.add.rectangle(left, 0, p.w, IC + 6, p.it.hi ? 0x3a2a14 : C.ink2, 0.9).setOrigin(0, 0.5).setStrokeStyle(1, p.it.hi ? C.goldHi : C.gold, p.it.hi ? 0.9 : 0.4));
      const ic = p.it.icon ? itemIcon(this, left + 4 + IC / 2, 0, p.it.icon, IC, { frame: false }) : null;
      if (ic) c.add(ic);
      p.t.setX(ic ? left + IC + 10 : left + 9);
      c.add(p.t);
    }
    if (total > maxW) c.setScale(maxW / total);
  }
}

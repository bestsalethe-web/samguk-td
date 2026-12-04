import Phaser from 'phaser';
import { bgm } from '../game/audio';
import { FONT } from '../game/entities';
import { C, CSS, FONT_TITLE, UiButton, drawFrame, ensureUiTextures, frame } from '../ui/theme';
import type { Telemetry } from '../game/telemetry';
import type { Loadout } from '../types';
import { loadSave } from '../game/save';

type Summary = ReturnType<Telemetry['summary']>;

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('result');
  }

  create(params: { summary: Summary; stageId: string; loadout?: Loadout; rewards?: string[] }) {
    ensureUiTextures(this);
    const s = params.summary as Summary & Record<string, any>;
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
    this.add.text(W / 2, py + 130, `${s.stageId} ${win ? '승리' : '패배'}`, { fontFamily: FONT_TITLE, fontSize: '34px', color: win ? CSS.gold : CSS.verm, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2);
    if (win) {
      for (let k = 0; k < 3; k++) {
        const st = this.add.text(W / 2 + (k - 1) * 52, py + 182, '★', { fontFamily: FONT, fontSize: '46px', color: k < stars ? CSS.gold : '#3a3026', stroke: '#14110d', strokeThickness: 4 }).setOrigin(0.5).setDepth(2);
        if (k < stars) {
          st.setScale(0);
          this.tweens.add({ targets: st, scale: 1, delay: 250 + k * 220, duration: 260, ease: 'Back.Out' });
        }
      }
    }
    this.add
      .text(W / 2, py + 226, rw.length ? `${rw.join(' · ')}   ·   보유 병장기 ${loadSave().armament}` : `보유 병장기 ${loadSave().armament}`, { fontFamily: FONT, fontSize: '14px', color: CSS.gold })
      .setOrigin(0.5)
      .setDepth(2);
    // 핵심 수치 타일
    const kills = (s.enemyTypes as { killed: number }[]).reduce((t, x) => t + x.killed, 0);
    const mm = Math.floor(s.playSeconds / 60);
    const ss = Math.round(s.playSeconds % 60);
    const tiles: [string, string][] = [
      ['남은 생명', `${s.livesLeft ?? 0}`],
      ['처치', `${kills}`],
      ['전투 시간', `${mm}:${String(ss).padStart(2, '0')}`],
      ['잔여 금', `${s.goldLeft}`],
    ];
    const TW = 200;
    tiles.forEach(([k, v], i) => {
      const tx = W / 2 - (TW * 4 + 18 * 3) / 2 + i * (TW + 18);
      const ty = py + 260;
      this.add.rectangle(tx, ty, TW, 92, C.ink2, 1).setOrigin(0).setStrokeStyle(1, C.gold, 0.45).setDepth(2);
      this.add.text(tx + TW / 2, ty + 22, k, { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5).setDepth(3);
      this.add.text(tx + TW / 2, ty + 58, v, { fontFamily: FONT_TITLE, fontSize: '32px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
    });

    // 전공(戰功): 영웅별 피해·처치
    const heroes = (s.heroes ?? []) as { name: string; level: number; damage: number; kills: number; deaths: number; reinforcement?: boolean }[];
    if (heroes.length) {
      const hy = py + 384;
      this.add.text(W / 2, hy, '戰功 · 영웅 전공', { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5).setDepth(2);
      const maxD = Math.max(1, ...heroes.map((h) => h.damage));
      heroes.forEach((h, i) => {
        const ry = hy + 32 + i * 30;
        const rx = W / 2 - 330;
        this.add.text(rx, ry, `${h.name} Lv${h.level}`, { fontFamily: FONT, fontSize: '14px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(2);
        this.add.rectangle(rx + 120, ry, 360, 10, C.hpBg).setOrigin(0, 0.5).setStrokeStyle(1, C.gold, 0.35).setDepth(2);
        const bar = this.add.rectangle(rx + 121, ry, 0, 8, C.verm).setOrigin(0, 0.5).setDepth(3);
        this.tweens.add({ targets: bar, width: 358 * (h.damage / maxD), duration: 600, delay: 300 + i * 120, ease: 'Quad.Out' });
        this.add.text(rx + 494, ry, `피해 ${h.damage} · 처치 ${h.kills}${h.deaths ? ` · 전사 ${h.deaths}` : ''}`, { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(2);
      });
    }

    const util = (v: number | null) => (v == null ? '-' : `${v}%`);
    const left: string[] = [
      `플레이 ${s.playSeconds}초 (전투 ${s.combatSeconds}초)`,
      `잔여 금 ${s.goldLeft} · 순지출 ${s.goldSpent}${s.heroStandInDamageMult !== 1 ? ` · 타워 임시 배율 ×${s.heroStandInDamageMult}` : ''}`,
      `킬존 체류(사거리 통과) ${s.killZonePass.map((v: number, i: number) => `경로${i + 1} ${v}초`).join(' · ')}  (기준 15초) · 처치까지 ${s.killZoneDwellAvg}초`,
      `가동률  궁병 ${util(s.utilization.archer)} · 병영 ${util(s.utilization.barracks)}${s.utilization.mage != null ? ` · 책사 ${util(s.utilization.mage)}` : ''}${s.utilization.siege != null ? ` · 공성 ${util(s.utilization.siege)}` : ''} · 영웅 ${util(s.utilization.hero)}  (가정 타워 65%·영웅 50%)`,
      `영웅 DPS 비중  W3 이후 ${util(s.heroShare.w3plus)} · 전체 ${util(s.heroShare.all)}  (1장 상한 55%, 모델 39~51%)`,
      ...(s.heroes.length
        ? [
            '[영웅]  가동률 · 피해(스킬) · 처치 · 사망 · 교전 DPS',
            ...s.heroes.map(
              (h) =>
                `${h.name} Lv${h.level}${h.reinforcement ? ` 원군×${h.summons}` : ''}  ${util(h.utilization)} · ${h.damage}(${h.skillDamage}) · ${h.kills} · ${h.deaths} · ${h.dpsWhileBusy}`,
            ),
          ]
        : ['[영웅] 없음']),
      '',
      '[적 종류별]  등장/처치/이탈 · 평균 체류 · 평균 생존',
      ...s.enemyTypes.map((t) => `${t.name}  ${t.spawned}/${t.killed}/${t.leaked} · ${t.avgDwell}초 · ${t.avgLife}초`),
      '',
      '[적장·보스]',
      ...(s.leadersAndBoss.length
        ? s.leadersAndBoss.map((u) => `${u.name} HP ${u.hp}: ${u.result === 'killed' ? (u.timeToKill == null ? '일기토로 처치' : `처치 ${u.timeToKill}초 (실측 DPS ${u.dpsOnUnit})`) : u.result === 'leaked' ? '이탈' : '생존'}`)
        : ['없음']),
    ];
    const right: string[] = [
      '[웨이브별]  소요 · 처치/등장 · 생명 손실 · 처치 금 · 조기 호출 · 사기 최저 · 도주',
      ...s.waves.map(
        (w) =>
          `W${w.wave}  ${w.duration ?? '-'}초 · ${w.killed}/${w.spawned} · -${w.livesLost} · ${w.killGold} · +${w.earlyCallBonus} · ${w.moraleMin ?? '-'}${w.collapsed ? '(붕괴)' : ''} · ${w.routed}`,
      ),
      `사기 붕괴 웨이브 ${s.morale.collapsedWaves.length ? s.morale.collapsedWaves.map((w) => `W${w}`).join('·') : '없음'} · 도주 ${s.morale.routed}명 · 도주 처리 금 ${s.morale.routGold}`,
      '',
      '[일기토]',
      ...(s.duels.length
        ? s.duels.map((d) => `W${d.wave} ${d.hero} vs ${d.leader}: ${d.outcome === 'perfect' ? '대승' : d.outcome === 'win' ? '승리' : '패배'}${d.auto ? ' (자동)' : ` ${d.score}점`} · 무력차 +${d.diff} · 퍼펙트창 ${d.perfectMs}ms`)
        : ['신청 없음']),
      '',
      '[계책]  사용 · 피해 · 처치 · 화공 사기 하락',
      ...((s.stratagems ?? []) as { name: string; uses: number; damage: number; kills: number; moraleHits: number }[]).map((x) => `${x.name}  ${x.uses}회 · ${x.damage} · ${x.kills} · ${x.moraleHits}회`),
      ...((s.boss ?? []) as { name: string; summons: number; summoned: number; lightnings: number; rallyUsed: boolean; rallyHealed: number }[]).map(
        (b) => `[보스 스킬] ${b.name}: 망령 소환 ${b.summons}회(${b.summoned}기) · 낙뢰 ${b.lightnings}회 · 황천당립 ${b.rallyUsed ? `회복 ${b.rallyHealed}` : '미발동'}`,
      ),
      '',
      '[타워별]  가동률 · 피해 · 처치 · 가동 중 DPS',
      ...s.towers.map((t) => `부지${t.slot} ${t.name}${t.mastery ? ` 숙련${t.mastery}` : ''}  ${t.utilization}% · ${t.damage} · ${t.kills} · ${t.dpsWhileBusy}`),
    ];
    // 상세 기록(실측 텔레메트리): 버튼으로 펼침
    const detail = this.add.container(0, 0).setDepth(20).setVisible(false);
    const dbg = this.add.rectangle(px, py, PW, PH, C.ink, 0.99).setOrigin(0).setInteractive();
    const dg = this.add.graphics();
    drawFrame(dg, px, py, PW, PH, C.gold);
    const style = { fontFamily: FONT, fontSize: '12px', color: '#e8e0cc', lineSpacing: 3 };
    detail.add([dbg, dg, this.add.text(px + 24, py + 18, '상세 기록(실측)', { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.gold, fontStyle: 'bold' }), this.add.text(px + 24, py + 52, left.join('\n'), { ...style, wordWrap: { width: 470 } }), this.add.text(px + 510, py + 52, right.slice(0, 36).join('\n'), { ...style, wordWrap: { width: 470 } })]);
    const close = new UiButton(this, px + PW - 20, py + 28, 90, 32, '닫기', () => detail.setVisible(false), { origin: 'right', depth: 21, size: 13 });
    close.setVisible(false);

    const BY = py + PH - 52;
    const btn = (x: number, w: number, label: string, cb: () => void, tone: 'ink' | 'gold' | 'jade' = 'ink') => new UiButton(this, x, BY, w, 44, label, cb, { depth: 3, tone, size: 16 });
    btn(W / 2 - 300, 150, '상세 기록', () => {
      detail.setVisible(true);
      close.setVisible(true);
      dl.setVisible(true);
    });
    const dl = new UiButton(this, px + PW - 130, py + 28, 100, 32, '기록 저장', () => {
      const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `samguk_td_log_${s.stageId}.json`;
      a.click();
    }, { origin: 'right', depth: 21, size: 13 });
    dl.setVisible(false);
    close.bg.on('pointerdown', () => {
      dl.setVisible(false);
      close.setVisible(false);
    });
    this.input.keyboard?.on('keydown-ESC', () => {
      detail.setVisible(false);
      close.setVisible(false);
      dl.setVisible(false);
    });
    btn(W / 2 - 120, 150, '다시 하기', () => {
      this.scene.stop('game');
      this.scene.start('game', { stageId: params.stageId, loadout: params.loadout });
    }, win ? 'ink' : 'gold');
    btn(W / 2 + 60, 150, '출진 준비', () => {
      this.scene.stop('game');
      this.scene.start('prep', { stageId: params.stageId, loadout: params.loadout });
    });
    btn(W / 2 + 240, 170, '천하 지도', () => {
      this.scene.stop('game');
      this.scene.start('menu', win ? { from: params.stageId } : {});
    }, win ? 'gold' : 'ink');
  }
}

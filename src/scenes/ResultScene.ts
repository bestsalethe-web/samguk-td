import Phaser from 'phaser';
import { FONT } from '../game/entities';
import type { Telemetry } from '../game/telemetry';

type Summary = ReturnType<Telemetry['summary']>;

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('result');
  }

  create(params: { summary: Summary; stageId: string }) {
    const s = params.summary;
    const W = 1280;
    this.add.rectangle(W / 2, 360, W, 720, 0x000000, 0.75).setInteractive();
    this.add.rectangle(W / 2, 372, 1180, 640, 0x15171a, 0.97).setStrokeStyle(2, 0xb8a27a);
    const title = s.result === 'win' ? `승리 · 생명 ${s.livesLeft}` : '패배';
    this.add.text(W / 2, 80, `${s.stageId} ${title}`, { fontFamily: FONT, fontSize: '30px', color: s.result === 'win' ? '#f2d27a' : '#e07a6a' }).setOrigin(0.5);

    const util = (v: number | null) => (v == null ? '-' : `${v}%`);
    const left: string[] = [
      `플레이 ${s.playSeconds}초 (전투 ${s.combatSeconds}초)`,
      `잔여 금 ${s.goldLeft} · 순지출 ${s.goldSpent} · 영웅 대체 피해 배율 ×${s.heroStandInDamageMult}`,
      `평균 킬존 체류 ${s.killZoneDwellAvg}초  (모델 가정 15초)`,
      `가동률  궁병 ${util(s.utilization.archer)} · 병영 ${util(s.utilization.barracks)}  (모델 가정 65%)`,
      '',
      '[적 종류별]  등장/처치/이탈 · 평균 체류 · 평균 생존',
      ...s.enemyTypes.map((t) => `${t.name}  ${t.spawned}/${t.killed}/${t.leaked} · ${t.avgDwell}초 · ${t.avgLife}초`),
      '',
      '[적장·보스]',
      ...(s.leadersAndBoss.length
        ? s.leadersAndBoss.map((u) => `${u.name} HP ${u.hp}: ${u.result === 'killed' ? `처치 ${u.timeToKill}초 (실측 DPS ${u.dpsOnUnit})` : u.result === 'leaked' ? '이탈' : '생존'}`)
        : ['없음']),
    ];
    const right: string[] = [
      '[웨이브별]  소요 · 처치/등장 · 생명 손실 · 처치 금 · 조기 호출',
      ...s.waves.map((w) => `W${w.wave}  ${w.duration ?? '-'}초 · ${w.killed}/${w.spawned} · -${w.livesLost} · ${w.killGold} · +${w.earlyCallBonus}`),
      '',
      '[타워별]  가동률 · 피해 · 처치 · 가동 중 DPS',
      ...s.towers.map((t) => `부지${t.slot} ${t.name}  ${t.utilization}% · ${t.damage} · ${t.kills} · ${t.dpsWhileBusy}`),
    ];
    const style = { fontFamily: FONT, fontSize: '14px', color: '#e8e4d8', lineSpacing: 4 };
    this.add.text(70, 120, left.join('\n'), style);
    this.add.text(660, 120, right.slice(0, 30).join('\n'), style);

    const btn = (x: number, label: string, cb: () => void) => {
      const t = this.add
        .text(x, 660, label, { fontFamily: FONT, fontSize: '18px', color: '#f2efe6', backgroundColor: '#2c3036', padding: { x: 16, y: 8 } })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      t.on('pointerdown', cb);
    };
    btn(W / 2 - 220, '기록 저장(JSON)', () => {
      const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `samguk_td_log_${s.stageId}.json`;
      a.click();
    });
    btn(W / 2, '다시 하기', () => {
      this.scene.stop('game');
      this.scene.start('game', { stageId: params.stageId });
    });
    btn(W / 2 + 220, '스테이지 선택', () => {
      this.scene.stop('game');
      this.scene.start('menu');
    });
  }
}

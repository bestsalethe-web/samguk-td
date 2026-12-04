import Phaser from 'phaser';
import { FONT } from '../game/entities';
import type { Telemetry } from '../game/telemetry';
import type { Loadout } from '../types';
import { loadSave } from '../game/save';

type Summary = ReturnType<Telemetry['summary']>;

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('result');
  }

  create(params: { summary: Summary; stageId: string; loadout?: Loadout; rewards?: string[] }) {
    const s = params.summary as Summary & Record<string, any>;
    const W = 1280;
    this.add.rectangle(W / 2, 360, W, 720, 0x000000, 0.75).setInteractive();
    this.add.rectangle(W / 2, 372, 1180, 640, 0x15171a, 0.97).setStrokeStyle(2, 0xb8a27a);
    const stars = typeof s.stars === 'number' ? s.stars : 0;
    const title = s.result === 'win' ? `승리 · 생명 ${s.livesLeft}${stars ? `  ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : ''}` : '패배';
    const rw = params.rewards ?? [];
    this.add
      .text(W / 2, 108, rw.length ? `${rw.join(' · ')}  (보유 병장기 ${loadSave().armament})` : `보유 병장기 ${loadSave().armament}`, { fontFamily: FONT, fontSize: '14px', color: '#ffe066' })
      .setOrigin(0.5);
    this.add.text(W / 2, 80, `${s.stageId} ${title}`, { fontFamily: FONT, fontSize: '30px', color: s.result === 'win' ? '#f2d27a' : '#e07a6a' }).setOrigin(0.5);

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
    const style = { fontFamily: FONT, fontSize: '13px', color: '#e8e4d8', lineSpacing: 3 };
    this.add.text(70, 128, left.join('\n'), style);
    this.add.text(660, 128, right.slice(0, 34).join('\n'), style);

    const btn = (x: number, label: string, cb: () => void) => {
      const t = this.add
        .text(x, 660, label, { fontFamily: FONT, fontSize: '18px', color: '#f2efe6', backgroundColor: '#2c3036', padding: { x: 16, y: 8 } })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      t.on('pointerdown', cb);
    };
    btn(W / 2 - 330, '기록 저장(JSON)', () => {
      const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `samguk_td_log_${s.stageId}.json`;
      a.click();
    });
    btn(W / 2 - 110, '다시 하기', () => {
      this.scene.stop('game');
      this.scene.start('game', { stageId: params.stageId, loadout: params.loadout });
    });
    btn(W / 2 + 90, '출진 준비', () => {
      this.scene.stop('game');
      this.scene.start('prep', { stageId: params.stageId, loadout: params.loadout });
    });
    btn(W / 2 + 290, '스테이지 선택', () => {
      this.scene.stop('game');
      this.scene.start('menu');
    });
  }
}

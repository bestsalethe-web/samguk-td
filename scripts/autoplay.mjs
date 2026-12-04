// 자동 플레이 봇(난이도 실측): npm run build 후 npm run sim:play -- 1-1 1-2 1-3 --runs 4
// 맵에 무관한 규칙 기반 봇. 같은 봇을 맵 변경 전후에 돌려 상대 난이도를 비교한다.
// - 건설: 계열 비율(궁병 40·병영 25·공성 15·책사 20%)에서 가장 모자란 계열을, 그 계열 점수가 가장 높은 빈 부지에
//   (궁병·책사·공성 = 사거리 안 경로 길이, 병영 = 집결 반경 안 경로 길이)
// - 업그레이드: 타워 수가 부지의 60%를 넘으면 낮은 단계부터, 상한 도달 후 숙련
// - 영웅: 시작 위치 고정, 스킬·원군 자동. 일기토: 적장이 영웅과 마주치면 수동 「보통」 가정(σ60, +20ms)
// - 맵 오브젝트(모병소): 반경 안에 적 5기 이상이면 사용. 조기 호출 없음
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
// playwright는 devDependency가 아니라 전역 설치본을 쓴다(없으면 npm i -g playwright)
const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(`${execSync('npm root -g').toString().trim()}/playwright`);
}
const { chromium } = pw;
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const runsIdx = args.indexOf('--runs');
const RUNS = runsIdx >= 0 ? Number(args[runsIdx + 1]) : 4;
const stages = args.filter((a, i) => !a.startsWith('--') && (runsIdx < 0 || i !== runsIdx + 1) && !['--lead', '--partner'].includes(args[i - 1]));
const PORT = 4179;
const VERBOSE = args.includes('--verbose');
// --gear: 1-3에 장비 적용(관우·장비 단련 1 + 장비에게 찰갑, 기획안 v1.1 4-3 모델). --nostrat: 계책 없이
const GEAR = args.includes('--gear');
const NOSTRAT = args.includes('--nostrat');
// --lead guan_yu [--partner zhang_fei]: 주전 제도(기획안 v1.4) 편성. 없으면 스테이지 heroes(옛 고정 편성)
const opt = (k) => (args.indexOf(k) >= 0 ? args[args.indexOf(k) + 1] : null);
const LEAD = opt('--lead');
const PARTNER = opt('--partner');

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
// 봇은 오프닝을 건너뜀(본 것으로 표시)
await page.addInitScript(() => {
  const g = JSON.parse(localStorage.getItem('samguk_td_global') || '{"settings":{},"slot":1,"migrated":true}');
  if (!g.introSeen) localStorage.setItem('samguk_td_global', JSON.stringify({ ...g, introSeen: true }));
});
await page.goto(`http://localhost:${PORT}/`);
await page.waitForFunction(() => window.__game && (window.__game.scene.isActive('title') || window.__game.scene.isActive('menu')));

const results = {};
for (const id of stages.length ? stages : ['1-1', '1-2', '1-3']) {
  results[id] = [];
  for (let run = 0; run < RUNS; run++) {
    const r = await page.evaluate(async ([stageId, VERBOSE, GEAR, NOSTRAT, LEAD, PARTNER]) => {
      const game = window.__game;
      for (const k of ['game', 'result']) if (game.scene.isActive(k)) game.scene.stop(k);
      window.__td = null;
      const gdata = game.registry.get('gameData');
      const st = gdata.stages.find((x) => x.id === stageId);
      // 장비: 저장 데이터에 단련 단계를 넣고(봇 전용 브라우저) 편성으로 찰갑 지정
      // 저장 슬롯 구조(PR 52~): 진행 = samguk_td_slot_1, 설정 = samguk_td_global
      const save = JSON.parse(localStorage.getItem('samguk_td_slot_1') || '{}');
      const glob = JSON.parse(localStorage.getItem('samguk_td_global') || '{"settings":{},"slot":1,"migrated":true}');
      localStorage.setItem('samguk_td_global', JSON.stringify({ ...glob, slot: 1, settings: { ...glob.settings, reportCards: false } }));
      save.forge = GEAR ? { guan_yu: 1, zhang_fei: 1 } : {};
      save.stars = { ...(save.stars || {}), '1-2': 1 };
      save.settings = { difficulty: (save.settings || {}).difficulty || 'normal' };
      save.started = true;
      save.mainHero = LEAD || undefined;
      save.loadouts = {};
      localStorage.setItem('samguk_td_slot_1', JSON.stringify(save));
      window.__reloadSave?.(); // 저장 캐시를 버리고 위 값으로 다시 읽음
      const strats = NOSTRAT ? [] : [...(st.stratagems || [])];
      let heroes = [...(st.heroes || [])];
      if (LEAD && st.deploy) {
        const rec = [...(st.deploy.recommend || []), 'guan_yu', 'zhang_fei', 'liu_bei'];
        heroes = [LEAD];
        for (const h of [PARTNER, ...rec]) if (h && heroes.length < st.deploy.count && !heroes.includes(h)) heroes.push(h);
      }
      const armorHero = heroes.includes('zhang_fei') ? 'zhang_fei' : heroes[heroes.length - 1];
      const loadout = { heroes, stratagems: strats, armor: GEAR && st.gear ? { [armorHero]: 'chalgap' } : {} };
      game.scene.start('game', { stageId, loadout });
      while (!window.__td || window.__td.stage?.id !== stageId || !window.__td.ready) await new Promise((res) => setTimeout(res, 50));
      await new Promise((res) => setTimeout(res, 100));
      const td = window.__td;
      td.paused = true; // 렌더 루프의 시뮬레이션 진행을 끄고 직접 tick
      td.botMode = true;
      td.reports.enabled = false;
      td.heroSys.autoSkill = true;
      td.strat.auto = true;
      const gd = td.gd;
      const stage = td.stage;
      const ground = td.paths.filter((_, k) => !td.airPaths.has(k));
      const air = td.paths.filter((_, k) => td.airPaths.has(k));
      const covered = (p, r, lines) => {
        let s = 0;
        for (const L of lines) for (let d = 0; d < L.length; d += 8) {
          const q = L.pointAt(d);
          if (Math.hypot(q.x - p.x, q.y - p.y) <= r) s += 8;
        }
        return s;
      };
      const fams = stage.families;
      const ratio = { archer: 0.4, barracks: 0.25, siege: 0.15, mage: 0.2 };
      const score = (i, fam) => {
        const s = stage.slots[i];
        const def = gd.towers[`${fam}_1`];
        if (fam === 'barracks') return covered(s, def.rallyRange ?? 150, ground) * 0.6;
        const lines = fam === 'archer' || fam === 'mage' ? [...ground, ...air] : ground;
        return covered(s, def.range, lines);
      };
      const cap = stage.towerTierCap;
      const spend = () => {
        for (let guard = 0; guard < 20; guard++) {
          const towers = td.towers;
          const built = towers.filter(Boolean);
          const empty = towers.map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
          const wantBuild = empty.length > 0 && (built.length < Math.ceil(stage.slots.length * 0.6) || built.every((t) => t.def.tier >= Math.min(2, cap)));
          if (wantBuild) {
            const count = (f) => built.filter((t) => t.def.family === f).length;
            const total = fams.reduce((s, f) => s + ratio[f], 0);
            const fam = [...fams].sort((a, b) => count(a) / (built.length + 1) - ratio[a] / total - (count(b) / (built.length + 1) - ratio[b] / total))[0];
            const best = empty.sort((a, b) => score(b, fam) - score(a, fam))[0];
            const cost = gd.towers[`${fam}_1`].cost;
            if (td.gold < cost) return;
            td.build(best, `${fam}_1`);
            continue;
          }
          const up = built
            .filter((t) => t.def.next && gd.towers[t.def.next].tier <= cap)
            .sort((a, b) => a.def.tier - b.def.tier || (a.def.family === 'barracks') - (b.def.family === 'barracks'))[0];
          if (up) {
            const i = towers.indexOf(up);
            if (td.gold < gd.towers[up.def.next].cost) return;
            td.upgrade(i);
            continue;
          }
          const m = built.filter((t) => t.masteryNextCost != null).sort((a, b) => a.masteryNextCost - b.masteryNextCost)[0];
          if (m && td.gold >= m.masteryNextCost) {
            td.buyMastery(towers.indexOf(m));
            continue;
          }
          return;
        }
      };
      spend();
      td.callWave();
      const STEP = 1 / 60;
      let t = 0;
      const duels = [];
      while (td.phase !== 'over' && t < 3600) {
        for (let k = 0; k < 30; k++) {
          td.tick(STEP);
          t += STEP;
          if (td.phase === 'over') break;
        }
        spend();
        for (const o of [...td.duel.offers]) if (o.armed) duels.push(td.botDuel(o, 'manual:60:20'));
        if (td.useRecruit && td.recruitReady?.()) {
          const p = td.recruitPos();
          const near = td.enemies.filter((e) => e.alive && !e.done && e.blockable && Math.hypot(e.pos.x - p.x, e.pos.y - p.y) < 200).length;
          if (near >= 5) td.useRecruit();
        }
      }
      const potential = td.killZonePass();
      const s = td.getSummary();
      return {
        result: s.result,
        lives: td.lives,
        time: Math.round(td.now),
        dwell: s.killZoneDwellAvg,
        potential: potential.join('/'),
        heroShare: s.heroShare?.w3plus,
        leaked: s.waves.reduce((a, w) => a + w.leaked, 0),
        towers: td.towers.map((x, i) => (x ? `${i + 1}:${x.def.family[0]}${x.def.tier}` : '')).filter(Boolean).join(' '),
        duels: duels.filter(Boolean).map((d) => `${d.hero}vs${d.leader}:${d.outcome}`).join(','),
        recruits: td.recruitUses ?? 0,
        collapsed: s.morale.collapsedWaves.join('·'),
        strat: (s.stratagems || []).map((x) => `${x.name}${x.uses}회/${x.damage}/사기${x.moraleHits}`).join(' '),
        boss: (s.boss || []).map((b) => `소환${b.summons}·낙뢰${b.lightnings}·회복${b.rallyHealed}`).join(' '),
        lead: s.lead ? `${s.lead.heroes.join('+')}${s.lead.rest.length ? '/' + s.lead.rest.join('+') : ''}${s.lead.solo ? '(단독)' : ''}` : undefined,
        joins: td.heroSys.heroes.filter((h) => h.log.summons && !h.reinforcement).map((h) => h.id).join(','),
        bossKill: (s.leadersAndBoss || []).filter((u) => u.kind === '보스').map((u) => u.timeToKill ?? u.result).join(','),
        types: VERBOSE ? s.enemyTypes.map((x) => `${x.name} ${x.spawned}기 체류${x.avgDwell}s 생존${x.avgLife}s 누수${x.leaked}`).join(' / ') : undefined,
      };
    }, [id, VERBOSE, GEAR, NOSTRAT, LEAD, PARTNER]);
    results[id].push(r);
    console.log(id, `#${run + 1}`, JSON.stringify(r));
  }
}
console.log('\n스테이지 | 승리 | 평균 생명 | 실측 킬존 체류(초) | 설계 체류(경로별, 초) | 평균 누수 | 붕괴 웨이브(판당)');
for (const [id, rs] of Object.entries(results)) {
  const avg = (f) => (rs.reduce((s, r) => s + (Number(f(r)) || 0), 0) / rs.length).toFixed(1);
  console.log(`${id} | ${rs.filter((r) => r.result === 'win').length}/${rs.length} | ${avg((r) => r.lives)} | ${avg((r) => r.dwell)} | ${rs[0].potential} | ${avg((r) => r.leaked)} | ${avg((r) => (r.collapsed ? r.collapsed.split('·').length : 0))}`);
}
await browser.close();
server.kill();

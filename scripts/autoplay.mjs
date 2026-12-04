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
const stages = args.filter((a, i) => !a.startsWith('--') && (runsIdx < 0 || i !== runsIdx + 1));
const PORT = 4179;
const VERBOSE = args.includes('--verbose');

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`http://localhost:${PORT}/`);
await page.waitForFunction(() => window.__game && window.__game.scene.isActive('menu'));

const results = {};
for (const id of stages.length ? stages : ['1-1', '1-2', '1-3']) {
  results[id] = [];
  for (let run = 0; run < RUNS; run++) {
    const r = await page.evaluate(async ([stageId, VERBOSE]) => {
      const game = window.__game;
      for (const k of ['game', 'result']) if (game.scene.isActive(k)) game.scene.stop(k);
      window.__td = null;
      game.scene.start('game', { stageId });
      while (!window.__td || window.__td.stage?.id !== stageId || !window.__td.heroSys) await new Promise((res) => setTimeout(res, 50));
      await new Promise((res) => setTimeout(res, 100));
      const td = window.__td;
      td.paused = true; // 렌더 루프의 시뮬레이션 진행을 끄고 직접 tick
      td.heroSys.autoSkill = true;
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
      // 설계 체류: 최종 건설 상태에서 잡병(70px/s)이 죽지 않고 지나갈 때 타워 사거리(병영은 집결 반경) 안에 머무는 시간
      const potential = td.paths.map((L, k) => {
        let inside = 0;
        for (let d = 0; d < L.length; d += 7) {
          const q = L.pointAt(d);
          if (q.x < 0 || q.x > 1280) continue;
          const hit = td.towers.some((tw) => {
            if (!tw) return false;
            if (tw.def.family === 'barracks') return !td.airPaths.has(k) && Math.hypot(q.x - (tw.rally?.x ?? tw.pos.x), q.y - (tw.rally?.y ?? tw.pos.y)) <= 60;
            if (td.airPaths.has(k) && tw.def.family === 'siege') return false;
            return Math.hypot(q.x - tw.pos.x, q.y - tw.pos.y) <= tw.def.range;
          });
          if (hit) inside += 0.1;
        }
        return Math.round(inside * 10) / 10;
      });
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
        types: VERBOSE ? s.enemyTypes.map((x) => `${x.name} ${x.spawned}기 체류${x.avgDwell}s 생존${x.avgLife}s 누수${x.leaked}`).join(' / ') : undefined,
      };
    }, [id, VERBOSE]);
    results[id].push(r);
    console.log(id, `#${run + 1}`, JSON.stringify(r));
  }
}
console.log('\n스테이지 | 승리 | 평균 생명 | 실측 킬존 체류(초) | 설계 체류(경로별, 초) | 평균 누수');
for (const [id, rs] of Object.entries(results)) {
  const avg = (f) => (rs.reduce((s, r) => s + (Number(f(r)) || 0), 0) / rs.length).toFixed(1);
  console.log(`${id} | ${rs.filter((r) => r.result === 'win').length}/${rs.length} | ${avg((r) => r.lives)} | ${avg((r) => r.dwell)} | ${rs[0].potential} | ${avg((r) => r.leaked)}`);
}
await browser.close();
server.kill();

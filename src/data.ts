import type { GameData, StageDef } from './types';

// 모든 밸런스 데이터는 public/data/*.json 에서 런타임 로드 → 코드 수정 없이 조정 가능
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`data/${path}?v=${Date.now()}`);
  if (!res.ok) throw new Error(`${path} 로드 실패 (${res.status})`);
  return res.json() as Promise<T>;
}

function strip<T extends object>(o: T): T {
  // "_설명" 같은 주석 키 제거
  return Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as T;
}

export async function loadGameData(): Promise<GameData> {
  const [towers, enemies, rules, index] = await Promise.all([
    getJson<GameData['towers']>('towers.json'),
    getJson<GameData['enemies']>('enemies.json'),
    getJson<GameData['rules']>('rules.json'),
    getJson<{ stages: string[] }>('stages/index.json'),
  ]);
  const stages = await Promise.all(index.stages.map((id) => getJson<StageDef>(`stages/${id}.json`)));
  return { towers: strip(towers), enemies: strip(enemies), rules: strip(rules), stages };
}

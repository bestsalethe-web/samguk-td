import type { GameData, GearData, LootData, HeroDef, HeroRules, SpriteMeta, StageDef, StratagemDef } from './types';
import { tl, localizeData } from './i18n';

// 모든 밸런스 데이터는 public/data/*.json 에서 런타임 로드 → 코드 수정 없이 조정 가능
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`data/${path}?v=${Date.now()}`);
  if (!res.ok) throw new Error(tl('{0} 로드 실패 ({1})', [path, res.status]));
  // 표시 문자열(이름·설명 등)을 현재 언어로. kind·morale 같은 로직 값은 그대로
  return localizeData((await res.json()) as T);
}

function strip<T extends object>(o: T): T {
  // "_설명" 같은 주석 키 제거
  return Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as T;
}

export async function loadGameData(): Promise<GameData> {
  const [towers, enemies, rules, index, heroFile, stratFile, gear, loot] = await Promise.all([
    getJson<GameData['towers']>('towers.json'),
    getJson<GameData['enemies']>('enemies.json'),
    getJson<GameData['rules']>('rules.json'),
    getJson<{ stages: string[] }>('stages/index.json'),
    getJson<{ rules: HeroRules; heroes: Record<string, HeroDef> }>('heroes.json'),
    getJson<Record<string, unknown>>('stratagems.json'),
    getJson<GearData>('gear.json'),
    getJson<LootData>('loot.json'),
  ]);
  const stratAll = strip(stratFile);
  const stratagemSlots = Number(stratAll.slots ?? 3);
  delete stratAll.slots;
  const stages = await Promise.all(index.stages.map((id) => getJson<StageDef>(`stages/${id}.json`)));
  const heroes = strip(heroFile.heroes);
  // 동작 스프라이트(선택): heroes.json 의 "sprite" 경로에 메타 JSON이 있으면 사용, 없으면 회색 도형
  const sprites: Record<string, SpriteMeta> = {};
  await Promise.all(
    Object.entries(heroes).map(async ([id, h]) => {
      if (!h.sprite) return;
      try {
        const res = await fetch(`${h.sprite}?v=${Date.now()}`);
        if (!res.ok) return;
        const meta = (await res.json()) as SpriteMeta;
        const base = h.sprite.slice(0, h.sprite.lastIndexOf('/') + 1);
        meta.url = base + meta.image;
        sprites[id] = meta;
      } catch {
        /* 스프라이트 없음 → 도형 */
      }
    }),
  );
  // 적·병사 스프라이트(선택): enemies.json "sprite", towers.json "soldierSprite"
  const unitSprites: Record<string, SpriteMeta> = {};
  const unitPaths = new Set<string>();
  for (const e of Object.values(strip(enemies))) if (e.sprite) unitPaths.add(e.sprite);
  for (const t of Object.values(strip(towers))) if (t.soldierSprite) unitPaths.add(t.soldierSprite);
  await Promise.all([...unitPaths].map(async (path) => {
    const meta = await loadMeta(path);
    if (meta) unitSprites[path] = meta;
  }));
  const towerImages: Record<string, string> = {};
  for (const [k, t] of Object.entries(strip(towers))) if (t.image) towerImages[k] = t.image;
  return {
    towers: strip(towers),
    enemies: strip(enemies),
    rules: strip(rules),
    stages,
    heroes,
    heroRules: strip(heroFile.rules),
    sprites,
    stratagems: stratAll as unknown as Record<string, StratagemDef>,
    stratagemSlots,
    gear: strip(gear),
    loot: strip(loot),
    unitSprites,
    towerImages,
  };
}

async function loadMeta(path: string): Promise<SpriteMeta | null> {
  try {
    const res = await fetch(`${path}?v=${Date.now()}`);
    if (!res.ok) return null;
    const meta = (await res.json()) as SpriteMeta;
    meta.url = path.slice(0, path.lastIndexOf('/') + 1) + meta.image;
    return meta;
  } catch {
    return null;
  }
}

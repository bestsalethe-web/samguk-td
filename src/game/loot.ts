// 일기토 전리품(loot.json): 적장 일기토 승리 시 고유 장비 1회 획득, 출진 준비에서 장수에게 장착
import type { GameData, LootItem, LootSlot } from '../types';
import { loadSave, writeSave } from './save';

export interface OwnedLoot {
  id: string;
  item: LootItem;
  /** 장착한 장수 id(없으면 null) */
  hero: string | null;
}

/** 적장 key → 전리품 id */
export function lootOfLeader(gd: GameData, leaderKey: string): string | null {
  return Object.entries(gd.loot.items).find(([, it]) => it.leader === leaderKey)?.[0] ?? null;
}

/** 보유 전리품 목록(loot.json 순서) */
export function ownedLoot(gd: GameData): OwnedLoot[] {
  const sv = loadSave();
  return Object.entries(gd.loot.items)
    .filter(([id]) => sv.loot?.[id])
    .map(([id, item]) => ({ id, item, hero: sv.lootEquip?.[id] ?? null }));
}

/** 일기토 승리 정산: 처음 얻으면 아이템 반환, 이미 있으면 null */
export function grantLoot(gd: GameData, leaderKey: string): { id: string; item: LootItem } | null {
  const id = lootOfLeader(gd, leaderKey);
  if (!id) return null;
  const sv = loadSave();
  sv.loot ??= {};
  if (sv.loot[id]) return null;
  sv.loot[id] = true;
  writeSave();
  return { id, item: gd.loot.items[id] };
}

/** 장수가 장착한 전리품(부위별) */
export function heroLoot(gd: GameData, heroId: string): Partial<Record<LootSlot, { id: string; item: LootItem }>> {
  const out: Partial<Record<LootSlot, { id: string; item: LootItem }>> = {};
  for (const o of ownedLoot(gd)) if (o.hero === heroId) out[o.item.slot] = { id: o.id, item: o.item };
  return out;
}

/** 장착/해제. 같은 장수의 같은 부위 전리품은 자동 해제 */
export function equipLoot(gd: GameData, itemId: string, heroId: string | null) {
  const sv = loadSave();
  if (!sv.loot?.[itemId]) return;
  sv.lootEquip ??= {};
  if (heroId == null) delete sv.lootEquip[itemId];
  else {
    const slot = gd.loot.items[itemId].slot;
    for (const [id, h] of Object.entries(sv.lootEquip)) if (h === heroId && gd.loot.items[id]?.slot === slot) delete sv.lootEquip[id];
    sv.lootEquip[itemId] = heroId;
  }
  writeSave();
}

/** 장수 전리품 합산 효과 */
export function lootBonus(gd: GameData, heroId: string): { atk: number; hp: number; armor: number; cd: number; names: string[] } {
  const b = { atk: 0, hp: 0, armor: 0, cd: 0, names: [] as string[] };
  for (const v of Object.values(heroLoot(gd, heroId))) {
    if (!v) continue;
    b.atk += v.item.atk ?? 0;
    b.hp += v.item.hp ?? 0;
    b.armor += v.item.armor ?? 0;
    b.cd += v.item.cd ?? 0;
    b.names.push(v.item.name);
  }
  return b;
}

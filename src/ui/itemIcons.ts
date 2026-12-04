// 장비 아이콘(Gemini 그림, public/sprites/items/<id>.png 128px): 무기 단련·갑옷·일기토 전리품·병장기 재화
import Phaser from 'phaser';
import { C } from './theme';

/** 아이콘 id → 파일. 무기는 weapon_<영웅id>, 갑옷은 armor_<갑옷id>, 전리품은 loot.json 항목 id */
export const ITEM_ICONS = [
  'weapon_liu_bei',
  'weapon_guan_yu',
  'weapon_zhang_fei',
  'armor_chalgap',
  'deng_mao_armor',
  'cheng_yuanzhi_weapon',
  'zhang_bao_treasure',
  'armament',
  // 계책(stratagems.json id 앞에 strat_)
  'strat_reinforce',
  'strat_fire',
  'strat_ambush',
  'strat_siege_order',
  'strat_flood',
] as const;

const key = (id: string) => `item_${id}`;

/** 최초 로딩(SplashScene)에서 한 번 */
export function preloadItemIcons(sc: Phaser.Scene) {
  for (const id of ITEM_ICONS) if (!sc.textures.exists(key(id))) sc.load.image(key(id), `sprites/items/${id}.png`);
}

export function hasItemIcon(sc: Phaser.Scene, id: string) {
  return sc.textures.exists(key(id));
}

export interface ItemIconOpts {
  /** 테두리 칸 그리기(기본 true) */
  frame?: boolean;
  /** 미보유·잠김: 먹 실루엣 */
  dim?: boolean;
  /** 보유·장착 강조(밝은 금 테두리) */
  active?: boolean;
  /** 생략하면 depth를 건드리지 않음(모달 안) */
  depth?: number;
}

/**
 * 장비 아이콘 1칸(가운데 기준). 칸 = 먹색 바탕 + 금 테두리, 그림은 칸의 86%.
 * 그림이 없으면 null(호출 쪽이 기존 한자 인장을 그대로 씀)
 */
export function itemIcon(sc: Phaser.Scene, x: number, y: number, id: string, size: number, o: ItemIconOpts = {}): Phaser.GameObjects.GameObject[] | null {
  if (!hasItemIcon(sc, id)) return null;
  const out: Phaser.GameObjects.GameObject[] = [];
  if (o.frame !== false) {
    const bg = sc.add.rectangle(x, y, size, size, o.dim ? 0x14110d : C.ink2, 0.95).setStrokeStyle(o.active ? 2 : 1.5, o.active ? C.goldHi : C.gold, o.dim ? 0.3 : o.active ? 1 : 0.7);
    out.push(bg);
    if (!o.dim) out.push(sc.add.ellipse(x, y + size * 0.28, size * 0.7, size * 0.16, C.gold, 0.16));
  }
  const img = sc.add.image(x, y, key(id));
  const s = (size * (o.frame === false ? 1 : 0.86)) / Math.max(img.width, img.height);
  img.setScale(s);
  // 잠김·미보유: 형태는 보이게 회갈색으로 흐리게(먹 실루엣은 어두운 바탕에서 안 보임)
  if (o.dim) img.setTint(0xc2b8a2).setAlpha(0.72);
  out.push(img);
  // 모달 안에서는 depth를 주지 않음(Modal이 생성 순서대로 층을 올림)
  if (o.depth != null) for (const g of out) (g as unknown as Phaser.GameObjects.Components.Depth).setDepth(o.depth);
  return out;
}

// 출진 준비 「전리품」 창: 일기토로 얻은 적장 고유 장비를 장수에게 장착(장수당 부위별 1개, 모든 스테이지 적용)
import Phaser from 'phaser';
import type { GameData, LootSlot } from '../types';
import { C, CSS, FONT, FONT_TITLE, UiButton, frame } from './theme';
import { Modal } from './modal';
import { itemIcon } from './itemIcons';
import { equipLoot, heroLoot, ownedLoot } from '../game/loot';
import { loadSave } from '../game/save';
import { tl, josa } from '../i18n';

const W = 1280;
const H = 720;
const SLOTS: LootSlot[] = ['weapon', 'armor', 'treasure'];

/** 와/과 */
function withJosa(word: string): string {
  return josa(word, '과', '와');
}

/**
 * heroId: 장착 대상 장수. armorTaken: 이 장수가 이번 편성에서 다른 갑옷(찰갑)을 입었는지 → 방어구 부위 잠금.
 * onChange: 장착이 바뀌면 호출(출진 준비 다시 그리기)
 */
export function openLoot(sc: Phaser.Scene, gd: GameData, heroId: string, o: { armorTaken: string | null; onChange: () => void; onCodex?: () => void }) {
  const PW = 820;
  const PH = 520;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  let m: Modal;
  const build = () => {
    const hero = gd.heroes[heroId];
    const mine = heroLoot(gd, heroId);
    const owned = ownedLoot(gd);
    const sv = loadSave();
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    sc.add.text(W / 2, py + 34, tl('戰利品  전리품 — {0}', [hero.name]), { fontFamily: FONT_TITLE, fontSize: '24px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5);
    sc.add.text(W / 2, py + 64, tl('일기토에서 적장을 이기면 그 적장의 고유 장비를 얻습니다 · 장수당 부위별 1개 · 모든 스테이지 적용'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5);
    // 부위 3칸
    SLOTS.forEach((slot, i) => {
      const cw = 240;
      const cx = px + 30 + i * (cw + 20);
      const cy = py + 88;
      const v = mine[slot];
      sc.add.rectangle(cx, cy, cw, 92, v ? 0x3a2a14 : C.ink2, 0.92).setOrigin(0).setStrokeStyle(1.5, v ? C.goldHi : C.gold, v ? 0.95 : 0.4);
      sc.add.text(cx + 12, cy + 10, gd.loot.slots[slot], { fontFamily: FONT, fontSize: '12px', color: CSS.mute, fontStyle: 'bold' });
      if (v) {
        if (!itemIcon(sc, cx + 38, cy + 54, v.id, 56, { active: true })) {
          sc.add.rectangle(cx + 38, cy + 56, 44, 44, C.verm).setStrokeStyle(2, C.goldHi).setAngle(-6);
          sc.add.text(cx + 38, cy + 56, v.item.hanja, { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setAngle(-6);
        }
        sc.add.text(cx + 74, cy + 40, v.item.name, { fontFamily: FONT_TITLE, fontSize: '16px', color: CSS.gold, fontStyle: 'bold', wordWrap: { width: cw - 84 } });
        sc.add.text(cx + 74, cy + 64, v.item.desc, { fontFamily: FONT, fontSize: '12px', color: CSS.jade, wordWrap: { width: cw - 84 } });
      } else {
        const lockArmor = slot === 'armor' && o.armorTaken;
        sc.add.text(cx + cw / 2, cy + 54, lockArmor ? tl('{0} 착용 중', [o.armorTaken]) : tl('비어 있음'), { fontFamily: FONT, fontSize: '14px', color: CSS.mute }).setOrigin(0.5);
      }
    });
    // 전리품 목록(획득 전 항목은 흐리게 + 획득 조건)
    const ly = py + 200;
    sc.add.text(px + 30, ly, tl('보유 전리품'), { fontFamily: FONT, fontSize: '14px', color: CSS.gold, fontStyle: 'bold' });
    const all = Object.entries(gd.loot.items);
    all.forEach(([id, item], i) => {
      const ry = ly + 26 + i * 70;
      const have = !!sv.loot?.[id];
      const rec = owned.find((x) => x.id === id);
      const wearer = rec?.hero ?? null;
      const leader = gd.enemies[item.leader]?.name ?? item.leader;
      sc.add.rectangle(px + 30, ry, PW - 60, 62, have ? C.ink2 : 0x14110d, 0.9).setOrigin(0).setStrokeStyle(1, C.gold, have ? 0.5 : 0.2);
      if (itemIcon(sc, px + 62, ry + 31, id, 52, { dim: !have, active: !!wearer })) {
        if (!have) sc.add.text(px + 62, ry + 31, '?', { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.mute, fontStyle: 'bold' }).setOrigin(0.5);
      } else {
        sc.add.rectangle(px + 62, ry + 31, 40, 40, have ? C.verm : C.ink3).setStrokeStyle(1.5, have ? C.goldHi : 0x5a5040).setAngle(-6);
        sc.add.text(px + 62, ry + 31, have ? item.hanja : '?', { fontFamily: FONT_TITLE, fontSize: '24px', color: have ? CSS.paper : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setAngle(-6);
      }
      sc.add.text(px + 96, ry + 10, have ? `${item.name}  ·  ${gd.loot.slots[item.slot]}` : `??? · ${gd.loot.slots[item.slot]}`, { fontFamily: FONT_TITLE, fontSize: '17px', color: have ? CSS.paper : CSS.mute, fontStyle: 'bold' });
      sc.add.text(px + 96, ry + 36, have ? `${item.desc}  —  ${item.lore}` : tl('적장 {0}{1}의 일기토에서 승리하면 획득', [leader, withJosa(leader)]), { fontFamily: FONT, fontSize: '12px', color: have ? CSS.jade : CSS.mute });
      if (!have) return;
      const onThis = wearer === heroId;
      const armorLock = item.slot === 'armor' && !onThis && !!o.armorTaken;
      const label = onThis ? tl('해제') : wearer ? tl('{0}에게서 옮기기', [gd.heroes[wearer]?.name ?? '']) : tl('장착');
      const b = new UiButton(sc, px + PW - 40, ry + 31, onThis ? 90 : wearer ? 160 : 90, 34, label, () => {
        if (armorLock) return;
        equipLoot(gd, id, onThis ? null : heroId);
        o.onChange();
        rebuild();
      }, { origin: 'right', size: 13, depth: 9, tone: onThis ? 'jade' : 'gold' });
      if (armorLock) {
        b.setEnabled(false);
        sc.add.text(px + PW - 40, ry + 56, tl('{0} 해제 후 장착', [o.armorTaken]), { fontFamily: FONT, fontSize: '11px', color: CSS.verm }).setOrigin(1, 0.5);
      }
    });
    new UiButton(sc, W / 2, py + PH - 34, 160, 40, tl('닫기'), () => m.close(), { size: 15, depth: 9 });
    // 도감 장비 탭으로(획득 전 장비까지 한눈에)
    if (o.onCodex) new UiButton(sc, px + 30, py + PH - 34, 150, 36, tl('圖鑑 장비 도감'), () => {
      m.close();
      o.onCodex!();
    }, { origin: 'left', size: 13, depth: 9 });
  };
  const rebuild = () => {
    m.close();
    m = open();
  };
  const open = () => {
    const mm = new Modal(sc, build);
    mm.onKey((k) => {
      if (k === 'Escape' || k === 'Enter') mm.close();
    });
    return mm;
  };
  m = open();
  return m;
}

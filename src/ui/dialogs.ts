import Phaser from 'phaser';
import type { GameData } from '../types';
import { C, CSS, FONT, FONT_TITLE, UiButton, drawFrame, frame } from './theme';
import { Modal } from './modal';
import { DIFF_IDS, DIFF_SEAL, DIFF_TAG, currentDiff, diffLines } from '../game/difficulty';
import { loadSave, resetSave, writeSave, type DifficultyId } from '../game/save';

const W = 1280;
const H = 720;

/** 모달 머리: 제목 + 양옆 금선 */
function head(sc: Phaser.Scene, cx: number, y: number, hanja: string, title: string) {
  sc.add.text(cx, y, `${hanja}  ${title}`, { fontFamily: FONT_TITLE, fontSize: '26px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5);
  const g = sc.add.graphics();
  g.lineStyle(1, C.gold, 0.7).lineBetween(cx - 290, y, cx - 110, y).lineBetween(cx + 110, y, cx + 290, y);
  g.fillStyle(C.verm, 1).fillRect(cx - 112, y - 3, 6, 6).fillRect(cx + 106, y - 3, 6, 6);
}

/**
 * 난이도 선택(입문·보통·어려움). 세로로 긴 족자형 카드 3장 + 인장 글자.
 * mode 'new' = 새로 시작 직후(확정 시 onPick), 'change' = 설정·지도에서 변경(즉시 저장)
 */
export function openDifficulty(sc: Phaser.Scene, gd: GameData, o: { mode: 'new' | 'change'; onPick: (d: DifficultyId) => void; onCancel?: () => void }) {
  let sel: number = DIFF_IDS.indexOf(currentDiff());
  const cards: { bg: Phaser.GameObjects.Rectangle; deco: Phaser.GameObjects.Graphics; seal: Phaser.GameObjects.Rectangle; x: number; y: number }[] = [];
  const CW = 236;
  const CHh = 330;
  const PW = 860;
  const PH = 560;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    head(sc, W / 2, py + 44, '難易', '난이도');
    sc.add
      .text(W / 2, py + 82, o.mode === 'new' ? '3형제의 첫 싸움을 어떤 무게로 치를지 고르십시오' : '다음 전투부터 적용됩니다', { fontFamily: FONT, fontSize: '14px', color: CSS.dim })
      .setOrigin(0.5);
    DIFF_IDS.forEach((id, i) => {
      const x = W / 2 + (i - 1) * (CW + 26) - CW / 2;
      const y = py + 112;
      const { bg, deco } = frame(sc, x, y, CW, CHh, { depth: 2, alpha: 0.95, fill: C.ink2 });
      bg.setInteractive({ useHandCursor: true });
      // 족자 축(위·아래 막대)
      sc.add.rectangle(x - 8, y - 4, CW + 16, 7, 0x4a3520).setOrigin(0).setStrokeStyle(1, C.gold, 0.6).setDepth(3);
      sc.add.rectangle(x - 8, y + CHh - 3, CW + 16, 7, 0x4a3520).setOrigin(0).setStrokeStyle(1, C.gold, 0.6).setDepth(3);
      const seal = sc.add.rectangle(x + CW / 2, y + 74, 76, 76, i === 2 ? C.verm : i === 1 ? 0x8a6a2a : C.jade).setStrokeStyle(2, C.paper, 0.6).setDepth(3).setAngle(i === 1 ? 0 : i === 0 ? -4 : 4);
      sc.add.text(x + CW / 2, y + 74, DIFF_SEAL[id], { fontFamily: FONT_TITLE, fontSize: '44px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      sc.add.text(x + CW / 2, y + 150, gd.rules.difficulty?.[id]?.name ?? ['입문', '보통', '어려움'][i], { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      sc.add.text(x + CW / 2, y + 186, DIFF_TAG[id], { fontFamily: FONT, fontSize: '14px', color: CSS.gold }).setOrigin(0.5).setDepth(4);
      const g = sc.add.graphics().setDepth(4);
      g.lineStyle(1, C.gold, 0.35).lineBetween(x + 30, y + 210, x + CW - 30, y + 210);
      diffLines(gd, id).forEach((l, k) => sc.add.text(x + CW / 2, y + 236 + k * 26, l, { fontFamily: FONT, fontSize: '15px', color: CSS.paper }).setOrigin(0.5).setDepth(4));
      if (id === 'normal') sc.add.text(x + CW - 10, y + 12, '권장', { fontFamily: FONT, fontSize: '12px', color: '#fff1c8', backgroundColor: '#8a6a2a', padding: { x: 6, y: 2 }, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(4);
      bg.on('pointerover', () => {
        sel = i;
        paint();
      });
      bg.on('pointerdown', () => pick());
      cards.push({ bg, deco, seal, x, y });
    });
    sc.add
      .text(W / 2, py + PH - 84, '난이도는 적의 병력·공격만 바꿉니다. 병장기·첫 클리어 보상은 같습니다. 설정·천하 지도에서 언제든 바꿀 수 있습니다.', { fontFamily: FONT, fontSize: '13px', color: CSS.mute })
      .setOrigin(0.5);
    new UiButton(sc, W / 2 - 90, py + PH - 42, 160, 42, '돌아가기', () => cancel(), { size: 15, depth: 5 });
    new UiButton(sc, W / 2 + 90, py + PH - 42, 160, 42, o.mode === 'new' ? '이 난이도로 출발' : '적용', () => pick(), { size: 15, depth: 5, tone: 'gold' });
    sc.add.text(W / 2, py + PH + 22, '← → 고르기   Enter 결정   Esc 돌아가기', { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5);
  });
  const paint = () =>
    cards.forEach((c, i) => {
      const on = i === sel;
      c.bg.setFillStyle(on ? 0x4a3a22 : C.ink2, on ? 0.75 : 0.5);
      drawFrame(c.deco, c.x, c.y, CW, CHh, on ? C.goldHi : C.ink3);
      c.seal.setScale(on ? 1.08 : 0.94).setAlpha(on ? 1 : 0.7);
    });
  const pick = () => {
    const id = DIFF_IDS[sel];
    if (o.mode === 'change') {
      loadSave().settings.difficulty = id;
      writeSave();
    }
    m.close();
    o.onPick(id);
  };
  const cancel = () => {
    m.close();
    o.onCancel?.();
  };
  m.onKey((k) => {
    if (k === 'ArrowLeft' || k === 'ArrowUp') sel = (sel + 2) % 3;
    else if (k === 'ArrowRight' || k === 'ArrowDown') sel = (sel + 1) % 3;
    else if (k === 'Enter' || k === ' ') return pick();
    else if (k === 'Escape') return cancel();
    paint();
  });
  paint();
  return m;
}

/** 예/아니오 확인창 */
export function openConfirm(sc: Phaser.Scene, title: string, body: string, yes: string, onYes: () => void, o: { no?: string; tone?: 'verm' | 'gold' } = {}) {
  const PW = 520;
  const PH = 220;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97, accent: o.tone === 'verm' ? C.vermHi : C.gold });
    sc.add.text(W / 2, py + 38, title, { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5);
    sc.add.text(W / 2, py + 96, body, { fontFamily: FONT, fontSize: '15px', color: CSS.paper, align: 'center', lineSpacing: 6, wordWrap: { width: PW - 60 } }).setOrigin(0.5);
    new UiButton(sc, W / 2 - 90, py + PH - 40, 150, 40, o.no ?? '취소', () => m.close(), { size: 15, depth: 5 });
    new UiButton(sc, W / 2 + 90, py + PH - 40, 150, 40, yes, () => {
      m.close();
      onYes();
    }, { size: 15, depth: 5, tone: o.tone ?? 'gold' });
  });
  m.onKey((k) => {
    if (k === 'Escape') m.close();
    else if (k === 'Enter') {
      m.close();
      onYes();
    }
  });
  return m;
}

/** 설정: 난이도 · 적정 보고 카드 · 언어 · 진행 초기화 */
export function openSettings(sc: Phaser.Scene, gd: GameData, o: { onChange?: () => void; onReset?: () => void } = {}) {
  const PW = 620;
  const PH = 430;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const sv = loadSave();
  let m: Modal;
  const rebuild = () => {
    m.close();
    openSettings(sc, gd, o);
  };
  m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    head(sc, W / 2, py + 40, '設定', '설정');
    const row = (k: number, label: string, sub: string) => {
      const y = py + 100 + k * 68;
      sc.add.text(px + 40, y - 9, label, { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
      sc.add.text(px + 40, y + 14, sub, { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setOrigin(0, 0.5);
      sc.add.graphics().lineStyle(1, C.gold, 0.18).lineBetween(px + 30, y + 34, px + PW - 30, y + 34);
      return y;
    };
    // 난이도: 3단 선택
    const y0 = row(0, '난이도', '적 병력·공격 배율. 다음 전투부터 적용');
    DIFF_IDS.forEach((id, i) => {
      const on = sv.settings.difficulty === id;
      new UiButton(sc, px + PW - 40 - (2 - i) * 104, y0, 96, 36, gd.rules.difficulty?.[id]?.name ?? id, () => {
        sv.settings.difficulty = id;
        writeSave();
        o.onChange?.();
        rebuild();
      }, { origin: 'right', size: 14, depth: 5, tone: on ? 'gold' : 'ink' });
    });
    const y1 = row(1, '적정 보고 카드', '처음 만난 적의 정보 카드를 전투 중에 띄웁니다');
    new UiButton(sc, px + PW - 40, y1, 120, 36, sv.settings.reportCards ? '켜짐' : '꺼짐', () => {
      sv.settings.reportCards = !sv.settings.reportCards;
      writeSave();
      rebuild();
    }, { origin: 'right', size: 14, depth: 5, tone: sv.settings.reportCards ? 'jade' : 'ink' });
    const y2 = row(2, '언어 · Language', '영어는 준비 중입니다 (English coming soon)');
    new UiButton(sc, px + PW - 40, y2, 120, 36, '한국어', () => {}, { origin: 'right', size: 14, depth: 5, tone: 'gold' });
    const y3 = row(3, '진행 초기화', '별·병장기·도감·장비가 모두 지워집니다');
    new UiButton(sc, px + PW - 40, y3, 120, 36, '초기화…', () => {
      openConfirm(sc, '진행 초기화', '지금까지의 별·병장기·도감·장비 기록을 모두 지웁니다.\n되돌릴 수 없습니다.', '초기화', () => {
        const keep = { ...loadSave().settings };
        resetSave();
        Object.assign(loadSave().settings, keep);
        writeSave();
        m.close();
        o.onReset?.();
      }, { tone: 'verm' });
    }, { origin: 'right', size: 14, depth: 5, tone: 'verm' });
    new UiButton(sc, W / 2, py + PH - 36, 180, 42, '닫기', () => m.close(), { size: 15, depth: 5 });
  });
  m.onKey((k) => {
    if (k === 'Escape' || k === 'Enter') m.close();
  });
  return m;
}

/** 크레딧 */
export function openCredits(sc: Phaser.Scene) {
  const PW = 560;
  const PH = 440;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    head(sc, W / 2, py + 40, '列傳', '크레딧');
    const lines: [string, string][] = [
      ['제작', 'JERRY GAME STUDIO'],
      ['기획 · 디렉션', '캐로트'],
      ['개발 · 밸런스 · UI', 'Claude (Anthropic)'],
      ['아트', 'Gemini 생성 원화 → 수묵 담채 보정'],
      ['엔진', 'Phaser 3 · TypeScript · Vite'],
      ['글꼴', 'Gowun Batang · Noto Sans KR (OFL)'],
      ['원전', '정사 삼국지 · 삼국지연의 (재해석)'],
    ];
    lines.forEach(([a, b], i) => {
      const y = py + 100 + i * 40;
      sc.add.text(W / 2 - 16, y, a, { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(1, 0.5);
      sc.add.text(W / 2 + 16, y, b, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
    });
    sc.add.rectangle(W / 2, py + 100 + 3 * 40, 2, 270, C.verm, 0.6);
    new UiButton(sc, W / 2, py + PH - 36, 160, 40, '닫기', () => m.close(), { size: 15, depth: 5 });
  });
  m.onKey((k) => {
    if (k === 'Escape' || k === 'Enter') m.close();
  });
  return m;
}

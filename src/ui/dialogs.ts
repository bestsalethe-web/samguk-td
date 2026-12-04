import Phaser from 'phaser';
import type { GameData } from '../types';
import { C, CSS, FONT, FONT_TITLE, LANG_FONT, UiButton, drawFrame, frame } from './theme';
import { Modal } from './modal';
import { DIFF_IDS, DIFF_SEAL, DIFF_TAG, currentDiff, diffLines } from '../game/difficulty';
import { loadSave, resetSave, writeSave, type DifficultyId } from '../game/save';
import { setSoundOn, setVolumeStep, sfx, soundOn, volumeStep } from '../game/audio';
import { LANG, LANGS, setLang, tl, type Lang } from '../i18n';
import { isFullscreen, setFullscreen } from '../desktop';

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
    head(sc, W / 2, py + 44, '難易', tl('난이도'));
    sc.add
      .text(W / 2, py + 82, o.mode === 'new' ? tl('3형제의 첫 싸움을 어떤 무게로 치를지 고르십시오') : tl('다음 전투부터 적용됩니다'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim })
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
      sc.add.text(x + CW / 2, y + 150, gd.rules.difficulty?.[id]?.name ?? [tl('입문'), tl('보통'), tl('어려움')][i], { fontFamily: FONT_TITLE, fontSize: '30px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      sc.add.text(x + CW / 2, y + 186, DIFF_TAG[id], { fontFamily: FONT, fontSize: '14px', color: CSS.gold }).setOrigin(0.5).setDepth(4);
      const g = sc.add.graphics().setDepth(4);
      g.lineStyle(1, C.gold, 0.35).lineBetween(x + 30, y + 210, x + CW - 30, y + 210);
      diffLines(gd, id).forEach((l, k) => sc.add.text(x + CW / 2, y + 236 + k * 26, l, { fontFamily: FONT, fontSize: '15px', color: CSS.paper }).setOrigin(0.5).setDepth(4));
      if (id === 'normal') sc.add.text(x + CW - 10, y + 12, tl('권장'), { fontFamily: FONT, fontSize: '12px', color: '#fff1c8', backgroundColor: '#8a6a2a', padding: { x: 6, y: 2 }, fontStyle: 'bold' }).setOrigin(1, 0).setDepth(4);
      bg.on('pointerover', () => {
        sel = i;
        paint();
      });
      bg.on('pointerdown', () => pick());
      cards.push({ bg, deco, seal, x, y });
    });
    sc.add
      .text(W / 2, py + PH - 84, tl('난이도는 적의 병력·공격만 바꿉니다. 병장기·첫 클리어 보상은 같습니다. 설정·천하 지도에서 언제든 바꿀 수 있습니다.'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute })
      .setOrigin(0.5);
    new UiButton(sc, W / 2 - 90, py + PH - 42, 160, 42, tl('돌아가기'), () => cancel(), { size: 15, depth: 5 });
    new UiButton(sc, W / 2 + 90, py + PH - 42, 160, 42, o.mode === 'new' ? tl('이 난이도로 출발') : tl('적용'), () => pick(), { size: 15, depth: 5, tone: 'gold' });
    sc.add.text(W / 2, py + PH + 22, tl('← → 고르기   Enter 결정   Esc 돌아가기'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5);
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

export function langLabel(l: Lang): string {
  return LANGS.find((x) => x.id === l)?.label ?? l;
}

/** 언어 선택: 한국어 · English · 简体中文 · 日本語. 고르면 저장 후 다시 불러옴 */
export function openLanguage(sc: Phaser.Scene) {
  const PW = 460;
  const PH = 150 + LANGS.length * 54;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  let sel = Math.max(0, LANGS.findIndex((l) => l.id === LANG));
  const btns: UiButton[] = [];
  const pick = (i: number) => {
    m.close();
    if (LANGS[i].id !== LANG) setLang(LANGS[i].id);
  };
  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    sc.add.text(W / 2, py + 38, '言語 · Language', { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5);
    LANGS.forEach((l, i) => {
      // 각 언어 이름은 그 언어 글꼴로(한·중·일 글리프 모양 차이)
      const b = new UiButton(sc, W / 2, py + 92 + i * 54, 280, 44, l.label, () => pick(i), { size: 17, depth: 5, tone: l.id === LANG ? 'gold' : 'ink' });
      b.text.setFontFamily(LANG_FONT[l.id]);
      btns.push(b);
    });
    sc.add.text(W / 2, py + PH - 30, tl('바꾸면 게임을 다시 불러옵니다(진행은 유지)'), { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setOrigin(0.5);
  });
  m.onKey((k) => {
    if (k === 'ArrowUp') sel = (sel + LANGS.length - 1) % LANGS.length;
    else if (k === 'ArrowDown') sel = (sel + 1) % LANGS.length;
    else if (k === 'Enter' || k === ' ') return pick(sel);
    else if (k === 'Escape') return m.close();
    btns.forEach((b, i) => b.text.setColor(i === sel ? CSS.gold : CSS.paper));
  });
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
    new UiButton(sc, W / 2 - 90, py + PH - 40, 150, 40, o.no ?? tl('취소'), () => m.close(), { size: 15, depth: 5 });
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

/**
 * 음량 조절 줄: − [10칸 막대] + 와 단계 숫자. 칸을 눌러 바로 지정.
 * 막대는 칠기 테마(꺼진 칸 먹색, 켜진 칸 금색, 높은 칸일수록 밝게)
 */
function volumeControl(sc: Phaser.Scene, right: number, y: number, kind: 'bgm' | 'sfx') {
  const N = 10;
  const SW = 14;
  const GAP = 4;
  const barW = N * SW + (N - 1) * GAP;
  const x0 = right - 44 - 44 - barW; // [−][막대][+][숫자]
  const segs: Phaser.GameObjects.Rectangle[] = [];
  const label = sc.add.text(right, y, '', { fontFamily: FONT_TITLE, fontSize: '18px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(1, 0.5).setDepth(5);
  const paint = () => {
    const v = volumeStep(kind);
    const live = soundOn(kind);
    segs.forEach((r, i) => {
      const on = i < v;
      r.setFillStyle(on ? (i >= 7 ? C.goldHi : C.gold) : C.ink3, on ? 1 : 0.9).setStrokeStyle(1, on ? C.goldHi : C.gold, on ? 0.9 : 0.35);
      r.setAlpha(live ? 1 : 0.35); // 꺼짐: 단계는 보존하고 흐리게
    });
    label.setText(v === 0 ? tl('끔') : String(v));
    label.setColor(v === 0 || !live ? CSS.mute : CSS.gold);
    toggle.setText(live ? tl('켜짐') : tl('꺼짐'));
    toggle.setTone(live ? 'jade' : 'ink');
  };
  const set = (v: number) => {
    setVolumeStep(kind, v);
    if (!soundOn(kind)) setSoundOn(kind, true); // 꺼진 상태에서 음량을 만지면 다시 켬
    paint();
    if (kind === 'sfx') sfx(sc, 'ui_click', { rate: 1 });
  };
  // [켜짐/꺼짐] — 음량 막대 왼쪽
  const toggle = new UiButton(sc, x0 - 48, y, 64, 32, '', () => {
    setSoundOn(kind, !soundOn(kind));
    paint();
    if (kind === 'sfx') sfx(sc, 'ui_click', { rate: 1 });
  }, { origin: 'right', size: 13, depth: 5 });
  new UiButton(sc, x0 - 6, y, 34, 32, '−', () => set(volumeStep(kind) - 1), { origin: 'right', size: 18, depth: 5 });
  for (let i = 0; i < N; i++) {
    const h = 12 + i * 1.6; // 오른쪽으로 갈수록 높아지는 계단형
    const r = sc.add
      .rectangle(x0 + i * (SW + GAP), y + 10, SW, h, C.ink3)
      .setOrigin(0, 1)
      .setDepth(5)
      .setInteractive({ useHandCursor: true });
    r.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev?.stopPropagation?.();
      set(volumeStep(kind) === i + 1 ? i : i + 1); // 켜진 마지막 칸을 다시 누르면 한 칸 내림
    });
    segs.push(r);
  }
  new UiButton(sc, x0 + barW + 6, y, 34, 32, '+', () => set(volumeStep(kind) + 1), { origin: 'left', size: 18, depth: 5 });
  paint();
}

/** 설정: 난이도 · 배경음악 · 효과음 · 적 정보 카드 · 튜토리얼 · 언어 · 진행 초기화 */
export function openSettings(sc: Phaser.Scene, gd: GameData, o: { onChange?: () => void; onReset?: () => void } = {}) {
  const PW = 620;
  const PH = 700;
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
    head(sc, W / 2, py + 40, '設定', tl('설정'));
    const row = (k: number, label: string, sub: string) => {
      const y = py + 100 + k * 68;
      sc.add.text(px + 40, y - 9, label, { fontFamily: FONT_TITLE, fontSize: '19px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
      sc.add.text(px + 40, y + 14, sub, { fontFamily: FONT, fontSize: '12px', color: CSS.mute }).setOrigin(0, 0.5);
      sc.add.graphics().lineStyle(1, C.gold, 0.18).lineBetween(px + 30, y + 34, px + PW - 30, y + 34);
      return y;
    };
    // 난이도: 3단 선택
    const y0 = row(0, tl('난이도'), tl('적 병력·공격 배율. 다음 전투부터 적용'));
    DIFF_IDS.forEach((id, i) => {
      const on = sv.settings.difficulty === id;
      new UiButton(sc, px + PW - 40 - (2 - i) * 104, y0, 96, 36, gd.rules.difficulty?.[id]?.name ?? id, () => {
        sv.settings.difficulty = id;
        writeSave();
        o.onChange?.();
        rebuild();
      }, { origin: 'right', size: 14, depth: 5, tone: on ? 'gold' : 'ink' });
    });
    volumeControl(sc, px + PW - 40, row(1, tl('배경음악'), tl('타이틀·전투·일기토 음악')), 'bgm');
    volumeControl(sc, px + PW - 40, row(2, tl('효과음'), tl('공격·스킬·버튼 소리')), 'sfx');
    const y1 = row(3, tl('적 정보 카드'), tl('처음 만난 적의 정보 카드를 전투 중에 띄웁니다'));
    new UiButton(sc, px + PW - 40, y1, 120, 36, sv.settings.reportCards ? tl('켜짐') : tl('꺼짐'), () => {
      sv.settings.reportCards = !sv.settings.reportCards;
      writeSave();
      rebuild();
    }, { origin: 'right', size: 14, depth: 5, tone: sv.settings.reportCards ? 'jade' : 'ink' });
    const yt = row(4, tl('튜토리얼'), tl('1-1 첫 전투의 조작 안내(처음 한 번만 표시)'));
    new UiButton(sc, px + PW - 40, yt, 120, 36, sv.settings.tutorialDone ? tl('다시 보기') : tl('다음 1-1에서'), () => {
      sv.settings.tutorialDone = !sv.settings.tutorialDone;
      writeSave();
      rebuild();
    }, { origin: 'right', size: 14, depth: 5, tone: sv.settings.tutorialDone ? 'ink' : 'jade' });
    const y2 = row(5, tl('언어 · Language'), tl('바꾸면 게임을 다시 불러옵니다(진행은 유지)'));
    new UiButton(sc, px + PW - 40, y2, 120, 36, langLabel(LANG), () => openLanguage(sc), { origin: 'right', size: 14, depth: 5, tone: 'gold' });
    // 화면: 창 / 전체화면 (F11로도 전환). 현재 상태는 비동기로 받아 버튼 글자만 바꾼다
    const yf = row(6, tl('화면'), tl('창 모드 / 전체화면 (F11로도 전환)'));
    const fsLabel = (on: boolean) => {
      if (fsBtn.text.active) fsBtn.setText(on ? tl('전체화면') : tl('창 모드'));
    };
    const fsBtn = new UiButton(sc, px + PW - 40, yf, 120, 36, tl('창 모드'), () => {
      void isFullscreen().then((on) => {
        fsLabel(!on);
        return setFullscreen(!on);
      });
    }, { origin: 'right', size: 14, depth: 5, tone: 'ink' });
    void isFullscreen().then(fsLabel);
    const y3 = row(7, tl('진행 초기화'), tl('별·병장기·도감·장비가 모두 지워집니다'));
    new UiButton(sc, px + PW - 40, y3, 120, 36, tl('초기화…'), () => {
      openConfirm(sc, tl('진행 초기화'), tl('지금까지의 별·병장기·도감·장비 기록을 모두 지웁니다.\n되돌릴 수 없습니다.'), tl('초기화'), () => {
        const keep = { ...loadSave().settings };
        resetSave();
        Object.assign(loadSave().settings, keep);
        writeSave();
        m.close();
        o.onReset?.();
      }, { tone: 'verm' });
    }, { origin: 'right', size: 14, depth: 5, tone: 'verm' });
    new UiButton(sc, W / 2, py + PH - 36, 180, 42, tl('닫기'), () => m.close(), { size: 15, depth: 5 });
  });
  m.onKey((k) => {
    if (k === 'Escape' || k === 'Enter') m.close();
  });
  return m;
}

/** 크레딧 */
export function openCredits(sc: Phaser.Scene) {
  const PW = 560;
  const PH = 376;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    head(sc, W / 2, py + 40, '列傳', tl('크레딧'));
    const lines: [string, string][] = [
      [tl('제작'), 'JERRY GAME STUDIO'],
      [tl('기획 · 디렉션'), 'Jerry Game Studio'],
      [tl('개발 · 밸런스 · UI · 아트'), 'Jerry Game Studio'],
      [tl('음악 · 효과음'), 'Jerry Game Studio'],
      [tl('엔진'), 'Phaser 3 · TypeScript · Vite'],
      [tl('원전'), tl('정사 삼국지 · 삼국지연의 (재해석)')],
    ];
    lines.forEach(([a, b], i) => {
      const y = py + 96 + i * 36;
      sc.add.text(W / 2 - 16, y, a, { fontFamily: FONT, fontSize: '14px', color: CSS.dim }).setOrigin(1, 0.5);
      sc.add.text(W / 2 + 16, y, b, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
    });
    sc.add.rectangle(W / 2, py + 96 + ((lines.length - 1) / 2) * 36, 2, (lines.length - 1) * 36 + 28, C.verm, 0.6);
    // 데모판 엔딩 크레딧 다시 보기(끝나면 이 화면으로 복귀)
    new UiButton(sc, W / 2 - 90, py + PH - 36, 160, 40, tl('엔딩 크레딧'), () => {
      m.close();
      sc.scene.start('ending', { next: sc.scene.key });
    }, { size: 15, depth: 5, tone: 'jade' });
    new UiButton(sc, W / 2 + 90, py + PH - 36, 160, 40, tl('닫기'), () => m.close(), { size: 15, depth: 5 });
  });
  m.onKey((k) => {
    if (k === 'Escape' || k === 'Enter') m.close();
  });
  return m;
}

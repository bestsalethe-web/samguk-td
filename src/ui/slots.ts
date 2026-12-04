import Phaser from 'phaser';
import type { GameData } from '../types';
import { C, CSS, FONT, FONT_TITLE, UiButton, drawFrame, fitText, frame } from './theme';
import { Modal } from './modal';
import { openConfirm } from './dialogs';
import { CHAPTERS } from '../game/campaign';
import { diffDef } from '../game/difficulty';
import { SLOT_COUNT, activeSlot, deleteSlot, exportSlot, importToSlot, latestSlot, parseImport, peekSlot, type SaveData } from '../game/save';
import { tl } from '../i18n';

const W = 1280;
const H = 720;
const SEAL = ['壹', '貳', '參'];

/** 진행 위치: 다음에 칠 스테이지(장·스테이지), 모두 이겼으면 체험판 완료 */
export function slotProgress(s: SaveData): { chapter: string; stage: string } {
  const nodes = CHAPTERS.flatMap((c) => c.nodes.filter((n) => n.playable).map((n) => ({ c, n })));
  const next = nodes.find(({ n }) => !(s.stars[n.id] > 0));
  if (!next) {
    const last = nodes[nodes.length - 1];
    return { chapter: tl('{0}장 {1}', [last.c.no, last.c.title]), stage: tl('체험판 전투 모두 승리') };
  }
  return { chapter: tl('{0}장 {1}', [next.c.no, next.c.title]), stage: tl('다음 {0} {1}', [next.n.id, next.n.name]) };
}

/** 별 합계 / 최대 */
export function slotStars(s: SaveData): [number, number] {
  const ids = CHAPTERS.flatMap((c) => c.nodes.filter((n) => n.playable).map((n) => n.id));
  return [ids.reduce((a, id) => a + Math.min(3, s.stars[id] ?? 0), 0), ids.length * 3];
}

function stamp(t: number | undefined): string {
  if (!t) return '—';
  const d = new Date(t);
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 브라우저 다운로드 */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 파일 고르기(.json) → 내용 문자열 */
function pickFile(onText: (text: string) => void) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.style.display = 'none';
  inp.addEventListener('change', () => {
    const f = inp.files?.[0];
    inp.remove();
    if (!f) return;
    if (f.size > 2_000_000) return onText('');
    f.text().then(onText, () => onText(''));
  });
  document.body.appendChild(inp);
  inp.click();
}

/** 알림(확인 버튼 하나) */
function notice(sc: Phaser.Scene, title: string, body: string, then?: () => void) {
  openConfirm(sc, title, body, tl('확인'), () => then?.(), { no: tl('닫기') });
}

/**
 * 저장 슬롯 3칸. 칸마다 요약(주전·진행 장/스테이지·별·난이도·마지막 저장 시각)과
 * [이어하기|여기서 시작] · 내보내기 · 가져오기 · 삭제.
 * mode 'continue' = 타이틀 이어하기, 'new' = 새로 시작(칸 고르기)
 */
export function openSlots(
  sc: Phaser.Scene,
  gd: GameData,
  o: { mode: 'continue' | 'new'; onContinue: (n: number) => void; onNew: (n: number) => void; onChanged?: () => void; onBack?: () => void },
) {
  const PW = 900;
  const PH = 600;
  const px = W / 2 - PW / 2;
  const py = H / 2 - PH / 2;
  const RH = 124;
  const ry0 = py + 108;
  let sel = (o.mode === 'continue' ? latestSlot() : activeSlot()) - 1;
  const rows: { bg: Phaser.GameObjects.Rectangle; deco: Phaser.GameObjects.Graphics; y: number }[] = [];
  const reopen = () => {
    m.close();
    o.onChanged?.();
    openSlots(sc, gd, o);
  };
  const back = () => {
    m.close();
    o.onBack?.();
  };
  const primary = (i: number) => {
    const n = i + 1;
    const s = peekSlot(n);
    if (o.mode === 'continue' && s) {
      m.close();
      return o.onContinue(n);
    }
    if (s)
      return openConfirm(sc, tl('슬롯 {0}에 새로 시작', [n]), tl('이 칸의 진행(별·병장기·도감·장비)을 지우고\n탁현에서 다시 시작합니다.'), tl('새로 시작'), () => {
        m.close();
        o.onNew(n);
      }, { tone: 'verm' });
    m.close();
    o.onNew(n);
  };
  const doExport = (n: number) => {
    const txt = exportSlot(n);
    if (!txt) return;
    const d = new Date();
    const p = (v: number) => String(v).padStart(2, '0');
    download(`samguk-td-slot${n}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`, txt);
    notice(sc, tl('내보내기'), tl('슬롯 {0} 저장 파일을 내려받았습니다.\n다른 기기·브라우저에서 「가져오기」로 불러올 수 있습니다.', [n]));
  };
  const doImport = (n: number) =>
    pickFile((text) => {
      const r = text ? parseImport(text) : { ok: false as const, reason: tl('파일을 읽을 수 없습니다.') };
      if (!r.ok) return notice(sc, tl('가져오기 실패'), r.reason);
      const [st, mx] = slotStars(r.data);
      const lead = r.data.mainHero && gd.heroes[r.data.mainHero] ? gd.heroes[r.data.mainHero].name : tl('미정');
      const info = tl('주전 {0} · {1} · 별 {2}/{3}', [lead, slotProgress(r.data).stage, st, mx]);
      const write = () => {
        importToSlot(n, r.data);
        reopen();
        notice(sc, tl('가져오기'), tl('슬롯 {0}에 저장을 불러왔습니다.', [n]));
      };
      if (peekSlot(n)) openConfirm(sc, tl('슬롯 {0} 덮어쓰기', [n]), tl('지금 이 칸의 진행을 지우고 파일 내용으로 바꿉니다.\n{0}', [info]), tl('덮어쓰기'), write, { tone: 'verm' });
      else openConfirm(sc, tl('가져오기'), tl('슬롯 {0}에 이 저장을 불러옵니다.\n{1}', [n, info]), tl('불러오기'), write);
    });
  const doDelete = (n: number) =>
    openConfirm(sc, tl('슬롯 {0} 삭제', [n]), tl('이 칸의 별·병장기·도감·장비 기록을 모두 지웁니다.\n되돌릴 수 없습니다.'), tl('삭제'), () => {
      deleteSlot(n);
      reopen();
    }, { tone: 'verm' });

  const m = new Modal(sc, () => {
    frame(sc, px, py, PW, PH, { depth: 1, alpha: 0.97 });
    sc.add.text(W / 2, py + 44, `保存  ${tl('저장 슬롯')}`, { fontFamily: FONT_TITLE, fontSize: '26px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0.5);
    const g0 = sc.add.graphics();
    g0.lineStyle(1, C.gold, 0.7).lineBetween(W / 2 - 290, py + 44, W / 2 - 110, py + 44).lineBetween(W / 2 + 110, py + 44, W / 2 + 290, py + 44);
    g0.fillStyle(C.verm, 1).fillRect(W / 2 - 112, py + 41, 6, 6).fillRect(W / 2 + 106, py + 41, 6, 6);
    sc.add
      .text(W / 2, py + 80, o.mode === 'continue' ? tl('이어서 할 기록을 고르십시오. 진행은 고른 칸에 자동 저장됩니다.') : tl('새 캠페인을 시작할 칸을 고르십시오. 진행은 고른 칸에 자동 저장됩니다.'), { fontFamily: FONT, fontSize: '14px', color: CSS.dim })
      .setOrigin(0.5);
    const cur = activeSlot();
    for (let i = 0; i < SLOT_COUNT; i++) {
      const n = i + 1;
      const s = peekSlot(n);
      const x = px + 30;
      const y = ry0 + i * (RH + 10);
      const RW = PW - 60;
      const { bg, deco } = frame(sc, x, y, RW, RH, { depth: 2, alpha: 0.95, fill: C.ink2 });
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerover', () => {
        sel = i;
        paint();
      });
      bg.on('pointerdown', () => primary(i));
      // 칸 번호 인장
      sc.add.rectangle(x + 52, y + RH / 2, 62, 62, s ? C.verm : C.ink3).setStrokeStyle(2, C.paper, s ? 0.6 : 0.25).setDepth(3).setAngle(-3);
      sc.add.text(x + 52, y + RH / 2 - 2, SEAL[i], { fontFamily: FONT_TITLE, fontSize: '32px', color: s ? '#fbf1dc' : CSS.mute, fontStyle: 'bold' }).setOrigin(0.5).setDepth(4);
      sc.add.text(x + 52, y + RH - 12, tl('슬롯 {0}', [n]), { fontFamily: FONT, fontSize: '11px', color: CSS.dim }).setOrigin(0.5).setDepth(4);
      const tx = x + 104;
      if (s) {
        const lead = s.mainHero && gd.heroes[s.mainHero] ? gd.heroes[s.mainHero].name : tl('미정');
        const pr = slotProgress(s);
        const [st, mx] = slotStars(s);
        const t1 = sc.add.text(tx, y + 26, tl('주전 {0}', [lead]), { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(4);
        const tag = sc.add
          .text(t1.x + t1.width + 12, y + 26, diffDef(gd, s.settings.difficulty).name, { fontFamily: FONT, fontSize: '12px', color: CSS.gold, backgroundColor: '#3a2c18', padding: { x: 7, y: 2 } })
          .setOrigin(0, 0.5)
          .setDepth(4);
        if (n === cur) sc.add.text(tag.x + tag.width + 8, y + 26, tl('최근 사용'), { fontFamily: FONT, fontSize: '12px', color: '#e6f3dc', backgroundColor: '#2f4a32', padding: { x: 7, y: 2 } }).setOrigin(0, 0.5).setDepth(4);
        fitText(sc.add.text(tx, y + 58, `${pr.chapter}  ·  ${pr.stage}`, { fontFamily: FONT, fontSize: '15px', color: CSS.paper }).setOrigin(0, 0.5).setDepth(4), 430);
        sc.add.text(tx, y + 88, `★ ${st}/${mx}`, { fontFamily: FONT_TITLE, fontSize: '17px', color: CSS.gold, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(4);
        sc.add.text(tx + 92, y + 88, tl('병장기 {0}  ·  마지막 저장 {1}', [s.armament, stamp(s.savedAt)]), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0, 0.5).setDepth(4);
      } else {
        sc.add.text(tx, y + 40, tl('빈 슬롯'), { fontFamily: FONT_TITLE, fontSize: '22px', color: CSS.mute, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(4);
        sc.add.text(tx, y + 74, tl('새 캠페인을 시작하거나 저장 파일을 가져올 수 있습니다'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute }).setOrigin(0, 0.5).setDepth(4);
      }
      // 오른쪽 버튼: 큰 버튼 1 + 작은 버튼 3
      const bx = x + RW - 20;
      const label = s ? (o.mode === 'continue' ? tl('이어하기') : tl('여기서 새로 시작')) : tl('여기서 시작');
      new UiButton(sc, bx, y + 36, 250, 40, label, () => primary(i), { origin: 'right', size: 15, depth: 5, tone: s && o.mode === 'continue' ? 'gold' : s ? 'verm' : 'jade' });
      new UiButton(sc, bx - 168, y + 88, 80, 32, tl('내보내기'), () => doExport(n), { origin: 'right', size: 12, depth: 5 }).setEnabled(!!s);
      new UiButton(sc, bx - 84, y + 88, 80, 32, tl('가져오기'), () => doImport(n), { origin: 'right', size: 12, depth: 5 });
      new UiButton(sc, bx, y + 88, 80, 32, tl('삭제'), () => doDelete(n), { origin: 'right', size: 12, depth: 5, tone: 'verm' }).setEnabled(!!s);
      rows.push({ bg, deco, y });
    }
    new UiButton(sc, W / 2, py + PH - 34, 180, 42, tl('돌아가기'), () => back(), { size: 15, depth: 5 });
    sc.add.text(W / 2, py + PH + 22, tl('↑ ↓ 고르기   Enter 결정   Esc 돌아가기   ·   내보내기 파일(.json)로 다른 기기에 옮길 수 있습니다'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim }).setOrigin(0.5);
  });
  const paint = () =>
    rows.forEach((r, i) => {
      const on = i === sel;
      r.bg.setFillStyle(on ? 0x4a3a22 : C.ink2, on ? 0.75 : 0.5);
      drawFrame(r.deco, px + 30, r.y, PW - 60, RH, on ? C.goldHi : C.ink3);
    });
  m.onKey((k) => {
    if (k === 'ArrowUp') sel = (sel + SLOT_COUNT - 1) % SLOT_COUNT;
    else if (k === 'ArrowDown') sel = (sel + 1) % SLOT_COUNT;
    else if (k === 'Enter' || k === ' ') return primary(sel);
    else if (k === 'Escape') return back();
    paint();
  });
  paint();
  return m;
}

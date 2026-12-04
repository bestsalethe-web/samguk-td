import Phaser from 'phaser';
import { bgm } from '../game/audio';
import type { GameData } from '../types';
import { C, CSS, FONT, FONT_TITLE, ensureUiTextures, frame } from '../ui/theme';
import { isModalOpen } from '../ui/modal';
import { langLabel, openConfirm, openCredits, openDifficulty, openLanguage, openSettings } from '../ui/dialogs';
import { anyProgress, latestSlot, newGame, peekSlot, selectSlot } from '../game/save';
import { openSlots } from '../ui/slots';
import { currentLead } from '../game/deploy';
import { diffDef } from '../game/difficulty';
import { LANG, tl } from '../i18n';
import { DESKTOP } from '../desktop';

const W = 1280;
const H = 720;

interface Item {
  id: 'continue' | 'new' | 'settings' | 'lang' | 'codex' | 'credits' | 'quit';
  label: string;
  sub?: string;
}

/**
 * 최초 실행 타이틀(게임 진입점). 왼쪽 위 제목 + 칠기 액자 세로 메뉴(인장 표식), 오른쪽 도원 일러스트.
 * 이어하기는 로컬 저장 진행이 있을 때만 표시.
 */
export class TitleScene extends Phaser.Scene {
  private gd!: GameData;
  private sel = 0;
  private items: Item[] = [];
  private rows: { bg: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; y: number }[] = [];
  private marker!: Phaser.GameObjects.Container;
  private underline!: Phaser.GameObjects.Graphics;

  constructor() {
    super('title');
  }

  preload() {
    if (!this.textures.exists('title_bg')) this.load.image('title_bg', 'ui/title_bg.jpg');
  }

  create() {
    ensureUiTextures(this);
    bgm(this, 'title');
    this.gd = this.registry.get('gameData') as GameData;
    this.drawBackground();
    this.drawTitle();
    this.buildMenu();
    this.petals();
    this.replayLink();
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      if (isModalOpen(this)) return;
      if (ev.key === 'ArrowUp') this.move(-1);
      else if (ev.key === 'ArrowDown') this.move(1);
      else if (ev.key === 'Enter' || ev.key === ' ') this.activate();
    });
    this.cameras.main.fadeIn(500, 10, 8, 6);
  }

  private drawBackground() {
    if (this.textures.exists('title_bg')) {
      const im = this.add.image(W / 2, H / 2, 'title_bg');
      const s = Math.max(W / im.width, H / im.height);
      im.setScale(s);
      // 천천히 밀려오는 카메라 느낌
      this.tweens.add({ targets: im, scale: s * 1.04, x: W / 2 - 14, duration: 24000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else {
      // 그림이 없을 때: 먹색 그라데이션 + 먼 산 실루엣
      const g = this.add.graphics();
      g.fillGradientStyle(0x2a2018, 0x5a3a26, 0x14110d, 0x2a1d14, 1).fillRect(0, 0, W, H);
      for (let k = 0; k < 3; k++) {
        g.fillStyle([0x3a3028, 0x2a231c, 0x1b1713][k], 0.9);
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 40) g.lineTo(x, 380 + k * 70 + Math.sin(x / (120 + k * 40) + k) * (40 - k * 8));
        g.lineTo(W, H);
        g.closePath();
        g.fillPath();
      }
    }
    // 왼쪽 먹 번짐(글자 가독성) + 아래 어둡게
    const v = this.add.graphics();
    v.fillGradientStyle(0x0d0b09, 0x0d0b09, 0x0d0b09, 0x0d0b09, 0.92, 0, 0.92, 0).fillRect(0, 0, 720, H);
    v.fillGradientStyle(0x0d0b09, 0x0d0b09, 0x0d0b09, 0x0d0b09, 0, 0, 0.75, 0.75).fillRect(0, H - 180, W, 180);
    // 바깥 금 테두리
    const b = this.add.graphics();
    b.lineStyle(1.5, C.gold, 0.55).strokeRect(10.5, 10.5, W - 21, H - 21);
    b.lineStyle(1, C.gold, 0.2).strokeRect(15.5, 15.5, W - 31, H - 31);
  }

  private drawTitle() {
    const x = 84;
    // 판본 표식
    this.add.text(W - 34, 34, tl('체험판  ·  1장 도원결의  3전투'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim, backgroundColor: '#1b1713cc', padding: { x: 10, y: 5 } }).setOrigin(1, 0);
    this.add.text(x + 2, 72, '三 國 守 城 傳', { fontFamily: FONT_TITLE, fontSize: '20px', color: CSS.dim }).setAlpha(0.9);
    const t = this.add.text(x, 100, tl('삼국 수성전'), { fontFamily: FONT_TITLE, fontSize: '78px', color: CSS.gold, fontStyle: 'bold' }).setShadow(0, 4, '#000', 10, true, true);
    // 인장(桃園)
    const sx = x + t.width + 46;
    const seal = this.add.container(sx, 146).setAngle(-6);
    seal.add(this.add.rectangle(0, 0, 58, 74, C.verm).setStrokeStyle(2, 0xf3e9d2, 0.75));
    seal.add(this.add.rectangle(0, 0, 48, 64).setStrokeStyle(1, 0xf3e9d2, 0.5));
    seal.add(this.add.text(0, -14, '桃', { fontFamily: FONT_TITLE, fontSize: '24px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    seal.add(this.add.text(0, 15, '園', { fontFamily: FONT_TITLE, fontSize: '24px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    seal.setScale(1.6).setAlpha(0);
    this.tweens.add({ targets: seal, scale: 1, alpha: 1, delay: 450, duration: 260, ease: 'Back.Out' });
    // 부제: 붓 선 + 도원의 맹세
    const g = this.add.graphics();
    g.fillStyle(C.verm, 0.85).fillRect(x + 2, 206, 6, 6);
    g.lineStyle(1.5, C.gold, 0.6).lineBetween(x + 16, 209, x + 64, 209);
    this.add.text(x + 74, 209, tl('도원의 맹세'), { fontFamily: FONT_TITLE, fontSize: '28px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.add.text(x + 2, 244, tl('184년, 황건의 난 — 유비 · 관우 · 장비, 의병을 일으키다'), { fontFamily: FONT, fontSize: '15px', color: CSS.dim });
  }

  private buildMenu() {
    this.items = [];
    if (anyProgress()) {
      // 가장 최근에 저장한 슬롯 요약
      const n = latestSlot();
      const sv = peekSlot(n)!;
      const cleared = Object.keys(sv.stars).filter((k) => k !== 'boss').length;
      const lead = sv.mainHero && this.gd.heroes[sv.mainHero] ? tl(' · 주전 {0}', [this.gd.heroes[sv.mainHero].name]) : '';
      this.items.push({ id: 'continue', label: tl('이어하기'), sub: tl('슬롯 {0}', [n]) + ' · ' + tl('{0}/3 전투 승리 · {1}{2}', [cleared, diffDef(this.gd, sv.settings.difficulty).name, lead]) });
    }
    this.items.push({ id: 'new', label: tl('새로 시작') }, { id: 'settings', label: tl('설정') }, { id: 'lang', label: tl('언어 · Language'), sub: langLabel(LANG) }, { id: 'codex', label: tl('도감') }, { id: 'credits', label: tl('크레딧') }, { id: 'quit', label: tl('종료') });
    const x = 84;
    const y0 = 300;
    const RH = 50;
    const PW = 360;
    const PH = this.items.length * RH + 28;
    frame(this, x - 14, y0 - 14, PW, PH, { depth: 1, alpha: 0.78 });
    this.underline = this.add.graphics().setDepth(2);
    this.rows = this.items.map((it, i) => {
      const y = y0 + i * RH + RH / 2;
      const bg = this.add.rectangle(x - 6, y, PW - 16, RH - 6, 0x000000, 0.001).setOrigin(0, 0.5).setDepth(2).setInteractive({ useHandCursor: true });
      const label = this.add.text(x + 40, y, it.label, { fontFamily: FONT_TITLE, fontSize: '24px', color: CSS.paper, fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(3);
      if (it.sub) {
        const st = this.add
          .text(x + PW - 34, y, it.sub, { fontFamily: FONT, fontSize: '12px', color: CSS.gold, backgroundColor: '#2a231c', padding: { x: 7, y: 3 } })
          .setOrigin(1, 0.5)
          .setDepth(3);
        // 번역 문구가 길면 이름과 겹치지 않게 축소
        const room = PW - 34 - 40 - label.width - 18;
        if (st.width > room) st.setScale(Math.max(0.6, room / st.width));
      }
      bg.on('pointerover', () => {
        if (isModalOpen(this)) return;
        this.sel = i;
        this.paint();
      });
      bg.on('pointerdown', () => {
        if (isModalOpen(this)) return;
        this.sel = i;
        this.paint();
        this.activate();
      });
      return { bg, label, y };
    });
    // 선택 표식: 작은 인주 인장
    this.marker = this.add.container(x + 12, 0).setDepth(3);
    this.marker.add(this.add.rectangle(0, 0, 22, 22, C.verm).setAngle(45).setStrokeStyle(1.5, 0xf3e9d2, 0.7));
    this.marker.add(this.add.text(0, 0, '義', { fontFamily: FONT_TITLE, fontSize: '13px', color: '#fbf1dc', fontStyle: 'bold' }).setOrigin(0.5));
    this.add
      .text(x - 6, y0 + PH - 2, tl('↑ ↓  고르기     Enter  결정     마우스 클릭도 됩니다'), { fontFamily: FONT, fontSize: '13px', color: CSS.mute })
      .setDepth(3);
    this.sel = 0;
    this.paint();
  }

  private paint() {
    this.rows.forEach((r, i) => {
      const on = i === this.sel;
      r.label.setColor(on ? CSS.gold : CSS.paper).setX(on ? 84 + 46 : 84 + 40);
    });
    const r = this.rows[this.sel];
    this.marker.setY(r.y);
    this.underline.clear();
    this.underline.fillStyle(C.gold, 0.14).fillRect(84 - 4, r.y - 21, 330, 42);
    this.underline.lineStyle(2, C.goldHi, 0.8).lineBetween(84 + 46, r.y + 17, 84 + 46 + r.label.width, r.y + 17);
  }

  private move(d: number) {
    this.sel = (this.sel + d + this.items.length) % this.items.length;
    this.paint();
  }

  private activate() {
    const it = this.items[this.sel];
    switch (it.id) {
      case 'continue':
        return this.slots('continue');
      case 'new':
        return this.slots('new');
      case 'settings':
        openSettings(this, this.gd, { onChange: () => this.scene.restart(), onReset: () => this.scene.restart() });
        return;
      case 'lang':
        openLanguage(this);
        return;
      case 'codex':
        return this.go('codex', { from: 'title' });
      case 'credits':
        openCredits(this);
        return;
      case 'quit':
        if (DESKTOP) {
          openConfirm(this, tl('종료'), tl('진행은 자동으로 저장되어 있습니다.\n게임을 종료할까요?'), tl('게임 종료'), () => void DESKTOP!.quit());
          return;
        }
        openConfirm(this, tl('종료'), tl('진행은 자동으로 저장되어 있습니다.\n브라우저 탭을 닫으면 종료됩니다.'), tl('창 닫기'), () => {
          window.close();
          // 스크립트로 연 창이 아니면 닫히지 않음 → 안내만
          this.time.delayedCall(200, () => openConfirm(this, tl('종료'), tl('이 창은 직접 닫아 주세요 (Ctrl+W).'), tl('확인'), () => {}, { no: tl('닫기') }));
        });
        return;
    }
  }

  /** 저장 슬롯 고르기 → 이어하기 / 새로 시작(난이도) */
  private slots(mode: 'continue' | 'new') {
    let changed = false;
    openSlots(this, this.gd, {
      mode,
      onContinue: (n) => {
        selectSlot(n);
        // 옛 저장(주전 없음)은 이어하기 때 주전 선택 1회
        if (!currentLead(this.gd)) return this.go('lead', { next: 'menu' });
        this.go('menu');
      },
      onNew: (n) => this.pickDifficulty(n),
      onChanged: () => (changed = true),
      // 삭제·가져오기로 슬롯이 바뀌었으면 돌아갈 때 메뉴(이어하기 요약) 다시 그림
      onBack: () => changed && this.scene.restart(),
    });
  }

  private pickDifficulty(n: number) {
    openDifficulty(this, this.gd, {
      mode: 'new',
      onPick: (d) => {
        selectSlot(n);
        newGame(d);
        this.go('lead', { next: 'menu', nextData: { intro: true } });
      },
    });
  }

  private go(key: string, data?: object) {
    this.cameras.main.fadeOut(280, 10, 8, 6);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(key, data));
  }

  /** 오른쪽 아래 「오프닝 다시 보기」 */
  private replayLink() {
    const t = this.add
      .text(W - 34, H - 34, tl('▶  오프닝 다시 보기'), { fontFamily: FONT, fontSize: '13px', color: CSS.dim, backgroundColor: '#1b1713cc', padding: { x: 10, y: 5 } })
      .setOrigin(1, 1)
      .setDepth(3)
      .setInteractive({ useHandCursor: true });
    t.on('pointerover', () => t.setColor(CSS.gold));
    t.on('pointerout', () => t.setColor(CSS.dim));
    t.on('pointerdown', () => {
      if (isModalOpen(this)) return;
      this.go('intro');
    });
  }

  /** 복사꽃 잎 흩날림 */
  private petals() {
    if (!this.textures.exists('petal')) {
      const g = this.make.graphics({}, false);
      g.fillStyle(0xf2b8c0, 1).fillEllipse(6, 4, 12, 7);
      g.fillStyle(0xfbe0e4, 1).fillEllipse(5, 3, 5, 3);
      g.generateTexture('petal', 12, 8);
      g.destroy();
    }
    this.add.particles(0, 0, 'petal', {
      x: { min: 560, max: W + 60 },
      y: -20,
      lifespan: 9000,
      speedX: { min: -70, max: -25 },
      speedY: { min: 30, max: 70 },
      rotate: { start: 0, end: 360 },
      scale: { min: 0.6, max: 1.3 },
      alpha: { start: 0.9, end: 0.2 },
      frequency: 260,
    }).setDepth(0.5);
  }
}

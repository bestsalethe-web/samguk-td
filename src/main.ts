import { reloadSave } from './game/save';
import Phaser from 'phaser';
import { loadGameData } from './data';
import { SplashScene } from './scenes/SplashScene';
import { IntroScene } from './scenes/IntroScene';
import { TitleScene } from './scenes/TitleScene';
import { LeadScene } from './scenes/LeadScene';
import { WorldMapScene } from './scenes/WorldMapScene';
import { GameScene } from './scenes/GameScene';
import { ResultScene } from './scenes/ResultScene';
import { PrepScene } from './scenes/PrepScene';
import { CodexScene } from './scenes/CodexScene';
import { EndingScene } from './scenes/EndingScene';

// 글자 선명도: 고해상도 화면에서 Phaser 텍스트를 2배 해상도로 렌더링
const origText = Phaser.GameObjects.GameObjectFactory.prototype.text;
Phaser.GameObjects.GameObjectFactory.prototype.text = function (x: number, y: number, t: string | string[], style?: Phaser.Types.GameObjects.Text.TextStyle) {
  return origText.call(this, x, y, t, { resolution: Math.min(3, Math.max(2, window.devicePixelRatio || 1)), ...(style ?? {}) });
};

/** 웹 글꼴(본문 Noto Sans KR, 제목 Gowun Batang) 로드. 실패·지연 시 3초 후 시스템 글꼴로 진행 */
async function loadFonts() {
  const want = ['400 16px "Noto Sans KR"', '700 16px "Noto Sans KR"', '400 16px "Gowun Batang"', '700 16px "Gowun Batang"'];
  try {
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f, '가나다ABC123'))), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    /* 오프라인 등: 시스템 글꼴 */
  }
}

async function boot() {
  const el = document.getElementById('game')!;
  await loadFonts();
  let data;
  try {
    data = await loadGameData();
  } catch (e) {
    el.innerHTML = `<p style="color:#f88;font:16px sans-serif;padding:24px">데이터 로드 실패: ${(e as Error).message}<br>public/data/*.json 문법(쉼표·따옴표)을 확인하세요.</p>`;
    throw e;
  }
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: 1280,
    height: 720,
    backgroundColor: '#14110d',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [SplashScene, IntroScene, TitleScene, LeadScene, WorldMapScene, PrepScene, GameScene, ResultScene, CodexScene, EndingScene],
    callbacks: {
      preBoot: (g) => g.registry.set('gameData', data),
    },
  });
  (window as unknown as { __game: Phaser.Game }).__game = game;
  (window as unknown as { __reloadSave: () => void }).__reloadSave = reloadSave;
}

boot();

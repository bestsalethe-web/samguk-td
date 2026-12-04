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
import { LANG, langSample, tl } from './i18n';
import { WEB_FONTS } from './ui/theme';

/** PC판 빌드(vite --mode desktop): 글꼴을 함께 넣었으므로 Google Fonts를 받지 않는다 */
const BUNDLED_FONTS = import.meta.env.MODE === 'desktop';

// 글자 선명도: 고해상도 화면에서 Phaser 텍스트를 2배 해상도로 렌더링
const origText = Phaser.GameObjects.GameObjectFactory.prototype.text;
Phaser.GameObjects.GameObjectFactory.prototype.text = function (x: number, y: number, t: string | string[], style?: Phaser.Types.GameObjects.Text.TextStyle) {
  return origText.call(this, x, y, t, { resolution: Math.min(3, Math.max(2, window.devicePixelRatio || 1)), ...(style ?? {}) });
};

/**
 * 웹 글꼴 로드(한국어·영어: 본문 Noto Sans KR, 제목 Gowun Batang / 중국어 간체: Noto Sans·Serif SC / 일본어: Noto Sans·Serif JP).
 * 중·일 글꼴은 글자 묶음(subset)별로 내려받으므로, 번역 표에 쓰인 글자를 미리 받아 캔버스 글자가 섞이지 않게 한다.
 * 실패·지연 시 시스템 글꼴로 진행
 */
async function loadFonts() {
  document.documentElement.lang = LANG === 'zh' ? 'zh-Hans' : LANG;
  document.title = tl('삼국 수성전 : 도원의 맹세');
  if (!BUNDLED_FONTS && (LANG === 'zh' || LANG === 'ja')) {
    const fam = LANG === 'zh' ? 'Noto+Sans+SC:wght@400;500;700&family=Noto+Serif+SC:wght@400;700' : 'Noto+Sans+JP:wght@400;500;700&family=Noto+Serif+JP:wght@400;700';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${fam}&display=swap`;
    await new Promise((r) => {
      link.onload = link.onerror = r;
      document.head.appendChild(link);
      setTimeout(r, 3000);
    });
  }
  const sample = LANG === 'zh' || LANG === 'ja' ? langSample() : '가나다ABC123';
  const [body, title] = WEB_FONTS;
  const want = [`400 16px "${body}"`, `700 16px "${body}"`, `400 16px "${title}"`, `700 16px "${title}"`];
  try {
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f, sample))), new Promise((r) => setTimeout(r, LANG === 'zh' || LANG === 'ja' ? 6000 : 3000))]);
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
    el.innerHTML = tl('<p style="color:#f88;font:16px sans-serif;padding:24px">데이터 로드 실패: {0}<br>public/data/*.json 문법(쉼표·따옴표)을 확인하세요.</p>', [(e as Error).message]);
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

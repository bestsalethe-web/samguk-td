import Phaser from 'phaser';
import { loadGameData } from './data';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { ResultScene } from './scenes/ResultScene';
import { PrepScene } from './scenes/PrepScene';
import { CodexScene } from './scenes/CodexScene';

async function boot() {
  const el = document.getElementById('game')!;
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
    backgroundColor: '#1d1f22',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [MenuScene, PrepScene, GameScene, ResultScene, CodexScene],
    callbacks: {
      preBoot: (g) => g.registry.set('gameData', data),
    },
  });
  (window as unknown as { __game: Phaser.Game }).__game = game;
}

boot();

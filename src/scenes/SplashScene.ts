import Phaser from 'phaser';
import { preloadSfx } from '../game/audio';
import { loadSave } from '../game/save';
import { preloadItemIcons } from '../ui/itemIcons';

const W = 1280;
const H = 720;

/** 게임 실행 직후 제작사 로고(약 3초) → 오프닝(최초 1회) → 타이틀. 클릭·아무 키로 건너뛰기 */
export class SplashScene extends Phaser.Scene {
  private done = false;

  constructor() {
    super('splash');
  }

  preload() {
    this.load.image('studio_logo', 'ui/studio_logo.png');
    // 타이틀 배경도 여기서 미리 받아 둠(전환 끊김 방지)
    this.load.image('title_bg', 'ui/title_bg.jpg');
    // 효과음은 작아서 여기서 한꺼번에 받음(BGM은 장면별 지연 로드)
    preloadSfx(this);
    // 장비 아이콘(무기·갑옷·전리품·병장기, 8장 × 128px)
    preloadItemIcons(this);
  }

  create() {
    this.done = false;
    this.cameras.main.setBackgroundColor('#050407');
    if (this.textures.exists('studio_logo')) {
      const im = this.add.image(W / 2, H / 2, 'studio_logo');
      const s = Math.min(W / im.width, H / im.height);
      im.setScale(s * 1.04).setAlpha(0);
      this.tweens.add({ targets: im, alpha: 1, scale: s, duration: 900, ease: 'Sine.Out' });
    }
    this.time.delayedCall(3000, () => this.next());
    this.input.once('pointerdown', () => this.next());
    this.input.keyboard?.once('keydown', () => this.next());
  }

  private next() {
    if (this.done) return;
    this.done = true;
    this.cameras.main.fadeOut(500, 5, 4, 7);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(loadSave().introSeen ? 'title' : 'intro'));
  }
}

import Phaser from 'phaser';
import { sfx } from '../game/audio';

/**
 * 장면 위에 띄우는 모달(난이도·설정·크레딧·확인창).
 * build 안에서 만든 오브젝트를 모두 모아 깊이를 1000대로 올리고, close 때 한꺼번에 지운다.
 * 키 입력은 가장 위 모달만 받는다(isModalOpen 으로 장면 자체 키 처리 차단).
 */
type KeyFn = (key: string) => void;

interface ModalRec {
  frame: number;
  objs: Phaser.GameObjects.GameObject[];
  onKey: KeyFn | null;
  onClose: (() => void) | null;
}

const stacks = new WeakMap<Phaser.Scene, ModalRec[]>();
const hooked = new WeakSet<Phaser.Scene>();
const closedAt = new WeakMap<Phaser.Scene, number>();

function stack(sc: Phaser.Scene): ModalRec[] {
  let s = stacks.get(sc);
  if (!s) {
    s = [];
    stacks.set(sc, s);
  }
  return s;
}

/** 모달이 열려 있거나 이번 프레임에 닫혔으면 true → 장면 자체 키·클릭 처리 건너뜀 */
export function isModalOpen(sc: Phaser.Scene): boolean {
  return stack(sc).length > 0 || closedAt.get(sc) === sc.game.loop.frame;
}

export class Modal {
  private rec: ModalRec;
  private sc: Phaser.Scene;
  private closed = false;

  constructor(sc: Phaser.Scene, build: (m: Modal) => void, o: { dim?: number; onClose?: () => void } = {}) {
    this.sc = sc;
    const s = stack(sc);
    const level = 1000 + s.length * 100;
    const before = new Set(sc.children.list);
    const W = sc.scale.width;
    const H = sc.scale.height;
    // 뒤 클릭 차단 + 어둡게
    const blocker = sc.add.rectangle(0, 0, W, H, 0x0a0806, o.dim ?? 0.72).setOrigin(0).setDepth(-1).setInteractive();
    this.rec = { frame: sc.game.loop.frame, objs: [], onKey: null, onClose: o.onClose ?? null };
    build(this);
    sfx(sc, 'ui_open');
    this.rec.objs = sc.children.list.filter((ob) => !before.has(ob));
    for (const ob of this.rec.objs) {
      const d = ob as unknown as Phaser.GameObjects.Components.Depth;
      // 깊이를 따로 안 준 글자·도형(0)은 액자 위로
      if (typeof d.setDepth === 'function') d.setDepth(level + (ob !== blocker && !d.depth ? 8 : d.depth ?? 0) / 100);
    }
    s.push(this.rec);
    if (!hooked.has(sc)) {
      hooked.add(sc);
      sc.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
        const top = stack(sc)[stack(sc).length - 1];
        if (top && top.frame !== sc.game.loop.frame) top.onKey?.(ev.key);
      });
      sc.events.once('shutdown', () => {
        stacks.delete(sc);
        hooked.delete(sc);
      });
    }
  }

  onKey(fn: KeyFn) {
    this.rec.onKey = fn;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const s = stack(this.sc);
    const i = s.indexOf(this.rec);
    if (i >= 0) s.splice(i, 1);
    closedAt.set(this.sc, this.sc.game.loop.frame);
    for (const ob of this.rec.objs) ob.destroy();
    this.rec.onClose?.();
  }
}

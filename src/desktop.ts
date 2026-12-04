// PC(Electron) 실행 여부와 전용 기능. 웹판에서는 DESKTOP = null
interface DesktopBridge {
  quit(): Promise<void>;
  setFullscreen(on: boolean): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  onFullscreen(cb: (on: boolean) => void): void;
}

export const DESKTOP: DesktopBridge | null = (window as unknown as { samgukDesktop?: DesktopBridge }).samgukDesktop ?? null;

/** 지금 전체화면인가(PC: 창 전체화면 / 웹: 브라우저 전체화면) */
export async function isFullscreen(): Promise<boolean> {
  if (DESKTOP) return DESKTOP.isFullscreen();
  return !!document.fullscreenElement;
}

/** 전체화면 켜기·끄기. 결과 상태를 돌려준다 */
export async function setFullscreen(on: boolean): Promise<boolean> {
  if (DESKTOP) return DESKTOP.setFullscreen(on);
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch {
    /* 브라우저가 거부 */
  }
  return !!document.fullscreenElement;
}

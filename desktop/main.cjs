// PC(Windows) 실행 파일용 Electron 진입점.
// - 게임(dist/)을 app://game/ 주소로 띄운다(file:// 대신: fetch·저장소가 웹과 같게 동작)
// - 저장(localStorage)은 %APPDATA%\SamgukDefense\ 에 남는다. 앱 이름(productName·setName)을 바꾸면 저장이 끊기므로 고정
// - F11 / Alt+Enter: 전체화면 전환, 창 크기·전체화면 여부는 다음 실행 때 그대로
// - 출시 빌드에서는 새로고침·개발자 도구 단축키를 막는다(SAMGUK_DEBUG=1 이면 허용)
const { app, BrowserWindow, Menu, ipcMain, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

app.setName('SamgukDefense');
// STOVE DRM Maker로 감싼 exe에서는 Chromium 하위 프로세스(GPU·오디오)가 막혀 화면·소리가 안 나올 수 있다.
// 오디오는 본체 프로세스에서 처리하고 GPU 샌드박스는 끈다(STOVE 실행 인수 없이도 동작하도록).
app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess');
app.commandLine.appendSwitch('disable-gpu-sandbox');
const DEBUG = !app.isPackaged || process.env.SAMGUK_DEBUG === '1';
const DIST = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// 창 상태 저장(userData/window.json)
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return { width: 1280, height: 720, fullscreen: false };
  }
}
function saveState(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized(), fullscreen: win.isFullScreen() }));
  } catch {
    /* 저장 실패는 무시 */
  }
}

// 한 번에 하나만 실행
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    x: st.x,
    y: st.y,
    width: Math.max(960, st.width || 1280),
    height: Math.max(540, st.height || 720),
    minWidth: 960,
    minHeight: 540,
    useContentSize: true,
    backgroundColor: '#14110d',
    title: '삼국 수성전 : 도원의 맹세',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: DEBUG,
      backgroundThrottling: false,
    },
  });
  if (st.maximized) win.maximize();
  if (st.fullscreen) win.setFullScreen(true);
  win.once('ready-to-show', () => win.show());
  win.on('close', () => saveState(win));
  win.on('enter-full-screen', () => win.webContents.send('desktop:fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('desktop:fullscreen', false));
  // 게임 제목은 언어별로 바뀌므로 페이지 제목을 따른다
  win.webContents.on('page-title-updated', (e, t) => {
    e.preventDefault();
    win.setTitle(t);
  });
  // 외부 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://game/')) e.preventDefault();
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = input.key;
    if (k === 'F11' || (input.alt && k === 'Enter')) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
      return;
    }
    if (DEBUG) {
      if (k === 'F12') win.webContents.toggleDevTools();
      return;
    }
    const ctrl = input.control || input.meta;
    if (k === 'F5' || (ctrl && ['r', 'R'].includes(k)) || (ctrl && input.shift && ['i', 'I', 'j', 'J', 'c', 'C'].includes(k)) || k === 'F12' || (ctrl && ['+', '-', '=', '0'].includes(k))) {
      e.preventDefault();
    }
  });
  win.loadURL('app://game/index.html');
}

ipcMain.handle('desktop:quit', () => {
  if (win) saveState(win);
  app.quit();
});
ipcMain.handle('desktop:setFullscreen', (_e, on) => {
  win?.setFullScreen(!!on);
  return win?.isFullScreen() ?? false;
});
ipcMain.handle('desktop:isFullscreen', () => win?.isFullScreen() ?? false);

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});

app.on('window-all-closed', () => app.quit());

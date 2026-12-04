// 게임 화면(웹)에 PC 전용 기능만 좁게 열어 준다: window.samgukDesktop
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('samgukDesktop', {
  quit: () => ipcRenderer.invoke('desktop:quit'),
  setFullscreen: (on) => ipcRenderer.invoke('desktop:setFullscreen', on),
  isFullscreen: () => ipcRenderer.invoke('desktop:isFullscreen'),
  onFullscreen: (cb) => ipcRenderer.on('desktop:fullscreen', (_e, on) => cb(on)),
});

import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * PC판(--mode desktop): Google Fonts 대신 함께 넣은 글꼴(desktop/fonts)을 쓰도록 index.html을 바꾸고 dist/fonts로 복사.
 * 인터넷이 없어도 웹판과 같은 글꼴이 나온다. 글꼴 다시 만들기: python3 scripts/desktop_fonts.py
 */
function desktopFonts(): Plugin {
  return {
    name: 'desktop-fonts',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace(/\s*<link rel="preconnect"[^>]*>/g, '')
        .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link href="./fonts/fonts.css" rel="stylesheet" />');
    },
    closeBundle() {
      cpSync(resolve(__dirname, 'desktop/fonts'), resolve(__dirname, 'dist/fonts'), { recursive: true });
    },
  };
}

// base './' : GitHub Pages 하위 경로(/samguk-td/)에서도 그대로 동작
export default defineConfig(({ mode }) => ({
  base: './',
  build: { chunkSizeWarningLimit: 2000 },
  plugins: mode === 'desktop' ? [desktopFonts()] : [],
}));

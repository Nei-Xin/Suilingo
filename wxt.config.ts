import path from 'node:path';
import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  hooks: {
    'config:resolved': (wxt) => {
      wxt.config.alias['@'] = path.resolve(import.meta.dirname, 'src');
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'SuiLingo',
    description: '页面内划词阅读翻译与实时外语表达助手：单快捷键在原文与译文间无缝切换',
    version: '0.1.0',
    permissions: ['storage', 'scripting'],
    host_permissions: ['http://*/*', 'https://*/*'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      96: 'icon/96.png',
      128: 'icon/128.png',
    },
  },
});

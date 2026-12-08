import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { ContentController } from './controller';
import { App } from './ui/App';
import './style.css';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  matchAboutBlank: true,
  cssInjectionMode: 'ui',
  async main(ctx) {
    const controller = new ContentController();
    ctx.onInvalidated(() => controller.destroy());

    const ui = await createShadowRootUi(ctx, {
      name: 'suilingo-root',
      position: 'overlay',
      anchor: 'body',
      onMount(container, shadow, shadowHost) {
        shadowHost.setAttribute('data-suilingo-ui', 'true');
        const mountNode = document.createElement('div');
        container.append(mountNode);
        const root = ReactDOM.createRoot(mountNode);
        root.render(React.createElement(App, { controller }));
        return root;
      },
      onRemove(root) {
        root?.unmount();
        controller.destroy();
      },
    });

    if (ctx.isInvalid) return;
    try {
      await controller.init();
    } catch {
      controller.destroy();
      return;
    }
    if (ctx.isValid) ui.mount();
  },
});

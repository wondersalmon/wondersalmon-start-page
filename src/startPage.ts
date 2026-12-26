import { h, markRaw } from 'vue';

import { withCleanups } from './shared/scope';
import { addToToolbar } from './shared/toolbar';
import ToolbarButton from './shared/ToolbarButton.vue';
import type { PageApi } from './api';
import PageEditor from './editor/PageEditor.vue';
import { createDrafting } from './drafting';
import { createLibrary } from './library';
import type { Page } from './page';
import { createScreen } from './screen';
import StartScreen from './StartScreen.vue';

const SLOT = 'scene:overlay';
const TITLE = 'Стартовые страницы';
const ICON = ['M4 4h16v6H4z', 'M4 14h7v6H4z', 'M15 14h5v6h-5z'];

/** Мастер собирает страницы и показывает одну из них, игроки её видят. */
export const startPages = (api: PageApi): (() => void) =>
  withCleanups((onStop) => {
    const screen = createScreen(api);
    onStop(screen.stop);
    const library = createLibrary(api);
    const drafting = createDrafting(api, library);
    onStop(drafting.stop);

    api.extensions.register({
      slotName: SLOT,
      component: { inheritAttrs: false, render: () => h(StartScreen, { api, screen, library }) },
    });
    onStop(() => api.extensions.unregister(SLOT));

    function openEditor(initialPageId: string | null = null): void {
      const modalId = api.modals.open({
        title: TITLE,
        // Не через `props`: окно VTTG может сделать их реактивными и развернуть наши ref.
        component: markRaw({
          render: () =>
            h(PageEditor, { api, library, drafting, screen, initialPageId, onPreview }),
        }),
      });

      function onPreview(page: Page): void {
        api.modals.close(modalId);
        screen.showPreview(page, () => openEditor(page.id));
      }
    }

    // Игроку кнопка не нужна: со страницы на карту переводит только мастер.
    if (!screen.isGM) return;
    onStop(
      addToToolbar(api, {
        id: 'start-page',
        order: 40,
        component: {
          render: () =>
            h(ToolbarButton, { label: TITLE, paths: ICON, onPress: () => openEditor() }),
        },
      }),
    );
  });

import { h, markRaw, watch } from 'vue';

import { withCleanups } from './shared/scope';
import { addToToolbar } from './shared/toolbar';
import ToolbarButton from './shared/ToolbarButton.vue';
import type { PageApi } from './api';
import { createCrew } from './crew';
import PageEditor from './editor/PageEditor.vue';
import { createDrafting } from './drafting';
import { createLibrary } from './library';
import type { Page } from './page';
import { createScreen } from './screen';
import { createSound } from './sound';
import StartScreen from './StartScreen.vue';

const SLOT = 'scene:overlay';
const TITLE = 'Стартовые страницы';
const ICON = ['M4 4h16v6H4z', 'M4 14h7v6H4z', 'M15 14h5v6h-5z'];

/** Мастер собирает страницы и показывает одну из них, игроки её видят. */
export const startPages = (api: PageApi): (() => void) =>
  withCleanups((onStop) => {
    const screen = createScreen(api);
    onStop(screen.stop);
    const crew = createCrew(api, screen.announced);
    onStop(crew.stop);
    const sound = createSound(api);
    onStop(sound.stop);
    onStop(
      watch(
        () => screen.shown.value?.page.sound ?? null,
        (value) => sound.show(value),
        { immediate: true },
      ),
    );
    const library = createLibrary(api);
    const drafting = createDrafting(api, library);
    onStop(drafting.stop);

    api.extensions.register({
      slotName: SLOT,
      component: { inheritAttrs: false, render: () => h(StartScreen, { api, screen, library, sound, crew }) },
    });
    onStop(() => api.extensions.unregister(SLOT));

    const openWindows = new Set<string>();
    onStop(() => openWindows.forEach((modalId) => api.modals.close(modalId)));

    function openEditor(initialPageId: string | null = null): void {
      const modalId = api.modals.open({
        title: TITLE,
        // Не через `props`: окно VTTG может сделать их реактивными и развернуть наши ref.
        component: markRaw({
          unmounted: () => void openWindows.delete(modalId),
          render: () =>
            h(PageEditor, {
              api,
              library,
              drafting,
              screen,
              sound,
              crew,
              initialPageId,
              onPreview,
            }),
        }),
      });
      openWindows.add(modalId);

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

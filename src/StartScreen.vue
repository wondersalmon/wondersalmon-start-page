<script setup lang="ts">
import { computed, onUnmounted, shallowRef } from 'vue';

import type { PageApi } from './api';
import type { Crew } from './crew';
import type { Library } from './library';
import MasterPanel from './MasterPanel.vue';
import PageView from './PageView.vue';
import type { Screen } from './screen';
import type { Sound } from './sound';
import SoundControl from './SoundControl.vue';
import { listHeroes, openNote, resolveFile } from './world';

const props = defineProps<{
  api: PageApi;
  screen: Screen;
  library: Library;
  sound: Sound;
  crew: Crew;
}>();

/** Растёт, когда меняется персонаж: имя или портрет могли стать другими. */
const actorChanges = shallowRef(0);
const hookId = props.api.hooks.on('actor:updated', () => void (actorChanges.value += 1));
onUnmounted(() => props.api.hooks.off(hookId));

const shown = computed(() => props.screen.shown.value);
const isLoading = computed(() => props.screen.isLoading.value);
const heroes = computed(() => {
  void actorChanges.value;
  return shown.value ? listHeroes(props.api) : [];
});
</script>

<template>
  <!-- Слот сцены лежит под паузой, а страницу читают и на паузе. -->
  <Teleport to="body">
    <section
      v-if="shown || isLoading"
      class="stp-screen"
      :class="{ 'stp-screen--master': screen.isGM, 'stp-screen--loading': isLoading }"
      :aria-label="shown?.page.title ?? 'Стартовая страница'"
    >
      <!-- Ключ сбрасывает открытый лист и сломанные картинки прошлой страницы. -->
      <PageView
        v-if="shown"
        :key="shown.page.id"
        :page="shown.page"
        :heroes="heroes"
        :get-status="crew.getStatus"
        :is-ready="crew.isReady.value"
        :can-be-ready="!screen.isGM"
        :resolve="(source) => resolveFile(api, source)"
        @note="openNote(api, $event)"
        @ready="shown && crew.toggleReady()"
      />
      <p v-else role="status">Страница загружается</p>
      <SoundControl v-if="shown && sound.isAudible.value" :sound="sound" />
    </section>
    <div v-if="shown?.isPreview" class="stp-panel">
      <span>Так страницу увидят игроки</span>
      <button type="button" class="stp-panel__main" @click="screen.closePreview">
        Вернуться в редактор
      </button>
    </div>
    <MasterPanel v-else-if="screen.hasPanel.value" :api="api" :screen="screen" :library="library" :crew="crew" />
  </Teleport>
</template>

<style>
.stp-screen {
  /* Отступы от панели инструментов и хотбара VTTG: они остаются поверх страницы. */
  --stp-top: 16px;
  --stp-inset: var(--stp-top) 24px 120px 76px;

  position: fixed;
  /* Шапку страница перекрыла бы, а под правой панелью спряталась бы прокрутка. */
  inset: var(--spacing-top-bar, 0px) var(--spacing-rail, 0px) 0 0;
  /* Пауза VTTG — 3100, интерфейс стола — от 3200. */
  z-index: 3150;
}

/* У мастера сверху переключатель этажей, а над хотбаром — панель модуля. */
.stp-screen--master {
  --stp-top: 46px;
  --stp-inset: var(--stp-top) 24px 190px 76px;
}

.stp-screen--loading {
  display: grid;
  place-items: center;
  background: #211c17;
  color: #f4e8d7;
}

/* На телефоне хотбар VTTG в два ряда. */
@media (width < 700px) {
  .stp-screen {
    --stp-inset: var(--stp-top) 16px 170px 76px;
  }

  .stp-screen--master {
    --stp-inset: var(--stp-top) 16px 290px 76px;
  }
}

/* Кнопка звука встаёт над страницей, см. SoundControl.vue. */
@media (width < 1200px) {
  .stp-screen:has(> .stp-sound) {
    --stp-top: 56px;
  }
}

.stp-panel {
  position: fixed;
  bottom: 122px;
  left: 50%;
  z-index: 3160;
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  justify-content: center;
  width: max-content;
  max-width: calc(100vw - 150px);
  padding: 10px 14px;
  font-size: 14px;
  color: var(--ui-text, #e5e7eb);
  background-color: var(--ui-bg, #18181b);
  border: 1px solid var(--ui-border-accented, #52525b);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
  transform: translateX(-50%);
}

.stp-panel small {
  display: block;
  font-size: 13px;
}

.stp-panel :is(button, select) {
  min-height: 34px;
  padding: 5px 12px;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background-color: var(--ui-bg-elevated, #27272a);
  border: 1px solid var(--ui-border-accented, #52525b);
  border-radius: 6px;
}

.stp-panel select {
  max-width: 220px;
}

.stp-panel button:hover:not(:disabled) {
  background-color: var(--ui-bg-accented, #3f3f46);
}

.stp-panel .stp-panel__main {
  font-weight: 600;
  border-color: var(--ui-primary, #3b82f6);
}

.stp-panel :disabled {
  cursor: default;
  opacity: 0.5;
}

.stp-panel :focus-visible {
  outline: 2px solid var(--ui-primary, #3b82f6);
  outline-offset: 2px;
}
</style>

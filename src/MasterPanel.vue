<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';

import { reportFailure } from './shared/report';
import type { PageApi, SceneSummary } from './api';
import type { Crew } from './crew';
import type { Library } from './library';
import type { Screen } from './screen';

const props = defineProps<{ api: PageApi; screen: Screen; library: Library; crew: Crew }>();

const { announced, published, isFolded } = props.screen;
const isBusy = ref(false);
const scenes = shallowRef<readonly SceneSummary[]>([]);
/** Игроки без персонажа на странице не видны, поэтому счёт идёт по людям. */
const summary = computed(() => {
  const { online, ready } = props.crew.summary.value;
  const page = published.value?.page;
  const isReadyShown = page && page.ready !== '' && !page.hidden.includes('ready');
  return `Игроков в сети: ${online}${isReadyShown ? `, готовы: ${ready}` : ''}`;
});
/** Сцена, которую мастер выбрал в панели. */
const picked = ref<string | null>(null);
// У другой страницы своя сцена.
watch(
  () => announced.value?.revision,
  () => (picked.value = null),
);

/** Об изменении списка сцен VTTG не сообщает, поэтому берём его, когда мастер тянется к панели. */
function refresh(): void {
  scenes.value = [...props.api.scene.getAllScenes()];
}

/** Выбор мастера, сцена из черновика страницы или та, что открыта у мастера сейчас. */
const sceneId = computed(() => {
  const live = published.value;
  const draft = live && live.file === announced.value?.file ? props.library.find(live.page.id) : null;
  const choices = [picked.value, draft?.scene, props.api.scene.getCurrentScene()?.id];
  return choices.find((id) => id && scenes.value.some((scene) => scene.id === id)) ?? '';
});

async function run(title: string, action: () => Promise<void>): Promise<void> {
  isBusy.value = true;
  try {
    await action();
  } catch (error) {
    reportFailure(props.api, title, error);
  } finally {
    isBusy.value = false;
  }
}

onMounted(() => {
  refresh();
  // Без черновиков панель работает, только не предложит сцену страницы.
  props.library.load().catch((error: unknown) => {
    console.error(`[${props.api.moduleId}] Черновики не загрузились`, error);
  });
});
</script>

<template>
  <div
    class="stp-panel"
    role="group"
    aria-label="Стартовая страница"
    @pointerenter="refresh"
    @focusin="refresh"
  >
    <template v-if="!announced?.departure">
      <span>Игроки видят страницу<small>{{ summary }}</small></span>
      <select
        :value="sceneId"
        aria-label="Сцена, на которую перейдут все"
        @change="picked = ($event.target as HTMLSelectElement).value"
      >
        <option value="" disabled>Выберите сцену</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">
          {{ scene.name || 'Без названия' }}
        </option>
      </select>
      <button
        type="button"
        class="stp-panel__main"
        :disabled="isBusy || !sceneId"
        @click="run('Игроки остались на странице', () => screen.start(sceneId))"
      >
        Перевести всех на карту
      </button>
      <button type="button" @click="isFolded = !isFolded">
        {{ isFolded ? 'Развернуть у себя' : 'Свернуть у себя' }}
      </button>
    </template>
    <template v-else>
      <span>Игроки на карте</span>
      <button
        type="button"
        :disabled="isBusy"
        @click="run('Игроки остались на карте', screen.bringBack)"
      >
        Вернуть страницу игрокам
      </button>
      <button type="button" @click="screen.hidePanel">Скрыть панель</button>
    </template>
  </div>
</template>

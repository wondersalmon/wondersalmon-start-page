<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { reportFailure } from '../shared/report';
import type { PageApi } from '../api';
import type { Drafting } from '../drafting';
import type { Library } from '../library';
import { copyPage, createId, findProblems, type Page, toPlayerPage } from '../page';
import { exportPage, readPageFile } from '../pageFile';
import type { Crew } from '../crew';
import type { Screen } from '../screen';
import type { Sound } from '../sound';
import { listForeign, listHeroes, resolveFile } from '../world';
import BlockList from './BlockList.vue';
import LookForm from './LookForm.vue';
import PageActions from './PageActions.vue';
import PagePicker from './PagePicker.vue';
import SoundForm from './SoundForm.vue';
import Stage from './Stage.vue';

const props = defineProps<{
  api: PageApi;
  library: Library;
  drafting: Drafting;
  screen: Screen;
  sound: Sound;
  crew: Crew;
  /** Какую страницу открыть сразу. */
  initialPageId: string | null;
  /** Закрывает редактор и показывает страницу на весь экран. */
  onPreview: (page: Page) => void;
}>();

const { pages } = props.library;
const { announced, published } = props.screen;
const { draft, saveState } = props.drafting;

/** Выделенный блок: рамка в предпросмотре и открытая форма в списке. */
const selectedId = ref<string | null>(null);
const side = useTemplateRef<HTMLElement>('side');
const stage = useTemplateRef<InstanceType<typeof Stage>>('stage');
const isBusy = ref(false);
/** Страница из файла ждёт согласия мастера: предпросмотр сразу загрузит файлы с других сайтов. */
const pendingImport = ref<{ page: Page; foreign: string } | null>(null);

watch(
  () => draft.value?.id,
  () => (selectedId.value = null),
);
watch(selectedId, async (id) => {
  if (!id) return;
  await nextTick();
  side.value?.querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: 'nearest' });
});
onUnmounted(() => void props.drafting.flush());

async function run(title: string, action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  try {
    await action();
  } catch (error) {
    reportFailure(props.api, title, error);
  } finally {
    isBusy.value = false;
  }
}

async function createPage(page: Page): Promise<void> {
  await props.library.create(page);
  props.drafting.select(page.id);
}
const addPage = (page: Page) => run('Страница не создалась', () => createPage(page));
const removePage = (page: Page) =>
  run('Страница не удалилась', () => props.drafting.remove(page.id));

const copyDraft = (page: Page) =>
  addPage({ ...copyPage(page), id: createId(), title: `${page.title} (копия)` });

const importPage = (file: File) =>
  run('Файл не прочитан', async () => {
    pendingImport.value = null;
    const page = readPageFile(await file.text());
    if (!page) {
      props.api.notifications.error('Файл не подошёл', 'Это не страница, сохранённая модулем');
      return;
    }
    const foreign = listForeign(page);
    if (foreign.length > 0) pendingImport.value = { page, foreign: foreign.join(', ') };
    else await createPage(page);
  });
const acceptImport = (page: Page) =>
  run('Страница не создалась', async () => {
    await createPage(page);
    pendingImport.value = null;
  });

/** Растёт, когда меняется персонаж: портрет мог переехать на другой сайт. */
const actorChanges = shallowRef(0);
const hookId = props.api.hooks.on('actor:updated', () => void (actorChanges.value += 1));
onUnmounted(() => props.api.hooks.off(hookId));
const heroes = computed(() => {
  void actorChanges.value;
  return listHeroes(props.api);
});
const problems = computed(() => {
  if (!draft.value) return [];
  const found = findProblems(draft.value, props.api.journal.getNotes());
  const foreign = listForeign(draft.value, heroes.value);
  if (foreign.length > 0) {
    found.push(`С других сайтов: ${foreign.join(', ')}. Их владельцы увидят IP-адреса игроков`);
  }
  return found;
});
const getStatus = (ownerIds: readonly string[]) => props.crew.getStatus(ownerIds);
const isPublished = computed(
  () => published.value !== null && published.value.page.id === draft.value?.id,
);
const isOutdated = computed(
  () =>
    isPublished.value &&
    draft.value !== null &&
    // Скрытое мастером до игроков не доходит, поэтому сравниваем то, что увидят они.
    JSON.stringify(published.value?.page) !== JSON.stringify(toPlayerPage(draft.value)),
);

const publish = (action: 'publish' | 'update', page: Page) =>
  run('Страница не показана игрокам', () => props.screen[action](page));
const unpublish = () => run('Страница осталась у игроков', () => props.screen.unpublish());

async function openPreview(page: Page): Promise<void> {
  await props.drafting.flush();
  props.onPreview(copyPage(page));
}

props.crew.ask();
void run('Страницы не загрузились', async () => {
  await props.library.load();
  const page = props.library.find(props.initialPageId) ?? pages.value[0];
  props.drafting.select(page?.id ?? null);
});
</script>

<template>
  <div class="stp-editor">
    <PagePicker
      :pages="pages"
      :page-id="draft?.id"
      :is-busy="isBusy"
      @select="drafting.select"
      @create="addPage"
      @import="importPage"
    />

    <div v-if="pendingImport" class="stp-live" role="alert">
      <span>
        «{{ pendingImport.page.title }}» загружает файлы с других сайтов: {{ pendingImport.foreign }}. Если открыть
        страницу, их владельцы увидят ваш IP-адрес
      </span>
      <div class="stp-bar">
        <button
          type="button"
          class="stp-action"
          :disabled="isBusy"
          @click="acceptImport(pendingImport.page)"
        >
          Открыть
        </button>
        <button type="button" class="stp-action" :disabled="isBusy" @click="pendingImport = null">
          Не открывать
        </button>
      </div>
    </div>

    <p v-if="announced" class="stp-live">
      <span v-if="published">У игроков: «{{ published.page.title }}»</span>
      <span v-else>У игроков показана страница</span>
      <button type="button" class="stp-action" :disabled="isBusy" @click="unpublish">Убрать</button>
    </p>

    <p v-if="!draft && !isBusy" class="stp-empty">
      Страниц пока нет. Начните с заготовки: «Кампания», «Ваншот» или «Привал».
    </p>

    <div v-if="draft" class="stp-work">
      <div ref="side" class="stp-side">
        <details class="stp-section" open>
          <summary>Оформление</summary>
          <LookForm
            :key="draft.id"
            v-model="draft"
            :api="api"
            :upload="(file) => drafting.uploadImage(file, draft!.id, null)"
          />
        </details>
        <details class="stp-section">
          <summary>Звук</summary>
          <SoundForm
            :key="draft.id"
            v-model="draft"
            :sound="sound"
            :upload="(file, field) => drafting.uploadSound(file, draft!.id, field)"
          />
        </details>

        <BlockList
          v-model="draft"
          v-model:selected="selectedId"
          :api="api"
          :upload="(file, blockId) => drafting.uploadImage(file, draft!.id, blockId)"
          @appear="stage?.placeNew($event)"
        />
      </div>

      <div class="stp-main">
        <Stage
          :key="draft.id"
          ref="stage"
          v-model="draft"
          v-model:selected="selectedId"
          :heroes="heroes"
          :get-status="getStatus"
          :resolve="(source) => resolveFile(api, source)"
        />

        <ul v-if="problems.length > 0" class="stp-problems">
          <li v-for="(problem, index) in problems" :key="index">{{ problem }}</li>
        </ul>

        <!-- Ключ отменяет начатое удаление, когда открыли другую страницу. -->
        <PageActions
          :key="draft.id"
          :is-busy="isBusy"
          :is-published="isPublished"
          :is-outdated="isOutdated"
          :save-state="saveState"
          @publish="publish('publish', draft)"
          @update="publish('update', draft)"
          @preview="openPreview(draft)"
          @copy="copyDraft(draft)"
          @export="exportPage(draft)"
          @remove="removePage(draft)"
          @save="drafting.flush"
        />
      </div>
    </div>
  </div>
</template>

<style src="./editor.css"></style>

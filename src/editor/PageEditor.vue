<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useTemplateRef, watch } from 'vue';

import { reportFailure } from '../shared/report';
import type { PageApi } from '../api';
import type { Drafting } from '../drafting';
import { type Library, readPageFile } from '../library';
import {
  copyPage,
  createExtra,
  createId,
  EXTRA_NAMES,
  type Extra,
  type ExtraKind,
  findProblems,
  MAX_EXTRAS,
  type Page,
  PART_NAMES,
  type Part,
  removeExtra,
  toPlayerPage,
} from '../page';
import type { Crew } from '../crew';
import type { Screen } from '../screen';
import type { Sound } from '../sound';
import { templates } from '../templates';
import { listHeroes, resolveFile } from '../world';
import BlockForm from './BlockForm.vue';
import LookForm from './LookForm.vue';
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
const isRemoving = ref(false);
const isBusy = ref(false);

watch(
  () => draft.value?.id,
  () => {
    selectedId.value = null;
    isRemoving.value = false;
  },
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

const addPage = (page: Page) =>
  run('Страница не создалась', async () => {
    await props.library.create(page);
    props.drafting.select(page.id);
  });
const removePage = (page: Page) =>
  run('Страница не удалилась', () => props.drafting.remove(page.id));

async function importPage(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;
  const page = readPageFile(await file.text());
  input.value = '';
  if (page) await addPage(page);
  else props.api.notifications.error('Файл не подошёл', 'Это не страница, сохранённая модулем');
}

function exportPage(page: Page): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(page, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page'}.json`;
  link.click();
  // Браузер забирает файл не сразу.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function addExtra(kind: ExtraKind): void {
  const extra = createExtra(kind);
  draft.value?.extras.push(extra);
  selectedId.value = extra.id;
  void stage.value?.placeNew(extra.id);
}

function deleteExtra(id: string): void {
  if (!draft.value) return;
  removeExtra(draft.value, id);
  if (selectedId.value === id) selectedId.value = null;
}

function togglePart(part: Part, isVisible: boolean): void {
  if (!draft.value) return;
  const wasHidden = draft.value.hidden.includes(part);
  const rest = draft.value.hidden.filter((it) => it !== part);
  draft.value.hidden = isVisible ? rest : [...rest, part];
  if (isVisible && wasHidden) void stage.value?.placeNew(part);
}

function moveExtra(index: number, step: -1 | 1): void {
  const extras = draft.value?.extras;
  const extra = extras?.[index];
  if (!extras || !extra || !extras[index + step]) return;
  extras.splice(index, 1);
  extras.splice(index + step, 0, extra);
}

function describeExtra(extra: Extra): string {
  if (extra.kind === 'heading' || extra.kind === 'text') return extra.text;
  if (extra.kind === 'image') return extra.caption;
  return extra.kind === 'button' ? extra.label : '';
}

const toggle = (id: string): void => {
  selectedId.value = selectedId.value === id ? null : id;
};

const problems = computed(() =>
  draft.value
    ? findProblems(draft.value, props.api.journal.getNotes())
    : [],
);
const heroes = computed(() => listHeroes(props.api));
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

void run('Страницы не загрузились', async () => {
  await props.library.load();
  const page = props.library.find(props.initialPageId) ?? pages.value[0];
  props.drafting.select(page?.id ?? null);
});
</script>

<template>
  <div class="stp-editor">
    <div class="stp-bar">
      <select
        v-if="pages.length > 0"
        aria-label="Страница"
        :value="draft?.id"
        @change="drafting.select(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="page in pages" :key="page.id" :value="page.id">{{ page.title }}</option>
      </select>
      <span class="stp-bar__label">Новая:</span>
      <button
        v-for="template in templates"
        :key="template.id"
        type="button"
        class="stp-action"
        :disabled="isBusy"
        @click="addPage(template.create())"
      >
        {{ template.name }}
      </button>
      <label class="stp-upload">
        Из файла
        <input
          type="file"
          accept=".json,application/json"
          @change="importPage($event.target as HTMLInputElement)"
        />
      </label>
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

        <h3 class="stp-side__title">Части страницы</h3>
        <ol class="stp-blocks">
          <li v-for="(name, part) in PART_NAMES" :key="part">
            <div class="stp-blocks__head">
              <button
                type="button"
                class="stp-blocks__name"
                :aria-expanded="selectedId === part"
                @click="toggle(part)"
              >
                <strong>{{ name }}</strong>
              </button>
              <label class="stp-check">
                <input
                  type="checkbox"
                  :aria-label="`Показывать: ${name}`"
                  :checked="!draft.hidden.includes(part)"
                  @change="togglePart(part, ($event.target as HTMLInputElement).checked)"
                />
                Видна
              </label>
            </div>
            <BlockForm
              v-if="selectedId === part"
              :id="part"
              v-model="draft"
              :api="api"
              :upload="(file) => drafting.uploadImage(file, draft!.id, part)"
            />
          </li>
        </ol>

        <h3 class="stp-side__title">Свои блоки</h3>
        <ol v-if="draft.extras.length > 0" class="stp-blocks">
          <li v-for="(extra, index) in draft.extras" :key="extra.id">
            <div class="stp-blocks__head">
              <button
                type="button"
                class="stp-blocks__name"
                :aria-expanded="selectedId === extra.id"
                @click="toggle(extra.id)"
              >
                <strong>{{ EXTRA_NAMES[extra.kind] }}</strong>
                <span>{{ describeExtra(extra) }}</span>
              </button>
              <button
                type="button"
                class="stp-icon"
                title="Выше"
                aria-label="Поднять блок"
                :disabled="index === 0"
                @click="moveExtra(index, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                class="stp-icon"
                title="Ниже"
                aria-label="Опустить блок"
                :disabled="index === draft.extras.length - 1"
                @click="moveExtra(index, 1)"
              >
                ↓
              </button>
              <button
                type="button"
                class="stp-icon"
                title="Удалить"
                aria-label="Удалить блок"
                @click="deleteExtra(extra.id)"
              >
                ✕
              </button>
            </div>
            <BlockForm
              v-if="selectedId === extra.id"
              :id="extra.id"
              v-model="draft"
              :api="api"
              :upload="(file) => drafting.uploadImage(file, draft!.id, extra.id)"
            />
          </li>
        </ol>

        <div class="stp-bar" role="group" aria-label="Добавить блок">
          <span class="stp-bar__label">Добавить:</span>
          <button
            v-for="(name, kind) in EXTRA_NAMES"
            :key="kind"
            type="button"
            class="stp-action"
            :disabled="draft.extras.length >= MAX_EXTRAS"
            @click="addExtra(kind)"
          >
            {{ name }}
          </button>
        </div>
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

        <div class="stp-bar">
          <template v-if="isPublished">
            <button
              type="button"
              class="stp-action stp-action--main"
              :disabled="isBusy || !isOutdated"
              @click="publish('update', draft)"
            >
              {{ isOutdated ? 'Обновить у игроков' : 'У игроков эта версия' }}
            </button>
            <button
              type="button"
              class="stp-action"
              title="Страница откроется и у тех, кто уже на карте"
              :disabled="isBusy"
              @click="publish('publish', draft)"
            >
              Показать заново
            </button>
          </template>
          <button
            v-else
            type="button"
            class="stp-action stp-action--main"
            :disabled="isBusy"
            @click="publish('publish', draft)"
          >
            Показать игрокам
          </button>
          <button type="button" class="stp-action" @click="openPreview(draft)">
            На весь экран
          </button>
          <button
            type="button"
            class="stp-action"
            :disabled="isBusy"
            @click="
              addPage({ ...copyPage(draft), id: createId(), title: `${draft.title} (копия)` })
            "
          >
            Копия
          </button>
          <button
            type="button"
            class="stp-action"
            title="Картинки и звук в файл не попадают"
            @click="exportPage(draft)"
          >
            В файл
          </button>
          <button
            v-if="!isRemoving"
            type="button"
            class="stp-action"
            @click="isRemoving = true"
          >
            Удалить
          </button>
          <template v-else>
            <button
              type="button"
              class="stp-action stp-action--danger"
              :disabled="isBusy"
              @click="removePage(draft)"
            >
              Удалить навсегда
            </button>
            <button type="button" class="stp-action" @click="isRemoving = false">Оставить</button>
          </template>
          <span class="stp-bar__label" role="status">{{
            { saved: 'Сохранено', pending: 'Сохраняем…', failed: 'Не сохранено' }[saveState]
          }}</span>
          <button
            v-if="saveState === 'failed'"
            type="button"
            class="stp-action"
            @click="drafting.flush()"
          >
            Сохранить ещё раз
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
/* Ширину окна VTTG задать не даёт, по умолчанию редактор в него не помещается. */
[role='dialog']:has(.stp-editor) {
  min-width: min(1180px, 100vw - 40px) !important;
}

.stp-editor {
  display: grid;
  gap: 14px;
  font-size: 14px;
  color: var(--ui-text, #e5e7eb);
}

.stp-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.stp-bar__label,
.stp-hint,
.stp-field > span,
.stp-field > label > span,
.stp-field small {
  font-size: 13px;
  color: var(--ui-text-muted, #a1a1aa);
}

.stp-hint,
.stp-live,
.stp-empty {
  margin: 0;
}

.stp-live {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background-color: var(--ui-bg-elevated, #27272a);
  border-radius: 6px;
}

.stp-empty {
  padding: 40px 0;
  color: var(--ui-text-muted, #a1a1aa);
  text-align: center;
}

.stp-work {
  display: grid;
  grid-template-columns: minmax(280px, 380px) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.stp-side,
.stp-main,
.stp-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
}

.stp-side {
  max-height: 68vh;
  padding-right: 6px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-border-accented, #52525b) transparent;
}

.stp-stage {
  position: relative;
  aspect-ratio: 2;
  overflow: hidden;
  user-select: none;
  border: 1px solid var(--ui-border, #3f3f46);
  border-radius: 8px;
}

.stp-stage [data-part],
.stp-grip {
  cursor: grab;
  touch-action: none;
}

.stp-stage .stp-button,
.stp-stage .stp-envelope {
  cursor: inherit;
}

.stp-stage [data-part]:hover {
  outline: 2px dashed rgb(255 255 255 / 55%);
  outline-offset: 4px;
}

.stp-stage .stp-part--selected,
.stp-stage .stp-part--selected:hover {
  outline: 3px solid var(--ui-primary, #3b82f6);
  outline-offset: 4px;
}

.stp-grip {
  position: absolute;
  top: calc(50% - 18px);
  right: -16px;
  width: 20px;
  height: 36px;
  cursor: ew-resize;
  background-color: var(--ui-primary, #3b82f6);
  border: 2px solid #fff;
  border-radius: 5px;
}

.stp-stage__middle {
  position: absolute;
  inset: 0 auto 0 50%;
  width: 1px;
  pointer-events: none;
  background-color: var(--ui-primary, #3b82f6);
}

.stp-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.stp-swatch {
  width: 34px;
  height: 34px;
  cursor: pointer;
  border: 2px solid var(--ui-border-accented, #52525b);
  border-radius: 50%;
}

.stp-editor [aria-pressed='true'] {
  border-color: var(--ui-primary, #3b82f6);
  box-shadow: inset 0 0 0 1px var(--ui-primary, #3b82f6);
}

.stp-number {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
}

.stp-editor .stp-bar .stp-number input {
  width: 84px;
}

.stp-entry {
  padding: 6px 0;
}

.stp-entry summary {
  margin-bottom: 6px;
  cursor: pointer;
}

@media (width < 860px) {
  .stp-work {
    grid-template-columns: minmax(0, 1fr);
  }

  .stp-side {
    max-height: none;
  }
}

.stp-section summary,
.stp-side__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ui-text-highlighted, #fff);
}

.stp-section summary {
  margin-bottom: 10px;
  cursor: pointer;
}

.stp-blocks {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.stp-blocks li {
  border: 1px solid var(--ui-border, #3f3f46);
  border-radius: 6px;
}

.stp-blocks li > .stp-form {
  padding: 4px 10px 12px;
}

.stp-blocks__head {
  display: flex;
  gap: 2px;
  align-items: center;
  padding-right: 4px;
}

.stp-blocks__name {
  display: flex;
  flex: 1;
  gap: 8px;
  min-width: 0;
  padding: 9px 10px;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}

.stp-blocks__name strong {
  font-weight: 600;
}

.stp-blocks__name span {
  overflow: hidden;
  color: var(--ui-text-muted, #a1a1aa);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stp-field,
.stp-field > label:not(.stp-upload) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
}

.stp-check {
  display: flex;
  gap: 8px;
  align-items: center;
}

.stp-editor :is(input[type='text'], input[type='url'], input[type='number'], select, textarea) {
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 6px 9px;
  font: inherit;
  color: var(--ui-text, #e5e7eb);
  background-color: var(--ui-bg, #18181b);
  border: 1px solid var(--ui-border-accented, #52525b);
  border-radius: 6px;
}

.stp-editor .stp-bar > select {
  width: auto;
  max-width: 280px;
}

.stp-editor textarea {
  line-height: 1.45;
  resize: vertical;
}

.stp-editor input[type='color'] {
  width: 54px;
  height: 34px;
  padding: 2px;
  cursor: pointer;
  background: none;
  border: 1px solid var(--ui-border-accented, #52525b);
  border-radius: 6px;
}

.stp-editor :is(input[type='range'], input[type='checkbox']) {
  accent-color: var(--ui-primary, #3b82f6);
}

.stp-action,
.stp-upload {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 4px 11px;
  font: inherit;
  color: var(--ui-text, #e5e7eb);
  cursor: pointer;
  background-color: var(--ui-bg-elevated, #27272a);
  border: 1px solid var(--ui-border, #3f3f46);
  border-radius: 6px;
}

.stp-action:hover:not(:disabled),
.stp-upload:hover,
.stp-icon:hover:not(:disabled) {
  background-color: var(--ui-bg-accented, #3f3f46);
}

.stp-action--main {
  font-weight: 600;
  border-color: var(--ui-primary, #3b82f6);
}

.stp-action--danger {
  color: #fff;
  background-color: #b91c1c;
}

.stp-action--danger:hover:not(:disabled) {
  background-color: #991b1b;
}

.stp-action:disabled,
.stp-icon:disabled {
  cursor: default;
  opacity: 0.5;
}

/* Поле файла спрятано от глаз, но не от клавиатуры. */
.stp-upload {
  position: relative;
  justify-self: start;
}

.stp-upload input {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
  opacity: 0;
}

.stp-upload--busy {
  opacity: 0.6;
}

.stp-icon {
  flex: none;
  width: 28px;
  height: 28px;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: 5px;
}

.stp-problems {
  padding: 10px 14px 10px 30px;
  margin: 0;
  list-style: disc;
  background-color: color-mix(in srgb, #f59e0b 16%, transparent);
  border-radius: 6px;
}

.stp-editor :is(button, input, select, textarea, summary, .stp-stage):focus-visible,
.stp-upload:focus-within {
  outline: 2px solid var(--ui-primary, #3b82f6);
  outline-offset: 1px;
}
</style>

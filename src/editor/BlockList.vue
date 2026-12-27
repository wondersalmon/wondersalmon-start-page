<script setup lang="ts">
import type { PageApi } from '../api';
import {
  createExtra,
  EXTRA_NAMES,
  type Extra,
  type ExtraKind,
  MAX_EXTRAS,
  type Page,
  PART_NAMES,
  type Part,
  removeExtra,
} from '../page';
import BlockForm from './BlockForm.vue';

defineProps<{
  api: PageApi;
  upload: (file: File, blockId: string) => Promise<void>;
}>();
/** На странице появился блок, которому нужно место в своей расстановке. */
const emit = defineEmits<{ appear: [id: string] }>();
/** Черновик: правим его на месте, сохраняет редактор. */
const page = defineModel<Page>({ required: true });
/** Выделенный блок: его форма открыта. */
const selectedId = defineModel<string | null>('selected', { required: true });

function toggle(id: string): void {
  selectedId.value = selectedId.value === id ? null : id;
}

function togglePart(part: Part, isVisible: boolean): void {
  const wasHidden = page.value.hidden.includes(part);
  const rest = page.value.hidden.filter((it) => it !== part);
  page.value.hidden = isVisible ? rest : [...rest, part];
  if (isVisible && wasHidden) emit('appear', part);
}

function addExtra(kind: ExtraKind): void {
  const extra = createExtra(kind);
  page.value.extras.push(extra);
  selectedId.value = extra.id;
  emit('appear', extra.id);
}

function deleteExtra(id: string): void {
  removeExtra(page.value, id);
  if (selectedId.value === id) selectedId.value = null;
}

function moveExtra(index: number, step: -1 | 1): void {
  const { extras } = page.value;
  const extra = extras[index];
  if (!extra || !extras[index + step]) return;
  extras.splice(index, 1);
  extras.splice(index + step, 0, extra);
}

function describeExtra(extra: Extra): string {
  if (extra.kind === 'heading' || extra.kind === 'text') return extra.text;
  if (extra.kind === 'image') return extra.caption;
  return extra.kind === 'button' ? extra.label : '';
}
</script>

<template>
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
            :checked="!page.hidden.includes(part)"
            @change="togglePart(part, ($event.target as HTMLInputElement).checked)"
          />
          Видна
        </label>
      </div>
      <BlockForm
        v-if="selectedId === part"
        :id="part"
        v-model="page"
        :api="api"
        :upload="(file) => upload(file, part)"
      />
    </li>
  </ol>

  <h3 class="stp-side__title">Свои блоки</h3>
  <ol v-if="page.extras.length > 0" class="stp-blocks">
    <li v-for="(extra, index) in page.extras" :key="extra.id">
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
          :disabled="index === page.extras.length - 1"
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
        v-model="page"
        :api="api"
        :upload="(file) => upload(file, extra.id)"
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
      :disabled="page.extras.length >= MAX_EXTRAS"
      @click="addExtra(kind)"
    >
      {{ name }}
    </button>
  </div>
</template>

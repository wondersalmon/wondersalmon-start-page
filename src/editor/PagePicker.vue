<script setup lang="ts">
import type { Page } from '../page';
import { templates } from '../templates';

defineProps<{
  pages: readonly Page[];
  /** Открытая страница. */
  pageId: string | undefined;
  isBusy: boolean;
}>();
const emit = defineEmits<{ select: [pageId: string]; create: [page: Page]; import: [file: File] }>();

function pickFile(input: HTMLInputElement): void {
  const file = input.files?.[0];
  // Иначе тот же файл второй раз не выбрать.
  input.value = '';
  if (file) emit('import', file);
}
</script>

<template>
  <div class="stp-bar">
    <select
      v-if="pages.length > 0"
      aria-label="Страница"
      :value="pageId"
      @change="emit('select', ($event.target as HTMLSelectElement).value)"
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
      @click="emit('create', template.create())"
    >
      {{ template.name }}
    </button>
    <label class="stp-upload">
      Из файла
      <input
        type="file"
        accept=".json,application/json"
        @change="pickFile($event.target as HTMLInputElement)"
      />
    </label>
  </div>
</template>

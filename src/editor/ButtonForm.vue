<script setup lang="ts">
import { computed } from 'vue';

import type { PageApi } from '../api';
import type { ButtonFields } from '../page';

const props = defineProps<{ api: PageApi }>();
/** Часть черновика: правим её на месте, сохраняет редактор. */
const button = defineModel<ButtonFields>({ required: true });
const notes = computed(() => props.api.journal.getNotes());

function setAction(action: string): void {
  button.value.action = action as ButtonFields['action'];
  // Прежняя цель другого вида: id записи не годится ссылке.
  button.value.target = '';
}
</script>

<template>
  <label class="stp-field">
    <span>Надпись</span>
    <input v-model="button.label" type="text" maxlength="200" />
  </label>
  <label class="stp-field">
    <span>Что открывает</span>
    <select :value="button.action" @change="setAction(($event.target as HTMLSelectElement).value)">
      <option value="note">Запись журнала</option>
      <option value="link">Ссылку</option>
    </select>
  </label>
  <label v-if="button.action === 'note'" class="stp-field">
    <span>Запись</span>
    <select v-model="button.target">
      <option value="" disabled>Выберите запись</option>
      <option v-for="note in notes" :key="note.id" :value="note.id">{{ note.title }}</option>
    </select>
  </label>
  <label v-else class="stp-field">
    <span>Адрес</span>
    <input v-model.trim="button.target" type="url" maxlength="1000" placeholder="https://…" />
  </label>
</template>

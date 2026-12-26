<script setup lang="ts">
import { computed } from 'vue';

import type { PageApi } from '../api';
import { backgrounds } from '../backgrounds';
import { ACCENTS, applyPreset } from '../looks';
import { type Page, PRESET_NAMES } from '../page';
import ImageField from './ImageField.vue';

const props = defineProps<{ api: PageApi; upload: (file: File) => Promise<void> }>();
/** Черновик: правим его на месте, сохраняет редактор. */
const page = defineModel<Page>({ required: true });

const scenes = computed(() => props.api.scene.getAllScenes());
/** У встроенного фона адреса нет, поэтому поле показывает только свою картинку. */
const ownBackground = computed({
  get: () => (backgrounds.some(({ id }) => id === page.value.background) ? '' : page.value.background),
  set: (value: string) => void (page.value.background = value),
});
</script>

<template>
  <div class="stp-form">
    <div class="stp-field" role="group" aria-label="Вид страницы">
      <span>Вид страницы</span>
      <div class="stp-choices">
        <button
          v-for="(name, preset) in PRESET_NAMES"
          :key="preset"
          type="button"
          class="stp-action"
          :aria-pressed="page.preset === preset"
          @click="applyPreset(page, preset)"
        >
          {{ name }}
        </button>
      </div>
    </div>
    <div class="stp-field" role="group" aria-label="Цвет">
      <span>Цвет</span>
      <div class="stp-choices">
        <button
          v-for="accent in ACCENTS"
          :key="accent.value"
          type="button"
          class="stp-swatch"
          :style="{ backgroundColor: accent.value }"
          :title="accent.name"
          :aria-label="accent.name"
          :aria-pressed="page.accent === accent.value"
          @click="page.accent = accent.value"
        />
        <input v-model="page.accent" type="color" title="Свой цвет" aria-label="Свой цвет" />
      </div>
    </div>
    <div class="stp-field" role="group" aria-label="Фон">
      <span>Фон</span>
      <div class="stp-choices">
        <button
          v-for="background in backgrounds"
          :key="background.id"
          type="button"
          class="stp-action"
          :aria-pressed="page.background === background.id"
          @click="page.background = background.id"
        >
          {{ background.name }}
        </button>
        <button
          type="button"
          class="stp-action"
          :aria-pressed="!page.background"
          @click="page.background = ''"
        >
          Без фона
        </button>
      </div>
    </div>
    <ImageField v-model="ownBackground" :upload="upload" label="Своя картинка для фона" />
    <label v-if="page.background" class="stp-field">
      <span>Приглушить фон: {{ page.dim }}%</span>
      <input v-model.number="page.dim" type="range" min="0" max="100" step="5" />
    </label>
    <label class="stp-field">
      <span>С какой сцены начнём</span>
      <select v-model="page.scene">
        <option value="">Выберу перед началом</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">
          {{ scene.name || 'Без названия' }}
        </option>
      </select>
    </label>
  </div>
</template>

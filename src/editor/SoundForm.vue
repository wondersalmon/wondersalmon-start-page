<script setup lang="ts">
import { onUnmounted, watch } from 'vue';

import { hasSound, type Page } from '../page';
import type { Sound } from '../sound';
import FileField from './FileField.vue';

const props = defineProps<{
  sound: Sound;
  upload: (file: File, field: 'music' | 'ambience') => Promise<void>;
}>();
/** Черновик: правим его на месте, сохраняет редактор. */
const page = defineModel<Page>({ required: true });
const { isTesting } = props.sound;

// Пока мастер слушает, ползунки сразу меняют звук.
watch(
  () => page.value.sound,
  (sound) => isTesting.value && props.sound.test(sound),
  { deep: true },
);
onUnmounted(() => props.sound.test(null));
</script>

<template>
  <div class="stp-form">
    <FileField
      v-model="page.sound.music"
      :upload="(file) => upload(file, 'music')"
      accept="audio/*"
      label="Музыка"
    />
    <label v-if="page.sound.music" class="stp-field">
      <span>Громкость музыки: {{ page.sound.musicVolume }}%</span>
      <input v-model.number="page.sound.musicVolume" type="range" min="0" max="100" step="5" />
    </label>
    <FileField
      v-model="page.sound.ambience"
      :upload="(file) => upload(file, 'ambience')"
      accept="audio/*"
      label="Фоновый звук: костёр, дождь, таверна"
    />
    <label v-if="page.sound.ambience" class="stp-field">
      <span>Громкость фона: {{ page.sound.ambienceVolume }}%</span>
      <input v-model.number="page.sound.ambienceVolume" type="range" min="0" max="100" step="5" />
    </label>
    <button
      type="button"
      class="stp-action"
      :disabled="!isTesting && !hasSound(page.sound)"
      @click="sound.test(isTesting ? null : page.sound)"
    >
      {{ isTesting ? 'Остановить' : 'Послушать' }}
    </button>
    <p class="stp-hint">
      Оба файла играют по кругу. Звук включится у игроков вместе со страницей и затихнет, когда они уйдут на карту. Плейлист
      VTTG модуль остановить не может, выключите его сами.
    </p>
  </div>
</template>

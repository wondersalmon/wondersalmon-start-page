<script setup lang="ts">
import { computed } from 'vue';

import type { Sound } from './sound';

const props = defineProps<{ sound: Sound }>();
const label = computed(() => {
  if (props.sound.isBlocked.value) return 'Включить звук';
  return props.sound.level.value.isMuted ? 'Звук выключен' : 'Звук включён';
});
</script>

<template>
  <div class="stp-sound" role="group" aria-label="Звук страницы">
    <!-- Кнопка одна на все состояния: подменять её под пальцем нельзя. -->
    <button type="button" @click="sound.toggle">{{ label }}</button>
    <input
      v-if="!sound.isBlocked.value"
      type="range"
      min="0"
      max="100"
      step="5"
      aria-label="Громкость"
      :value="sound.level.value.volume"
      @input="
        sound.setLevel({
          volume: Number(($event.target as HTMLInputElement).value),
          isMuted: false,
        })
      "
    />
  </div>
</template>

<style>
.stp-sound {
  /* Слева от хотбара VTTG свободно. */
  position: absolute;
  bottom: 40px;
  left: 76px;
  z-index: 4;
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 38px;
  padding: 0 14px;
  font-size: 14px;
  color: #f0ece2;
  background-color: rgb(10 12 18 / 78%);
  border: 1px solid rgb(255 255 255 / 25%);
  border-radius: 99px;
}

.stp-sound button {
  min-height: 36px;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: none;
  border: 0;
}

.stp-sound input {
  width: 84px;
  accent-color: #d4a24e;
}

.stp-sound :focus-visible {
  outline: 2px solid #d4a24e;
  outline-offset: 2px;
}

/* Хотбар занимает почти всю ширину, поэтому место для звука — над страницей. */
@media (width < 1200px) {
  .stp-sound {
    top: 8px;
    right: 16px;
    bottom: auto;
    left: auto;
  }
}
</style>

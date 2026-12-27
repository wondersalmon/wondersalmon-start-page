<script setup lang="ts">
import { ref } from 'vue';

import type { SaveState } from '../drafting';

defineProps<{
  isBusy: boolean;
  /** Эту страницу сейчас видят игроки. */
  isPublished: boolean;
  /** У игроков прежняя версия. */
  isOutdated: boolean;
  saveState: SaveState;
}>();
const emit = defineEmits<{
  publish: [];
  update: [];
  preview: [];
  copy: [];
  export: [];
  remove: [];
  save: [];
}>();

/** Удаление просит второе нажатие. */
const isRemoving = ref(false);
</script>

<template>
  <div class="stp-bar">
    <template v-if="isPublished">
      <button
        type="button"
        class="stp-action stp-action--main"
        :disabled="isBusy || !isOutdated"
        @click="emit('update')"
      >
        {{ isOutdated ? 'Обновить у игроков' : 'У игроков эта версия' }}
      </button>
      <button
        type="button"
        class="stp-action"
        title="Страница откроется и у тех, кто уже на карте"
        :disabled="isBusy"
        @click="emit('publish')"
      >
        Показать заново
      </button>
    </template>
    <button
      v-else
      type="button"
      class="stp-action stp-action--main"
      :disabled="isBusy"
      @click="emit('publish')"
    >
      Показать игрокам
    </button>
    <button type="button" class="stp-action" @click="emit('preview')">
      На весь экран
    </button>
    <button
      type="button"
      class="stp-action"
      :disabled="isBusy"
      @click="emit('copy')"
    >
      Копия
    </button>
    <button
      type="button"
      class="stp-action"
      title="Картинки и звук в файл не попадают"
      @click="emit('export')"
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
        @click="emit('remove')"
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
      @click="emit('save')"
    >
      Сохранить ещё раз
    </button>
  </div>
</template>

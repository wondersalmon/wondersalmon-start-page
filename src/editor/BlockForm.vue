<script setup lang="ts">
import { computed } from 'vue';

import type { PageApi } from '../api';
import { type Page, startNextSession } from '../page';
import ButtonForm from './ButtonForm.vue';
import FileField from './FileField.vue';

const props = defineProps<{
  api: PageApi;
  /** Часть страницы или id добавленного блока. */
  id: string;
  upload: (file: File) => Promise<void>;
}>();
/** Черновик: правим его на месте, сохраняет редактор. */
const page = defineModel<Page>({ required: true });
const extra = computed(() => page.value.extras.find(({ id }) => id === props.id));

function setSession(value: string): void {
  page.value.session = Math.min(9999, Math.max(0, Math.trunc(Number(value)) || 0));
}
</script>

<template>
  <div class="stp-form">
    <template v-if="id === 'title'">
      <label class="stp-field">
        <span>Название</span>
        <input v-model="page.title" type="text" maxlength="200" />
      </label>
      <label class="stp-field">
        <span>Подзаголовок</span>
        <input v-model="page.subtitle" type="text" maxlength="200" />
      </label>
      <label class="stp-field">
        <span>Номер встречи (0 — не показывать)</span>
        <input
          type="number"
          min="0"
          max="9999"
          :value="page.session"
          @change="setSession(($event.target as HTMLInputElement).value)"
        />
      </label>
    </template>

    <template v-else-if="id === 'story'">
      <label class="stp-field">
        <span>Заголовок</span>
        <input v-model="page.story.heading" type="text" maxlength="200" />
      </label>
      <label class="stp-field">
        <span>Текст</span>
        <textarea v-model="page.story.text" rows="7" maxlength="10000" />
        <small>**жирный**, *курсив*, «- » список, «> » цитата, [ссылка](https://…)</small>
      </label>
      <button type="button" class="stp-action" @click="startNextSession(page)">Новая встреча</button>
      <p class="stp-hint">Текст уйдёт в хронику, номер встречи вырастет, поле освободится.</p>
    </template>

    <label v-else-if="id === 'goals'" class="stp-field">
      <span>Цели, каждая с новой строки</span>
      <textarea v-model="page.goals" rows="5" maxlength="10000" />
      <small>«+» в начале строки отмечает цель выполненной</small>
    </label>

    <label v-else-if="id === 'letter'" class="stp-field">
      <span>Письмо</span>
      <textarea v-model="page.letter" rows="8" maxlength="10000" />
      <small>В «Афише» игроки увидят конверт и откроют его щелчком</small>
    </label>

    <template v-else-if="id === 'party'">
      <label class="stp-field">
        <span>Заголовок</span>
        <input v-model="page.partyTitle" type="text" maxlength="200" />
      </label>
      <label class="stp-check">
        <input v-model="page.hasPresence" type="checkbox" />
        Показывать, кто в сети
      </label>
      <p class="stp-hint">Персонажи, которыми управляют игроки. Список обновляется сам.</p>
    </template>

    <label v-else-if="id === 'ready'" class="stp-field">
      <span>Надпись на кнопке</span>
      <input v-model="page.ready" type="text" maxlength="200" />
      <small>Отмечается каждый игрок сам. «Показать заново» и перевод на карту снимают отметки</small>
    </label>

    <ButtonForm v-else-if="id === 'journal'" v-model="page.journal" :api="api" />

    <template v-else-if="id === 'chronicle'">
      <p v-if="page.chronicle.length === 0" class="stp-hint">
        Пока пусто. Записи появятся, когда вы нажмёте «Новая встреча» в блоке «Рассказ».
      </p>
      <details v-for="(entry, index) in page.chronicle" :key="index" class="stp-entry">
        <summary>{{ entry.title || 'Без названия' }}</summary>
        <div class="stp-form">
          <label class="stp-field">
            <span>Название</span>
            <input v-model="entry.title" type="text" maxlength="200" />
          </label>
          <label class="stp-field">
            <span>Текст</span>
            <textarea v-model="entry.text" rows="5" maxlength="10000" />
          </label>
          <button type="button" class="stp-action" @click="page.chronicle.splice(index, 1)">
            Удалить запись
          </button>
        </div>
      </details>
    </template>

    <label v-else-if="id === 'wait'" class="stp-field">
      <span>Строка</span>
      <input v-model="page.wait" type="text" maxlength="200" />
    </label>

    <template v-else-if="extra">
      <label v-if="extra.kind === 'heading'" class="stp-field">
        <span>Заголовок</span>
        <input v-model="extra.text" type="text" maxlength="200" />
      </label>
      <label v-else-if="extra.kind === 'text'" class="stp-field">
        <span>Текст</span>
        <textarea v-model="extra.text" rows="6" maxlength="10000" />
        <small>**жирный**, *курсив*, ## подзаголовок, «- » список, [ссылка](https://…)</small>
      </label>
      <template v-else-if="extra.kind === 'image'">
        <FileField v-model="extra.src" :upload="upload" label="Картинка" />
        <label class="stp-field">
          <span>Подпись</span>
          <input v-model="extra.caption" type="text" maxlength="200" />
        </label>
      </template>
      <ButtonForm
        v-else-if="extra.kind === 'button'"
        :model-value="extra"
        :api="api"
      />
      <p v-else class="stp-hint">Линия цвета страницы.</p>
    </template>
  </div>
</template>

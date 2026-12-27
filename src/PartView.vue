<script setup lang="ts">
import { computed, type FunctionalComponent } from 'vue';

import seal from './art/seal.webp';
import type { Status } from './crew';
import {
  type ButtonFields,
  buttonLabel,
  describeSession,
  type Extra,
  isPart,
  isWebAddress,
  type Page,
  parseGoals,
} from './page';
import { renderRichText } from './richText';
import type { Hero } from './world';

const props = defineProps<{
  page: Page;
  /** Часть страницы или id добавленного блока. */
  id: string;
  heroes: readonly Hero[];
  getStatus: (ownerIds: readonly string[]) => Status;
  isReady: boolean;
  canBeReady: boolean;
  /** Адрес картинки для браузера, пустая строка — показывать нечего. */
  getImage: (source: string) => string;
  isEditing: boolean;
}>();
const emit = defineEmits<{
  broken: [url: string];
  note: [noteId: string];
  ready: [];
  sheet: [name: 'letter' | 'chronicle'];
}>();

const RichText: FunctionalComponent<{ source: string }> = ({ source }) => renderRichText(source);
RichText.props = ['source'];

const extra = computed<Extra | undefined>(() => props.page.extras.find(({ id }) => id === props.id));
const button = computed<ButtonFields | null>(() => {
  if (props.id === 'journal') return props.page.journal;
  return extra.value?.kind === 'button' ? extra.value : null;
});
const goals = computed(() => parseGoals(props.page.goals));
const session = computed(() => describeSession(props.page));
const isEnvelope = computed(() => props.page.preset === 'poster');
const isBook = computed(() => props.page.preset === 'book');

/** Пустому блоку у игроков показывать нечего, а мастеру нужно видеть его место. */
const isEmpty = computed(() => {
  const { page, id } = props;
  if (button.value) {
    const { action, target } = button.value;
    return action === 'link' ? !isWebAddress(target) : !target;
  }
  if (isPart(id)) {
    if (id === 'story') return !page.story.text.trim() && !page.story.heading;
    if (id === 'goals') return goals.value.length === 0;
    if (id === 'letter') return !page.letter.trim();
    if (id === 'chronicle') return page.chronicle.length === 0;
    if (id === 'ready') return !page.ready;
    if (id === 'wait') return !page.wait;
    return false;
  }
  if (!extra.value) return true;
  if (extra.value.kind === 'image') return !props.getImage(extra.value.src);
  return extra.value.kind !== 'divider' && !('text' in extra.value && extra.value.text.trim());
});

const initialOf = (name: string): string => [...name.trim()][0]?.toUpperCase() ?? '?';

const STATUS_NAMES: Record<Status, string> = { away: 'Не в сети', here: 'В сети', ready: 'Готов' };

/** Отметка под именем героя. Мастер может скрыть и присутствие, и готовность. */
function findStatus({ ownerIds }: Hero): Status | null {
  let status = props.getStatus(ownerIds);
  // Игрокам скрытая кнопка приходит без надписи.
  const hasReady = props.page.ready !== '' && !props.page.hidden.includes('ready');
  if (status === 'ready' && !hasReady) status = 'here';
  return status === 'ready' || props.page.hasPresence ? status : null;
}
const cards = computed(() =>
  props.heroes.map((hero, index) => ({
    ...hero,
    status: findStatus(hero),
    seat: isCampfire.value ? findSeat(index, props.heroes.length) : undefined,
  })),
);

/** Столько героев помещается полукругом у огня, остальные встают рядами. */
const MAX_SEATS = 6;
const isCampfire = computed(() => props.page.preset === 'campfire');
/** Место на дуге вокруг огня: доля ширины и отступ сверху. */
function findSeat(index: number, count: number) {
  if (count > MAX_SEATS) return undefined;
  const spread = [0, 80, 130][count - 1] ?? 150;
  const turn = (seat: number) =>
    ((270 + (count > 1 ? spread * (seat / (count - 1) - 0.5) : 0)) * Math.PI) / 180;
  const height = (seat: number) => Math.sin(turn(seat)) * 280;
  const highest = Math.min(...Array.from({ length: count }, (_, seat) => height(seat)));
  return {
    left: `${(50 + Math.cos(turn(index)) * 41).toFixed(1)}%`,
    top: `${Math.round(height(index) - highest)}px`,
  };
}

/** Сколько карточек в ряду: у каждого пресета своя ширина под героев. */
const columns = computed(() => {
  const count = Math.max(1, props.heroes.length);
  if (props.page.preset === 'poster') return count <= 4 ? count : Math.min(4, Math.ceil(count / 2));
  if (props.page.preset === 'desk') return count <= 2 ? count : count === 4 ? 2 : 3;
  return count <= 4 ? 4 : Math.min(6, count);
});
</script>

<template>
  <div v-if="!isEmpty || isEditing" class="stp-part" :class="{ 'stp-part--empty': isEmpty }">
    <header v-if="id === 'title'" class="stp-title">
      <h2>{{ page.title }}</h2>
      <p v-if="session">{{ session }}</p>
    </header>

    <section v-else-if="id === 'story'" class="stp-story stp-text">
      <h3 v-if="page.story.heading">{{ page.story.heading }}</h3>
      <div :class="{ 'stp-drop': isBook }"><RichText :source="page.story.text" /></div>
      <p v-if="isEditing && !page.story.text.trim()">Рассказ пока пуст</p>
    </section>

    <section v-else-if="id === 'goals'" class="stp-goals">
      <h3>Цели</h3>
      <ul>
        <li v-for="(goal, index) in goals" :key="index" :class="{ 'stp-goals__done': goal.isDone }">
          {{ goal.text }}<span v-if="goal.isDone" class="stp-sr"> (выполнена)</span>
        </li>
      </ul>
      <p v-if="goals.length === 0">Целей пока нет</p>
    </section>

    <template v-else-if="id === 'letter'">
      <button
        v-if="isEnvelope"
        type="button"
        class="stp-envelope"
        @click="isEditing || emit('sheet', 'letter')"
      >
        <img :src="seal" alt="" draggable="false" />
        <span>Вам письмо</span>
      </button>
      <section v-else class="stp-letter stp-text" aria-label="Письмо">
        <RichText :source="page.letter" />
        <p v-if="isEmpty">Письмо пока пустое</p>
        <img :src="seal" alt="" draggable="false" />
      </section>
    </template>

    <section
      v-else-if="id === 'party'"
      class="stp-party"
      :style="{ '--stp-columns': columns }"
      :class="{ 'stp-party--many': heroes.length > 4, 'stp-party--rows': heroes.length > MAX_SEATS }"
    >
      <h3 v-if="page.partyTitle">{{ page.partyTitle }}</h3>
      <ul v-if="heroes.length > 0">
        <li
          v-for="(hero, index) in cards"
          :key="hero.id"
          :class="{ 'stp-party__away': hero.status === 'away' }"
          :style="hero.seat"
          :data-number="`Герой № ${index + 1}`"
        >
          <div>
            <img
              v-if="hero.portrait && getImage(hero.portrait)"
              :src="getImage(hero.portrait)"
              alt=""
              draggable="false"
              @error="emit('broken', getImage(hero.portrait))"
            />
            <span v-else class="stp-party__initial" aria-hidden="true">{{
              initialOf(hero.name)
            }}</span>
            <b>
              {{ hero.name }}
              <small v-if="hero.status" class="stp-status" :class="`stp-status--${hero.status}`">{{
                STATUS_NAMES[hero.status]
              }}</small>
            </b>
          </div>
        </li>
      </ul>
      <p v-else>Героев пока нет</p>
    </section>

    <button
      v-else-if="id === 'ready'"
      type="button"
      class="stp-button stp-ready"
      :aria-pressed="isReady"
      :aria-disabled="!canBeReady"
      :title="canBeReady || isEditing ? undefined : 'Отмечаются игроки'"
      @click="canBeReady && emit('ready')"
    >
      {{ page.ready || 'Я готов' }}{{ isReady ? ' ✓' : '' }}
    </button>

    <button
      v-else-if="id === 'chronicle'"
      type="button"
      class="stp-button"
      @click="isEditing || emit('sheet', 'chronicle')"
    >
      Хроника
    </button>

    <p v-else-if="id === 'wait'" class="stp-wait">{{ page.wait || 'Строка ожидания' }}</p>

    <template v-else-if="button">
      <a
        v-if="button.action === 'link' && !isEditing"
        class="stp-button"
        :href="button.target"
        target="_blank"
        rel="noopener noreferrer"
        >{{ buttonLabel(button) }}</a
      >
      <button
        v-else
        type="button"
        class="stp-button"
        @click="isEditing || emit('note', button.target)"
      >
        {{ buttonLabel(button) }}
      </button>
    </template>

    <template v-else-if="extra">
      <h3 v-if="extra.kind === 'heading'" class="stp-heading">
        {{ extra.text || (isEditing ? 'Заголовок' : '') }}
      </h3>
      <div v-else-if="extra.kind === 'text'" class="stp-text">
        <RichText :source="extra.text || (isEditing ? 'Текст' : '')" />
      </div>
      <figure v-else-if="extra.kind === 'image'" class="stp-image">
        <img
          v-if="getImage(extra.src)"
          :src="getImage(extra.src)"
          :alt="extra.caption"
          draggable="false"
          @error="emit('broken', getImage(extra.src))"
        />
        <div v-else class="stp-image__empty">Картинка не выбрана</div>
        <figcaption v-if="extra.caption">{{ extra.caption }}</figcaption>
      </figure>
      <hr v-else class="stp-divider" />
    </template>
  </div>
</template>

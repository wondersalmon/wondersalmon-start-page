<script setup lang="ts">
import {
  computed,
  type FunctionalComponent,
  h,
  onMounted,
  onUpdated,
  onUnmounted,
  reactive,
  ref,
  useTemplateRef,
} from 'vue';

import type { Status } from './crew';
import Flame from './Flame.vue';
import { CANVAS, type MeasuredPlace, sortForReading } from './layout';
import { isPart, listBlockIds, listPlaces, type Page } from './page';
import PartView from './PartView.vue';
import { renderRichText } from './richText';
import type { Hero } from './world';

/** Уже этой ширины поле не масштабируем: блоки встают друг под другом. */
const NARROW = 700;
/** Мельче текст уже не прочитать: так бывает на телефоне, который держат боком. */
const MIN_ZOOM = 0.5;

const props = defineProps<{
  page: Page;
  heroes: readonly Hero[];
  getStatus: (ownerIds: readonly string[]) => Status;
  resolve: (source: string) => string;
  /** Этот участник отметил, что готов. */
  isReady?: boolean;
  /** Мастер кнопку видит, но не нажимает: отмечаются игроки. */
  canBeReady?: boolean;
  /** Редактор: кнопки не работают, пустые блоки видны. */
  isEditing?: boolean;
  /** Выделенный в редакторе блок. */
  selectedId?: string | null;
}>();
const emit = defineEmits<{ note: [noteId: string]; ready: [] }>();

const RichText: FunctionalComponent<{ source: string }> = ({ source }) => renderRichText(source);
RichText.props = ['source'];

const scroll = useTemplateRef<HTMLElement>('scroll');
const canvas = useTemplateRef<HTMLElement>('canvas');
const zoom = ref(1);
const isNarrow = ref(false);
const sheet = ref<'letter' | 'chronicle' | null>(null);
let sheetOpener: HTMLElement | null = null;

/** Насколько можно уменьшить длинную страницу, чтобы она поместилась без прокрутки. */
const MAX_SHRINK = 0.7;

/** Высота содержимого в единицах поля. Ширина поля постоянна, поэтому хватает пропорций. */
function measureHeight(): number {
  const { width = 0, height = 0 } = canvas.value?.getBoundingClientRect() ?? {};
  return width > 0 ? Math.max(CANVAS.height, (height / width) * CANVAS.width) : CANVAS.height;
}

/** Обычный масштаб при прошлом расчёте: меняется только вместе с окном. */
let lastScale = 0;

/** Вписывает поле в место, которое оставили панели VTTG. */
function fit(): void {
  const element = scroll.value;
  if (!element) return;
  const style = getComputedStyle(element);
  const space = (...sides: string[]) => sides.reduce((sum, it) => sum + (parseFloat(it) || 0), 0);
  const width = element.offsetWidth - space(style.paddingLeft, style.paddingRight);
  const height = element.offsetHeight - space(style.paddingTop, style.paddingBottom);
  if (width <= 0 || height <= 0) return;
  const scale = Math.min(width / CANVAS.width, height / CANVAS.height);
  isNarrow.value = !props.isEditing && (width < NARROW || scale < MIN_ZOOM);
  const isResized = scale !== lastScale;
  lastScale = scale;
  if (isNarrow.value) {
    zoom.value = 1;
    return;
  }
  // Пока мастер двигает блоки, масштаб не меняется, иначе блок убежал бы из-под мыши.
  const isArranging = props.isEditing && places.value !== null;
  if (isArranging && !isResized) return;
  const whole = isArranging ? scale : Math.min(scale, height / measureHeight());
  // Игроку мельче MIN_ZOOM читать трудно, а мастеру предпросмотр нужен целиком.
  const readable = props.isEditing ? 0 : Math.min(scale, MIN_ZOOM);
  const next = Math.max(whole, scale * MAX_SHRINK, readable);
  // От масштаба чуть меняются переносы и высота. Без запаса страница могла бы дрожать.
  if (next < zoom.value - 0.0005 || next > zoom.value + 0.01) zoom.value = next;
}

let observer: ResizeObserver | undefined;
onMounted(() => {
  fit();
  observer = new ResizeObserver(fit);
  if (scroll.value) observer.observe(scroll.value);
  if (canvas.value) observer.observe(canvas.value);
});
onUnmounted(() => observer?.disconnect());

/** Низ самого нижнего блока. Блоки своей расстановки сами поле не растягивают. */
const bottom = ref(0);
function measureBottom(): void {
  const boxes = canvas.value?.querySelectorAll<HTMLElement>('.stp-box') ?? [];
  bottom.value = Math.max(0, ...[...boxes].map((box) => box.offsetTop + box.offsetHeight));
}
onMounted(measureBottom);
onUpdated(measureBottom);

/** Картинки, которые не открылись. */
const broken = reactive(new Set<string>());
function getImage(source: string): string {
  const url = props.resolve(source);
  return broken.has(url) ? '' : url;
}
const background = computed(() => getImage(props.page.background));

const ids = computed(() => listBlockIds(props.page));
const extraIds = computed(() => ids.value.filter((id) => !isPart(id)));
const places = computed(() => listPlaces(props.page));
const readingIds = computed(() => sortForReading(places.value ?? []).map(({ id }) => id));

/** Блоки страницы по порядку, без скрытых. */
const Parts: FunctionalComponent<{ of: readonly string[] }> = ({ of }) =>
  of
    .filter((id) => ids.value.includes(id))
    .map((id) =>
      h(PartView, {
        key: id,
        id,
        page: props.page,
        heroes: props.heroes,
        getStatus: props.getStatus,
        getImage,
        isReady: props.isReady ?? false,
        canBeReady: props.canBeReady ?? false,
        isEditing: props.isEditing ?? false,
        'data-part': id,
        class: { 'stp-part--selected': props.isEditing && props.selectedId === id },
        onBroken: (url: string) => void broken.add(url),
        onNote: (noteId: string) => emit('note', noteId),
        onReady: () => emit('ready'),
        onSheet: openSheet,
      }),
    );
Parts.props = ['of'];

const ACTIONS = ['ready', 'journal', 'chronicle', 'wait'];

function openSheet(name: 'letter' | 'chronicle'): void {
  sheetOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  sheet.value = name;
}
function closeSheet(): void {
  sheet.value = null;
  sheetOpener?.focus({ preventScroll: true });
}
const focusSheet = (vnode: { el: unknown }) => (vnode.el as HTMLElement).focus();

/** Где сейчас стоят блоки: с этого начинается своя расстановка. */
function measure(): MeasuredPlace[] {
  const element = canvas.value;
  if (!element) return [];
  const origin = element.getBoundingClientRect();
  const scale = origin.width / CANVAS.width || 1;
  return [...element.querySelectorAll<HTMLElement>('[data-part]')].map((part) => {
    const box = (part.closest('.stp-box') ?? part).getBoundingClientRect();
    return {
      id: part.dataset.part!,
      x: (box.left - origin.left) / scale,
      y: (box.top - origin.top) / scale,
      // Запас на округление: без него последнее слово уходит на новую строку.
      width: Math.ceil(box.width / scale) + 1,
      height: Math.ceil(box.height / scale),
    };
  });
}

defineExpose({
  measure,
  scrollToBlock(id: string): void {
    const boxes = canvas.value?.querySelectorAll<HTMLElement>('[data-box]');
    const target = boxes && Array.from(boxes).find((box) => box.dataset.box === id);
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },
  /** Сколько пикселей экрана в одном пикселе поля. */
  getScale: () => (canvas.value?.getBoundingClientRect().width ?? CANVAS.width) / CANVAS.width || 1,
});
</script>

<template>
  <div
    class="stp-page"
    :class="[`stp-page--${page.preset}`, { 'stp-page--narrow': isNarrow }]"
    :style="{ '--stp-accent': page.accent }"
  >
    <img
      v-if="background"
      class="stp-page__background"
      :src="background"
      alt=""
      draggable="false"
      @error="broken.add(background)"
    />
    <div class="stp-page__tone" />
    <div class="stp-page__dim" :style="{ opacity: page.dim / 100 }" />

    <div ref="scroll" class="stp-page__scroll" :inert="sheet !== null">
      <div
        ref="canvas"
        class="stp-canvas"
        :style="{ zoom, minHeight: bottom > CANVAS.height ? `${bottom}px` : undefined }"
        @load.capture="measureBottom"
      >
        <Flame v-if="page.preset === 'campfire' && !isNarrow" />
        <div v-if="places && isNarrow" class="stp-flow"><Parts :of="readingIds" /></div>
        <template v-else-if="places">
          <div v-if="page.preset === 'book'" class="stp-spread stp-spread--bare">
            <div class="stp-leaf">
              <img v-if="background" class="stp-leaf__picture" :src="background" alt="" draggable="false" />
            </div>
          </div>
          <div
            v-for="place in places"
            :key="place.id"
            class="stp-box"
            :data-box="place.id"
            :style="{ left: `${place.x}px`, top: `${place.y}px`, width: `${place.width}px` }"
          >
            <Parts :of="[place.id]" />
            <i v-if="isEditing && selectedId === place.id" class="stp-grip" title="Ширина" />
          </div>
        </template>

        <div v-else-if="page.preset === 'poster'" class="stp-poster">
          <div class="stp-poster__side">
            <Parts :of="['title', 'story', ...extraIds]" />
            <div class="stp-actions"><Parts :of="ACTIONS" /></div>
          </div>
          <div class="stp-poster__cast"><Parts :of="['letter', 'goals', 'party']" /></div>
        </div>

        <div v-else-if="page.preset === 'desk'" class="stp-desk">
          <Parts :of="['title']" />
          <div class="stp-desk__papers"><Parts :of="['story', 'goals', ...extraIds]" /></div>
          <div class="stp-desk__papers"><Parts :of="['party', 'letter']" /></div>
          <div class="stp-actions"><Parts :of="ACTIONS" /></div>
        </div>

        <div v-else-if="page.preset === 'book'" class="stp-spread">
          <div class="stp-leaf">
            <img v-if="background" class="stp-leaf__picture" :src="background" alt="" draggable="false" />
            <Parts :of="['title', 'story', ...extraIds]" />
          </div>
          <div class="stp-leaf">
            <Parts :of="['letter', 'goals', 'party']" />
            <div class="stp-actions"><Parts :of="ACTIONS" /></div>
          </div>
        </div>

        <div v-else-if="page.preset === 'campfire'" class="stp-camp">
          <div class="stp-camp__side"><Parts :of="['title', 'story', ...extraIds]" /></div>
          <div class="stp-camp__hub">
            <Parts :of="['party']" />
            <div class="stp-actions"><Parts :of="ACTIONS" /></div>
          </div>
          <div class="stp-camp__side"><Parts :of="['goals', 'letter']" /></div>
        </div>

        <div v-else class="stp-column">
          <Parts :of="['title', 'story', 'goals', ...extraIds, 'letter', 'party']" />
          <div class="stp-actions"><Parts :of="ACTIONS" /></div>
        </div>
      </div>
    </div>

    <div v-if="sheet" class="stp-veil" @click.self="closeSheet" @keydown.esc.stop="closeSheet">
      <section
        class="stp-sheet"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        :aria-label="sheet === 'letter' ? 'Письмо' : 'Хроника'"
        @vue:mounted="focusSheet"
      >
        <button type="button" class="stp-sheet__close" aria-label="Закрыть лист" @click="closeSheet">
          ✕
        </button>
        <div v-if="sheet === 'letter'" class="stp-sheet__letter stp-text">
          <RichText :source="page.letter" />
        </div>
        <template v-else>
          <h2>Хроника</h2>
          <article v-for="(entry, index) in page.chronicle" :key="index" class="stp-text">
            <h3>{{ entry.title }}</h3>
            <RichText :source="entry.text" />
          </article>
        </template>
      </section>
    </div>
  </div>
</template>

<style src="./page.css"></style>

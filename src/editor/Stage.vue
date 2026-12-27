<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useTemplateRef } from 'vue';

import { CANVAS, DEFAULT_BLOCK_HEIGHT, fitPlace, type Place, placeBelow } from '../layout';
import { listPlaces, type Page, putPlace } from '../page';
import PageView from '../PageView.vue';
import type { Status } from '../crew';
import type { Hero } from '../world';

const props = defineProps<{
  heroes: readonly Hero[];
  getStatus: (ownerIds: readonly string[]) => Status;
  resolve: (source: string) => string;
}>();
/** Черновик: правим его на месте, сохраняет редактор. */
const page = defineModel<Page>({ required: true });
/** Выделенный блок. */
const selectedId = defineModel<string | null>('selected', { required: true });

const STEP = 10;
/** Меньший сдвиг — это щелчок, а не перенос. */
const THRESHOLD = 4;
/** На таком расстоянии блок притягивается к середине поля. */
const MAGNET = 12;

const view = useTemplateRef<InstanceType<typeof PageView>>('view');
const stage = useTemplateRef<HTMLElement>('stage');
const isCentered = ref(false);
const place = computed(() => listPlaces(page.value)?.find(({ id }) => id === selectedId.value));

const snap = (value: number): number => Math.round(value / STEP) * STEP;

/** Начинает свою расстановку с тех мест, где блоки стоят в пресете. */
function ensureLayout(): void {
  if (page.value.layouts[page.value.preset] || !view.value) return;
  page.value.layouts[page.value.preset] = view.value.measure().map(fitPlace);
}

const findPlace = (id: string): Place | undefined =>
  listPlaces(page.value)?.find((it) => it.id === id);

async function placeNew(id: string): Promise<void> {
  const draft = page.value;
  const { preset } = draft;
  if (!draft.layouts[preset]) return;
  await nextTick();
  if (page.value !== draft || draft.preset !== preset || !view.value || !findPlace(id)) return;

  const heights = new Map(view.value.measure().map((block) => [block.id, block.height]));
  const blocks = (listPlaces(draft) ?? [])
    .filter((block) => block.id !== id)
    .map((block) => ({ ...block, height: heights.get(block.id) || DEFAULT_BLOCK_HEIGHT }));
  putPlace(draft, placeBelow(id, blocks, heights.get(id) || DEFAULT_BLOCK_HEIGHT));
  await nextTick();
  view.value?.scrollToBlock(id);
}

defineExpose({ placeNew });

let stopDrag = (): void => {};
onUnmounted(() => stopDrag());

function press(event: PointerEvent): void {
  if (event.button !== 0 || !(event.target instanceof Element)) return;
  const { target } = event;
  const id = target.closest<HTMLElement>('[data-part], [data-box]')?.dataset;
  const pressedId = id?.part ?? id?.box ?? null;
  // Кнопки страницы здесь не работают, фокус нужен полю: по нему ходят стрелками.
  event.preventDefault();
  stage.value?.focus({ preventScroll: true });
  selectedId.value = pressedId;
  if (!pressedId) return;

  stopDrag();
  const isResize = target.classList.contains('stp-grip');
  const scale = view.value?.getScale() ?? 1;
  let origin: Place | undefined;

  function move({ pointerId, clientX, clientY }: PointerEvent): void {
    if (pointerId !== event.pointerId) return;
    const dx = clientX - event.clientX;
    const dy = clientY - event.clientY;
    if (!origin) {
      if (Math.hypot(dx, dy) < THRESHOLD) return;
      ensureLayout();
      origin = findPlace(pressedId!);
      if (!origin) return;
    }
    if (isResize) {
      putPlace(page.value, { ...origin, width: snap(origin.width + dx / scale) });
      return;
    }
    const centered = (CANVAS.width - origin.width) / 2;
    const x = origin.x + dx / scale;
    isCentered.value = Math.abs(x - centered) < MAGNET;
    putPlace(page.value, {
      ...origin,
      x: isCentered.value ? centered : snap(x),
      y: snap(origin.y + dy / scale),
    });
  }

  const stop = (): void => {
    isCentered.value = false;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    stopDrag = () => {};
  };
  // На окне, а не на блоке: блок при переносе встаёт в конец списка, и захват указателя пропал бы.
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  stopDrag = stop;
}

const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};

function nudge(event: KeyboardEvent): void {
  const shift = ARROWS[event.key];
  if (!shift || !selectedId.value) return;
  event.preventDefault();
  // Иначе стрелка заодно подвинет фишку на столе.
  event.stopPropagation();
  ensureLayout();
  const current = findPlace(selectedId.value);
  if (current) {
    putPlace(page.value, { ...current, x: current.x + shift[0], y: current.y + shift[1] });
  }
}

function setNumber(key: 'x' | 'y' | 'width', input: HTMLInputElement): void {
  const value = Number(input.value);
  if (place.value && input.value && Number.isFinite(value)) {
    putPlace(page.value, { ...place.value, [key]: value });
  }
  // Число могло не подойти или упереться в край.
  input.value = String(place.value?.[key] ?? '');
}
</script>

<template>
  <div
    ref="stage"
    class="stp-stage"
    tabindex="0"
    role="group"
    aria-label="Поле страницы. Стрелки двигают выделенный блок"
    @pointerdown="press"
    @click.capture.prevent
    @keydown="nudge"
  >
    <PageView
      ref="view"
      :page="page"
      :heroes="heroes"
      :get-status="getStatus"
      :resolve="resolve"
      :selected-id="selectedId"
      is-editing
    />
    <i v-if="isCentered" class="stp-stage__middle" />
  </div>
  <div class="stp-bar">
    <template v-if="place">
      <label
        v-for="(name, key) in { x: 'Слева', y: 'Сверху', width: 'Ширина' }"
        :key="key"
        class="stp-number"
      >
        {{ name }}
        <input
          type="number"
          step="10"
          :value="place[key]"
          @change="setNumber(key, $event.target as HTMLInputElement)"
        />
      </label>
    </template>
    <span v-else class="stp-bar__label">
      Блоки можно перетаскивать. На телефоне они встанут друг под другом.
    </span>
    <button
      v-if="page.layouts[page.preset]"
      type="button"
      class="stp-action"
      @click="delete page.layouts[page.preset]"
    >
      Вернуть расстановку пресета
    </button>
  </div>
</template>

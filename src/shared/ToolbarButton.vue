<script setup lang="ts">
defineProps<{
  label: string;
  /** Контуры значка 24×24. */
  paths: readonly string[];
  isActive?: boolean;
  /** Нажать можно, но делать пока нечего. */
  isMuted?: boolean;
  /** Число в углу. Ноль не показываем. */
  count?: number;
  onPress: () => void;
}>();
</script>

<template>
  <button
    type="button"
    class="qol-tool"
    :class="{ 'qol-tool--active': isActive, 'qol-tool--muted': isMuted }"
    :title="label"
    :aria-label="label"
    @click="onPress"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path v-for="path in paths" :key="path" :d="path" />
    </svg>
    <span v-if="count" class="qol-tool__count" aria-hidden="true">{{ count }}</span>
  </button>
</template>

<style>
.qol-tool {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  color: inherit;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 8px;
}

.qol-tool:hover {
  background: rgb(128 128 128 / 25%);
}

.qol-tool--active {
  color: var(--ui-primary, #3b82f6);
}

.qol-tool--muted {
  opacity: 0.45;
}

.qol-tool__count {
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 16px;
  padding: 0 4px;
  font-size: 11px;
  font-weight: 700;
  line-height: 16px;
  color: #fff;
  text-align: center;
  background-color: #dc2626;
  border-radius: 999px;
}

.qol-tool:focus-visible {
  outline: 2px solid currentcolor;
  outline-offset: -2px;
}

.qol-tool svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentcolor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>

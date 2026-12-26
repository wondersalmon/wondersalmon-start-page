<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
  label: string;
  /** Загружает файл и сам записывает путь: поле могут закрыть раньше, чем придёт ответ. */
  upload: (file: File) => Promise<void>;
}>();
const source = defineModel<string>({ required: true });
const isUploading = ref(false);

async function pick(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;

  isUploading.value = true;
  await props.upload(file);
  isUploading.value = false;
  input.value = '';
}
</script>

<template>
  <div class="stp-field">
    <label>
      <span>{{ label }}</span>
      <input v-model.trim="source" type="text" placeholder="Файл мира или https://…" />
    </label>
    <label class="stp-upload" :class="{ 'stp-upload--busy': isUploading }">
      {{ isUploading ? 'Загружаем…' : 'Загрузить файл' }}
      <input
        type="file"
        accept="image/*"
        :disabled="isUploading"
        @change="pick($event.target as HTMLInputElement)"
      />
    </label>
  </div>
</template>

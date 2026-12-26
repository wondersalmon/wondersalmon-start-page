<script setup lang="ts">
import { ref } from 'vue';

const {
  accept = 'image/*',
  label,
  upload,
} = defineProps<{
  label: string;
  /** Какие файлы предложит браузер. */
  accept?: string;
  /** Загружает файл и сам записывает путь: поле могут закрыть раньше, чем придёт ответ. */
  upload: (file: File) => Promise<void>;
}>();
const source = defineModel<string>({ required: true });
const isUploading = ref(false);

async function pick(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;

  isUploading.value = true;
  await upload(file);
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
        :accept="accept"
        :disabled="isUploading"
        @change="pick($event.target as HTMLInputElement)"
      />
    </label>
  </div>
</template>

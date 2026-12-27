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
let selection = 0;

async function pick(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;

  input.value = '';
  const current = ++selection;
  isUploading.value = true;
  try {
    await upload(file);
  } finally {
    if (current === selection) isUploading.value = false;
  }
}
</script>

<template>
  <div class="stp-field">
    <label>
      <span>{{ label }}</span>
      <input v-model.trim="source" type="text" placeholder="Файл мира или https://…" />
    </label>
    <label class="stp-upload" :class="{ 'stp-upload--busy': isUploading }">
      {{ isUploading ? 'Загружаем… Выбрать другой' : 'Загрузить файл' }}
      <input
        type="file"
        :accept="accept"
        @change="pick($event.target as HTMLInputElement)"
      />
    </label>
  </div>
</template>

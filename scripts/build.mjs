// Собирает модуль в dist/<id>/ и упаковывает его в dist/<id>.zip.
import { existsSync } from 'node:fs';
import { copyFile, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import vue from '@vitejs/plugin-vue';
import { zipSync } from 'fflate';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const { id, version, client } = JSON.parse(await readFile(join(root, 'module.json'), 'utf8'));
const output = join(dist, id);

// Время в архиве постоянное: одинаковый код даёт одинаковый архив.
// fflate пишет местное время, поэтому не UTC.
const ARCHIVE_TIME = new Date(2000, 0, 1);

await rm(dist, { recursive: true, force: true });

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: output,
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: join(root, 'src', 'main.ts'),
      name: `vttg_${id.replaceAll('-', '_')}`,
      // VTTG загружает client.js обычным <script>, а Vue отдаёт глобалом.
      formats: ['iife'],
      fileName: () => 'client.js',
      cssFileName: 'styles',
    },
    rollupOptions: {
      external: ['vue'],
      output: { globals: { vue: 'Vue' } },
    },
  },
});

await copyFile(join(root, 'module.json'), join(output, 'module.json'));

const declared = [client.entry, ...(client.styles ?? [])];
const missing = declared.filter((file) => !existsSync(join(output, file)));
if (missing.length > 0) {
  throw new Error(`В module.json указаны файлы, которых нет в сборке: ${missing.join(', ')}`);
}
if (existsSync(join(output, 'styles.css')) && !declared.includes('styles.css')) {
  throw new Error('В сборке есть styles.css, добавьте его в client.styles');
}

const files = {};
const entries = await readdir(output, { recursive: true, withFileTypes: true });
const paths = entries
  .filter((entry) => entry.isFile())
  .map((entry) => relative(output, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
for (const path of paths) files[`${id}/${path}`] = await readFile(join(output, path));
await writeFile(join(dist, `${id}.zip`), zipSync(files, { mtime: ARCHIVE_TIME }));

console.log(`${id} ${version} → dist/${id}.zip`);

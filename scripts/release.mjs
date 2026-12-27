// Выпуск версии.
//   npm run release -- 0.2.0             готовит коммит и метку, ничего не отправляет
//   node scripts/release.mjs check v0.2.0   сверяет метку с файлами и пишет dist/notes.md (для CI)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { closeUnreleased, compareVersions, findProblems, notesFor, VERSION } from './changelog.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const read = (path) => readFile(path, 'utf8');
const readJson = async (path) => JSON.parse(await read(path));
const fail = (message) => {
  throw new Error(message);
};

const downloadOf = ({ id, download }, version) =>
  `${download.slice(0, download.indexOf('/releases/'))}/releases/download/v${version}/${id}.zip`;

/** Сегодня по местному времени, вида 2026-01-31. */
function today() {
  const now = new Date();
  const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  return parts.map((it) => String(it).padStart(2, '0')).join('-');
}

/** Меняет одно строковое поле, не трогая остальной текст файла. */
function setField(text, key, from, to) {
  const [before, after] = [from, to].map((value) => `"${key}": ${JSON.stringify(value)}`);
  if (!text.includes(before)) fail(`Не нашли в файле ${before}`);
  return text.replace(before, () => after);
}

async function prepare(version) {
  if (!VERSION.test(version ?? '')) fail('Укажите версию вида 1.2.3: npm run release -- 0.2.0');
  if (git('branch', '--show-current') !== 'main') fail('Выпускать можно только из ветки main');
  if (git('status', '--porcelain')) fail('Есть незакоммиченные изменения');
  git('fetch', '--quiet', '--tags', 'origin');
  if (git('rev-list', '--count', 'HEAD..origin/main') !== '0') fail('В origin/main есть новые коммиты: git pull');
  if (git('tag', '--list', `v${version}`)) fail(`Метка v${version} уже есть`);

  const manifest = await readJson('module.json');
  // Самый первый выпуск идёт с той версией, что уже записана в файлах.
  const isFirst = !git('tag', '--list', 'v*');
  const order = compareVersions(version, manifest.version);
  if (order < 0 || (order === 0 && !isFirst)) fail(`Версия должна быть больше ${manifest.version}`);

  const changelog = closeUnreleased(await read('CHANGELOG.md'), version, today());
  const problems = findProblems(changelog);
  if (problems.length > 0) fail(problems.join('\n'));

  const changed = ['CHANGELOG.md', 'module.json', 'package.json', 'package-lock.json'];
  try {
    await writeFile('CHANGELOG.md', changelog);
    let text = setField(await read('module.json'), 'version', manifest.version, version);
    text = setField(text, 'download', manifest.download, downloadOf(manifest, version));
    await writeFile('module.json', text);
    for (const path of ['package.json', 'package-lock.json']) {
      const data = await readJson(path);
      data.version = version;
      if (data.packages) data.packages[''].version = version;
      await writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
    }
    const { status } = spawnSync('npm run check', { shell: true, stdio: 'inherit' });
    if (status !== 0) fail('Проверка не прошла');
    git('add', '--', ...changed);
    git('commit', '--quiet', '--allow-empty', '-m', `Выпустить ${version}`);
  } catch (cause) {
    git('restore', '--staged', '--worktree', '--', ...changed);
    throw new Error(`${cause.message}\nФайлы возвращены как были.`, { cause });
  }
  git('tag', '-a', `v${version}`, '-m', `${manifest.name} ${version}`);
  console.log(`\nГотово: коммит и метка v${version}. Проверьте dist/${manifest.id}.zip в мире и отправьте метку:`);
  console.log(`  git push origin v${version}`);
  console.log('Релиз и ветку main опубликует CI.');
}

async function check(tag) {
  const version = tag?.replace(/^v/, '');
  if (!VERSION.test(version ?? '') || tag !== `v${version}`) fail(`Метка «${tag}» не вида v1.2.3`);
  const manifest = await readJson('module.json');
  if (manifest.version !== version) fail(`В module.json версия ${manifest.version}, а метка ${tag}`);
  if (manifest.download !== downloadOf(manifest, version)) fail('Ссылка download ведёт не на этот релиз');
  if ((await readJson('package.json')).version !== version) fail('В package.json другая версия');
  const notes = notesFor(await read('CHANGELOG.md'), version);
  await mkdir('dist', { recursive: true });
  await writeFile('dist/notes.md', notes);
  console.log(`${tag}: версия, ссылка и описание на месте`);
}

const [command, tag] = process.argv.slice(2);
try {
  await (command === 'check' ? check(tag) : prepare(command));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

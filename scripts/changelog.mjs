// Разбор и проверка CHANGELOG.md. Правила — в CONTRIBUTING.md.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const UNRELEASED = 'Не выпущено';
/** Разделы Keep a Changelog: их же проверяет vttg-dev publish-check. */
export const GROUPS = [
  'Добавлено',
  'Изменено',
  'Устарело',
  'Удалено',
  'Исправлено',
  'Безопасность',
];
export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Заголовок выпущенной версии: `1.2.3 — 2026-01-31`. `null` — он написан иначе. */
function readVersion(title) {
  const [version, date, ...rest] = title.split(' — ');
  if (!VERSION.test(version) || rest.length > 0) return null;
  // Date сдвинул бы 31 февраля на март, поэтому сверяем с исходным текстом.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? new Date(`${date}T00:00:00Z`) : null;
  const isReal = day && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
  return isReal ? { version, date } : null;
}

/** Меньше нуля, если `a` старше `b`. */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((it) => it.split('.').map(Number));
  const index = left.findIndex((part, i) => part !== right[i]);
  return index < 0 ? 0 : left[index] - right[index];
}

/** Разделы файла сверху вниз: заголовок и текст под ним. */
export function readSections(text) {
  return text
    .replaceAll('\r\n', '\n')
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const end = part.indexOf('\n');
      return end < 0
        ? { title: part.trim(), body: '' }
        : { title: part.slice(0, end).trim(), body: part.slice(end).trim() };
    });
}

function findSectionProblems({ title, body }) {
  const problems = [];
  const groups = [];
  let items = 0;
  const closeGroup = () => {
    if (groups.length > 0 && items === 0)
      problems.push(`«${title}»: в «${groups.at(-1)}» нет пунктов`);
  };
  for (const line of body.split('\n')) {
    if (line.trim() === '') continue;
    if (line.startsWith('### ')) {
      closeGroup();
      const name = line.slice(4).trim();
      if (!GROUPS.includes(name)) problems.push(`«${title}»: неизвестный раздел «${name}»`);
      else if (groups.some((it) => GROUPS.indexOf(it) >= GROUPS.indexOf(name))) {
        problems.push(`«${title}»: раздел «${name}» повторяется или стоит не по порядку`);
      }
      groups.push(name);
      items = 0;
    } else if (groups.length === 0) {
      problems.push(`«${title}»: текст вне раздела: ${line}`);
    } else if (/^- \*\*[^*]+:\*\* \S.*[.!?)]$/.test(line)) items += 1;
    else problems.push(`«${title}»: пункт не в виде «- **Название:** Текст.»: ${line}`);
  }
  closeGroup();
  return problems;
}

/** Всё, что в файле не по правилам. */
export function findProblems(text) {
  const sections = readSections(text);
  const problems = sections.flatMap(findSectionProblems);
  if (!text.startsWith('# Список изменений\n') && !text.startsWith('# Список изменений\r\n')) {
    problems.push('Первая строка должна быть «# Список изменений»');
  }
  const [first, ...rest] = sections;
  if (first?.title !== UNRELEASED) problems.push(`Первым должен идти раздел «${UNRELEASED}»`);
  const versions = first?.title === UNRELEASED ? rest : sections;
  versions.forEach(({ title, body }, index) => {
    const current = readVersion(title);
    if (!current) problems.push(`«${title}» — не версия с датой вида «1.2.3 — 2026-01-31»`);
    else if (!body) problems.push(`«${title}»: пустой раздел`);
    const newer = index > 0 ? readVersion(versions[index - 1].title) : null;
    if (newer && current && compareVersions(newer.version, current.version) <= 0) {
      problems.push(`«${title}» должна стоять выше «${newer.version}»`);
    }
  });
  return problems;
}

/** Описание релиза: текст раздела этой версии. */
export function notesFor(text, version) {
  const section = readSections(text).find(({ title }) => readVersion(title)?.version === version);
  if (!section?.body) throw new Error(`В CHANGELOG.md нет описания версии ${version}`);
  return `${section.body}\n`;
}

/** Превращает «Не выпущено» в раздел версии с датой `2026-01-31` и оставляет над ним пустой. */
export function closeUnreleased(text, version, date) {
  const [first] = readSections(text);
  if (first?.title !== UNRELEASED || !first.body) {
    throw new Error(`В разделе «${UNRELEASED}» нет ни одного пункта: выпускать нечего`);
  }
  return text.replace(/^## .*$/m, () => `## ${UNRELEASED}\n\n## ${version} — ${date}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = findProblems(
    await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8'),
  );
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
  else console.log('CHANGELOG.md: всё по правилам');
}

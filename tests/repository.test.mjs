import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { closeUnreleased, compareVersions, findProblems, notesFor } from '../scripts/changelog.mjs';
import { findEmails, hide } from '../scripts/emails.mjs';

const changelog = (...parts) => `# Список изменений\n\n${parts.join('\n\n')}\n`;
const FIX = '### Исправлено\n\n- **Титр:** Не мигает.';
const NEW = '### Добавлено\n\n- **Жребий:** Выбирает случайного.';

describe('список изменений', () => {
  it('принимает файл по правилам, пустое «Не выпущено» тоже', () => {
    expect(findProblems(changelog('## Не выпущено', `## 0.10.0 — 2026-01-31\n\n${NEW}\n\n${FIX}`, `## 0.9.0 — 2026-01-31\n\n${FIX}`))).toEqual([]);
    expect(findProblems(changelog('## Не выпущено').replaceAll('\n', '\r\n'))).toEqual([]);
  });

  it.each([
    ['нет «Не выпущено»', changelog(`## 0.1.0 — 2026-01-31\n\n${FIX}`), 'Первым должен идти'],
    ['чужая группа', changelog('## Не выпущено\n\n### Разное\n\n- **Титр:** Да.'), 'неизвестный раздел'],
    ['группы не по порядку', changelog(`## Не выпущено\n\n${FIX}\n\n${NEW}`), 'не по порядку'],
    ['пустая группа', changelog(`## Не выпущено\n\n### Добавлено\n\n${FIX}`), 'нет пунктов'],
    ['пустая последняя группа', changelog('## Не выпущено\n\n### Добавлено'), 'нет пунктов'],
    ['пункт без названия', changelog('## Не выпущено\n\n### Добавлено\n\n- Просто текст.'), 'не в виде'],
    ['текст вне группы', changelog('## Не выпущено\n\nПривет.'), 'вне раздела'],
    ['версии не по порядку', changelog('## Не выпущено', `## 0.9.0 — 2026-01-31\n\n${FIX}`, `## 0.10.0 — 2026-01-31\n\n${FIX}`), 'выше'],
    ['пустая версия', changelog('## Не выпущено', '## 0.1.0 — 2026-01-31'), 'пустой раздел'],
    ['не версия', changelog('## Не выпущено', `## Бета\n\n${FIX}`), 'не версия'],
    ['версия без даты', changelog('## Не выпущено', `## 0.1.0\n\n${FIX}`), 'не версия с датой'],
    ['несуществующая дата', changelog('## Не выпущено', `## 0.1.0 — 2026-02-31\n\n${FIX}`), 'не версия с датой'],
  ])('находит ошибку: %s', (_name, text, expected) => {
    expect(findProblems(text).join('\n')).toContain(expected);
  });

  it('выпуск превращает «Не выпущено» в версию, а её текст — в описание', () => {
    const text = closeUnreleased(changelog(`## Не выпущено\n\n${NEW}`, `## 0.1.0 — 2026-01-31\n\n${FIX}`), '0.2.0', '2026-02-28');
    expect(text).toContain('## 0.2.0 — 2026-02-28\n');
    expect(findProblems(text)).toEqual([]);
    expect(notesFor(text, '0.2.0')).toBe(`${NEW}\n`);
    expect(notesFor(text, '0.1.0')).toBe(`${FIX}\n`);
    expect(() => closeUnreleased(text, '0.3.0', '2026-03-01')).toThrow('выпускать нечего');
    expect(() => notesFor(text, '0.3.0')).toThrow('нет описания');
  });

  it('сравнивает версии по числам', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('поиск почты', () => {
  const real = ['some.body', 'mail.test'].join('@');

  it('находит настоящий адрес и не печатает его целиком', () => {
    expect(findEmails(`Автор <${real}>`)).toEqual([real]);
    expect(hide(real)).toBe('s…@…');
  });

  it('пропускает скрытые адреса и версии пакетов', () => {
    const text = '1+a@users.noreply.github.com noreply@anthropic.com support@github.com git@github.com vue@3.5.48 actions/checkout@3d3c42e';
    expect(findEmails(text)).toEqual([]);
  });
});

describe('отмена локального выпуска', () => {
  const guard = 'git diff --cached --quiet';
  const reset = 'git reset --keep HEAD~1';
  const script = `${guard}
if ($LASTEXITCODE -eq 0) {
    ${reset}
} else {
    throw 'Проверка индекса не прошла. Сброс остановлен.'
}`;

  it.each(['индекс', 'рабочая копия'])('сохраняет изменения (%s)', (where) => {
    const instructions = readFileSync(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8');
    expect(instructions.replaceAll('\r\n', '\n')).toContain(script);

    const temp = resolve(tmpdir());
    const repo = mkdtempSync(join(temp, 'start-page-rollback-'));
    const git = (...args) => execFileSync('git', [
      '-c', 'user.name=Test',
      '-c', 'user.email=test@example.com',
      '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=.git/hooks',
      ...args,
    ], { cwd: repo, encoding: 'utf8' }).trim();
    const version = join(repo, 'version');
    const draft = join(repo, 'draft');
    try {
      git('init', '--quiet');
      writeFileSync(version, '0.1.0');
      writeFileSync(draft, 'исходный текст');
      git('add', 'version', 'draft');
      git('commit', '--quiet', '-m', 'base');
      writeFileSync(version, '0.1.1');
      git('commit', '--quiet', '-am', 'release');
      const release = git('rev-parse', 'HEAD');
      writeFileSync(draft, 'моя правка');
      if (where === 'индекс') {
        git('add', 'draft');
        writeFileSync(draft, 'исходный текст');
      }
      git('status', '--porcelain');

      const shell = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
      const options = { cwd: repo, encoding: 'utf8' };
      const powershell = spawnSync(shell, [
        '-NoProfile', '-NonInteractive', '-Command', `${script}\nexit $LASTEXITCODE`,
      ], options);
      // Без PowerShell проверяем те же Git-операции, а выше сверяем условие в инструкции.
      const rollback = powershell.error?.code === 'ENOENT'
        ? spawnSync(`${guard} && ${reset}`, { ...options, shell: true })
        : powershell;
      if (where === 'индекс') {
        expect(rollback.status).toBe(1);
        expect(git('rev-parse', 'HEAD')).toBe(release);
        expect(git('show', ':draft')).toBe('моя правка');
        expect(readFileSync(draft, 'utf8')).toBe('исходный текст');
      } else {
        expect(rollback.status, rollback.stderr).toBe(0);
        expect(readFileSync(version, 'utf8')).toBe('0.1.0');
        expect(readFileSync(draft, 'utf8')).toBe('моя правка');
      }
    } finally {
      const target = resolve(repo);
      if (dirname(target) === temp && basename(target).startsWith('start-page-rollback-')) {
        rmSync(target, { recursive: true, force: true });
      }
    }
  });
});

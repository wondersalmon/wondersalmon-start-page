import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PART_NAMES } from '../src/page';

interface Manifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  download: string;
  manifest: string;
  apiVersion?: number;
  compatibleSystems?: string[];
  settings?: Array<{
    key: string;
    label: string;
    type: string;
    scope?: string;
    playerReadable?: boolean;
  }>;
}

const readText = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const manifest = JSON.parse(readText('module.json')) as Manifest;

// Правила реестра: https://github.com/TTG-Club/vttg-module-registry
describe('module.json', () => {
  it('проходит проверки реестра', () => {
    expect(manifest.id).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
    expect(manifest.name.length).toBeGreaterThan(0);
    expect(manifest.name.length).toBeLessThanOrEqual(150);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/);
    expect(manifest.description).toBeTruthy();
  });

  it('архив и манифест лежат в одном репозитории', () => {
    const repository = (url: string) => new URL(url).pathname.split('/').slice(1, 3).join('/');
    expect(repository(manifest.download)).toBe(repository(manifest.manifest));
    expect(manifest.manifest.endsWith(`/main/module.json`)).toBe(true);
  });

  it('ссылка на архив ведёт на релиз этой же версии', () => {
    const { id, version, download } = manifest;
    expect(download.endsWith(`/releases/download/v${version}/${id}.zip`)).toBe(true);
  });

  it('id одинаков в манифесте и коде', () => {
    expect(readText('src/main.ts')).toContain(`VTTModules.register('${manifest.id}'`);
  });

  it('использует API версии 2 и не привязан к системе', () => {
    expect(manifest.apiVersion).toBe(2);
    expect(manifest.compatibleSystems ?? []).toEqual([]);
  });
});

it('игроки читают служебные настройки с показанной страницей и её правкой', () => {
  expect(manifest.settings).toMatchObject([
    { key: 'published', type: 'string', scope: 'world', playerReadable: true },
    { key: 'publishedUpdate', type: 'string', scope: 'world', playerReadable: true },
    { key: 'publishedDeparture', type: 'string', scope: 'world', playerReadable: true },
  ]);
});

it('каждая часть страницы описана в docs/features.md под своим названием', () => {
  const headings = [...readText('docs/features.md').matchAll(/^### (.+)$/gm)].map((it) => it[1]);
  expect(headings).toEqual(Object.values(PART_NAMES));
});

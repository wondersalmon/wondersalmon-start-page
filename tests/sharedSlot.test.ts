// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';

import { addToToolbar } from '../src/shared/toolbar';
import { createApi } from './fakeApi';

const SLOT = 'toolbar:buttons';
const button = (text: string) => ({ render: () => h('button', text) });

const stops: Array<() => void> = [];
afterEach(() => stops.splice(0).forEach((stop) => stop()));

function add(moduleId: string, order: number, component = button(moduleId)) {
  const fake = createApi({}, { moduleId });
  const stop = addToToolbar(fake.api, { id: 'button', order, component });
  stops.push(stop);
  return { ...fake, stop };
}

describe('общее место в левой панели', () => {
  it('занимает один модуль, а рисует кнопки всех по порядку', async () => {
    const second = add('second', 20);
    const wrapper = mount(second.slots.get(SLOT)!);
    expect(wrapper.text()).toBe('second');
    const first = add('first', 10);
    expect(first.slots.size).toBe(0);
    await nextTick();
    expect(wrapper.findAll('button').map((it) => it.text())).toEqual(['first', 'second']);
    first.stop();
    await nextTick();
    expect(wrapper.text()).toBe('second');
    wrapper.unmount();
  });

  it('когда занявший модуль уходит, место подхватывает другой', () => {
    const [first, second] = [add('first', 10), add('second', 20)];
    first.stop();
    first.stop();
    expect([first.slots.size, second.slots.size]).toEqual([0, 1]);
    expect(mount(second.slots.get(SLOT)!).text()).toBe('second');
    second.stop();
    expect(second.slots.size).toBe(0);
  });

  it('сбой одной кнопки не прячет остальные', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = {
      render() {
        throw new Error('Сбой');
      },
    };
    const first = add('first', 10, broken);
    add('second', 20);
    expect(mount(first.slots.get(SLOT)!).text()).toBe('second');
    vi.restoreAllMocks();
  });
});

import { createId, type Page } from './page';

const createPage = (fields: Partial<Page>): Page => ({
  id: createId(),
  title: 'Новая страница',
  subtitle: '',
  preset: 'poster',
  accent: '#d4a24e',
  background: 'hills',
  dim: 0,
  scene: '',
  session: 0,
  story: { heading: '', text: '' },
  goals: '',
  letter: '',
  partyTitle: 'Герои',
  journal: { label: 'Открыть журнал', action: 'note', target: '' },
  wait: 'Мастер скоро начнёт игру',
  chronicle: [],
  hidden: [],
  extras: [],
  layouts: {},
  ...fields,
});

/** Заготовки, с которых начинают страницу. */
export const templates: ReadonlyArray<{ id: string; name: string; create(): Page }> = [
  {
    id: 'campaign',
    name: 'Кампания',
    create: () =>
      createPage({
        title: 'Название кампании',
        subtitle: 'Глава 1',
        session: 1,
        story: {
          heading: 'В прошлый раз',
          text: 'Два-три предложения о том, чем закончилась прошлая встреча.',
        },
        goals: 'Первая цель\nВторая цель',
        letter: 'Дорогой друг!\n\nЗдесь может быть письмо заказчика, слух или объявление.',
        // Записи журнала ещё не выбраны, а письмо нужно не каждую встречу.
        hidden: ['letter', 'journal'],
      }),
  },
  {
    id: 'oneshot',
    name: 'Ваншот',
    create: () =>
      createPage({
        title: 'Название приключения',
        subtitle: 'Для кого и на сколько вечеров',
        story: {
          heading: '',
          text: 'Два-три предложения о том, куда попали герои и что их ждёт.',
        },
        goals: 'Первая цель',
        letter: 'Дорогой друг!\n\nЗдесь может быть письмо заказчика, слух или объявление.',
        partyTitle: 'В путь отправляются',
        hidden: ['goals', 'journal', 'chronicle'],
      }),
  },
];

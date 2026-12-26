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
  hasPresence: true,
  ready: 'Я готов',
  journal: { label: 'Открыть журнал', action: 'note', target: '' },
  wait: 'Мастер скоро начнёт игру',
  chronicle: [],
  sound: { music: '', musicVolume: 60, ambience: '', ambienceVolume: 60 },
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
  {
    id: 'rest',
    name: 'Привал',
    create: () =>
      createPage({
        title: 'Привал',
        subtitle: 'Где вы остановились',
        preset: 'campfire',
        background: 'forest',
        story: {
          heading: '',
          text: 'Два-три предложения о месте, погоде и о том, что слышно вокруг.',
        },
        goals: 'О чём поговорить у костра\nЧто решить до утра',
        letter: 'Дорогой друг!\n\nЗдесь может быть письмо, которое герои нашли в пути.',
        ready: 'Готов выступать',
        wait: 'Лагерь свернём, когда все будут готовы',
        hidden: ['letter', 'journal', 'chronicle'],
      }),
  },
];

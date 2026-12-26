/** Сборка вкладывает картинку в `client.js` как data-адрес. */
declare module '*.webp' {
  const url: string;
  export default url;
}

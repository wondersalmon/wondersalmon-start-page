import type { ModuleApi } from './shared/vttg';

/** Сцена в списке мира. Игрок получает только те, что мастер ему открыл. */
export interface SceneSummary {
  readonly id: string;
  readonly name?: string;
  /** `navigable` — игрок переходит на сцену сам, на остальные его переводит мастер. */
  readonly visibility?: string;
}

/** Методы API, которые нужны только этому модулю. */
export type PageApi = ModuleApi & {
  scene: {
    getAllScenes(): readonly SceneSummary[];
    /** Разрешение `scene-write`. Открывает сцену только у текущего пользователя. */
    openScene(sceneId: string): boolean;
    /** Разрешение `scene-write`, только мастер. Меняет одни переданные поля. */
    updateScene(sceneId: string, patch: { visibility: string }): void;
  };
  /** Разрешение `assets`. */
  assets: {
    /** Картинку сервер перекодирует, поэтому хранить нужно `relativePath` из ответа. */
    upload(folder: string, fileName: string, data: Blob): Promise<{ relativePath: string }>;
    resolveUrl(relativePath: string): string | null;
  };
  journal: {
    open(noteId: string): void;
  };
};

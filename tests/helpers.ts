// Mock mínimo de localStorage para rodar a simulação fora do navegador.
// Precisa ser instalado ANTES de importar os módulos do jogo (storage.ts lê
// localStorage nas operações, não na importação, mas mantemos a ordem segura).
export function installLocalStorageMock(): Map<string, string> {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = mock;
  // storage.ts acessa via window.localStorage
  (globalThis as { window?: unknown }).window = { localStorage: mock };
  return store;
}

// Test helper: App loads the world with React.lazy, so the first render of the world suspends once. Call
// `warmLazyWorld` from `beforeAll` in a test file that mocks './world/WorldScene', and call it again with the
// re-imported App after `vi.resetModules()`. Once it resolves, that App's lazy component is settled and every later
// render shows the (mocked) world synchronously. It does not use timers, so it also works under fake timers.
import { createElement, type ComponentType } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { SAVE_KEY } from './core/contracts';

/** A valid save with the opening finished, so the App renders the world instead of the play screen. */
export const RUNNING_SAVE = {
  version: 2,
  collectedTapes: [],
  discoveredClues: [],
  completedArcades: [],
  restoredMemories: [],
  capturedPhotos: [],
  collectedSecrets: [],
  arcadeTokens: 3,
  calendarDate: '17-08-97',
  introCompleted: true,
  endingUnlocked: false,
  chosenEnding: null,
  startedAt: 1_000,
  finishedAt: null,
} as const;

export async function warmLazyWorld(app?: ComponentType): Promise<void> {
  const data = new Map<string, string>([[SAVE_KEY, JSON.stringify(RUNNING_SAVE)]]);
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  } as Storage;
  // A throwaway save, so warming never touches the storage a test has seeded.
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  try {
    const App = app ?? (await import('./App')).App;
    render(createElement(App));
    // Rendering starts the lazy import; waiting for the same module and flushing microtasks settles it.
    await act(async () => {
      await import('./world/WorldScene');
      await Promise.resolve();
    });
  } finally {
    cleanup();
    if (original) Object.defineProperty(window, 'localStorage', original);
    else Reflect.deleteProperty(window, 'localStorage');
  }
}

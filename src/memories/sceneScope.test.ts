import { describe, expect, it } from 'vitest';
// The project has no @types/node, so read files through Node's built-in fs with a minimal local type.
type NodeFs = { readFileSync(url: URL, encoding: 'utf8'): string };
type NodeProcess = { getBuiltinModule(id: 'node:fs'): NodeFs };
const nodeFs = (globalThis as unknown as { process: NodeProcess }).process.getBuiltinModule('node:fs');
const read = (name: string): string => nodeFs.readFileSync(new URL('./' + name, import.meta.url), 'utf8');
const SCENE_FILES = [
  'sceneDirector.ts',
  'sceneStrings.ts',
  'tape02Scenes.ts',
  'tape03Scenes.ts',
  'archiveScenes.ts',
];
const ALL_FILES = [...SCENE_FILES, 'vhsStory.ts', 'vhsRenderer.ts'];

describe('scene scope guard', () => {
  it.each(ALL_FILES)('%s does not import from arcade or world', (file) => {
    const src = read(file);
    expect(src).not.toContain("from '../arcade");
    expect(src).not.toContain("from '../world");
  });

  const forbidden = ['new Image', 'new Audio', 'fetch(', '.mp4', '.png'];
  it.each(SCENE_FILES)('%s loads no image, audio or video assets', (file) => {
    const src = read(file);
    for (const token of forbidden) {
      expect(src, `${file} contains ${token}`).not.toContain(token);
    }
  });
});

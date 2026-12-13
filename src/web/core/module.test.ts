import { describe, expect, it } from 'vitest';
import { enabledScreens, type WebRegistry } from './module.ts';

const Empty = () => null;
const registry: WebRegistry = [
  { name: 'board', screens: [{ id: 'activity', component: Empty }] },
  { name: 'map', screens: [{ id: 'map', component: Empty }] },
];

describe('NFR-CFG-001: switching a module off removes its screens', () => {
  it('keeps only screens of enabled modules', () => {
    expect(enabledScreens(registry, ['system', 'board']).map((s) => s.id)).toEqual(['activity']);
    expect(enabledScreens(registry, ['board', 'map']).map((s) => s.id)).toEqual(['activity', 'map']);
    expect(enabledScreens(registry, [])).toEqual([]);
  });
});

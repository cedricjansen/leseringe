import { describe, expect, it } from 'vitest';
import { enabledScreens, tabFromPath, visibleTabs, type WebRegistry } from './module.ts';

const Empty = () => null;
const registry: WebRegistry = [
  { name: 'board', screens: [{ tab: 'activity', component: Empty }] },
  { name: 'map', screens: [{ tab: 'map', component: Empty }] },
  { name: 'groups', screens: [{ tab: 'group', component: Empty }] },
];

describe('NFR-CFG-001: switching a module off removes its screens', () => {
  it('keeps only screens of enabled modules', () => {
    expect(enabledScreens(registry, ['system', 'board']).map((s) => s.tab)).toEqual(['activity']);
    expect(enabledScreens(registry, ['board', 'map']).map((s) => s.tab)).toEqual(['activity', 'map']);
    expect(enabledScreens(registry, [])).toEqual([]);
  });

  it('refuses two enabled modules filling the same tab', () => {
    const twice: WebRegistry = [...registry, { name: 'other', screens: [{ tab: 'map', component: Empty }] }];
    expect(() => enabledScreens(twice, ['map', 'other'])).toThrow(/"map" tab/);
    expect(enabledScreens(twice, ['other'])).toHaveLength(1);
  });
});

describe('NFR-UI-002: bottom tab bar Activity, Map, Add, Group, Me', () => {
  it('shows tabs in this order, only for enabled screens, and always Me', () => {
    const screens = enabledScreens(registry, ['groups', 'map', 'board']);
    expect(visibleTabs(screens)).toEqual(['activity', 'map', 'group', 'me']);
    expect(visibleTabs([])).toEqual(['me']);
  });

  it('opens the tab named in the address, else the first', () => {
    const tabs = visibleTabs(enabledScreens(registry, ['board', 'map']));
    expect(tabFromPath('/map', tabs)).toBe('map');
    expect(tabFromPath('/me/', tabs)).toBe('me');
    expect(tabFromPath('/group', tabs)).toBe('activity');
    expect(tabFromPath('/', tabs)).toBe('activity');
    expect(tabFromPath('/', ['me'])).toBe('me');
  });
});

import type { TabId } from './module.ts';

/** Opens a tab from inside a screen, as the tab bar does, with its own address in the history. */
export function goToTab(tab: TabId): void {
  window.history.pushState(null, '', `/${tab}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * FR-GROUP-004: the group the board, map and Group tab show, remembered on this device:
 * a group's id, or ALL_GROUPS for all of the user's groups (board and map only).
 */
export const ALL_GROUPS = 'all';
const KEY = 'or.group';

export function loadGroupChoice(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveGroupChoice(choice: string | null): void {
  try {
    if (choice) localStorage.setItem(KEY, choice);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the choice is not remembered.
  }
}

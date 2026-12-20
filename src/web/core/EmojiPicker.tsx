import deUrl from 'emojibase-data/de/compact.json?url';
import enUrl from 'emojibase-data/en/compact.json?url';
import esUrl from 'emojibase-data/es-mx/compact.json?url';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from './i18n.ts';
import { Sheet } from './Sheet.tsx';

/** One emoji of the picker, with its name and search words in the reader's language. */
export interface PickerEmoji {
  readonly unicode: string;
  readonly label: string;
  readonly tags?: readonly string[];
  readonly group?: number;
  readonly order?: number;
}

/** FR-BOARD-006: the reactions offered first. */
export const COMMON_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '👏', '🔥', '📚'] as const;

/** The emoji groups of the Unicode list, in order; "component" (skin tones alone) is left out. */
export const EMOJI_GROUPS = [
  { id: 0, key: 'smileys' },
  { id: 1, key: 'people' },
  { id: 3, key: 'nature' },
  { id: 4, key: 'food' },
  { id: 5, key: 'travel' },
  { id: 6, key: 'activities' },
  { id: 7, key: 'objects' },
  { id: 8, key: 'symbols' },
  { id: 9, key: 'flags' },
] as const;

/** The names come from the Unicode emoji list (emojibase-data), fetched only when the picker opens. */
const DATA: Record<string, string> = { de: deUrl, es: esUrl, en: enUrl };

export async function loadEmojis(language: string): Promise<PickerEmoji[]> {
  const response = await fetch(DATA[language.slice(0, 2)] ?? enUrl);
  if (!response.ok) throw new Error(`emoji list: ${response.status}`);
  return (await response.json()) as PickerEmoji[];
}

/** FR-BOARD-006: emojis whose name or search words contain every word typed, in list order. */
export function searchEmojis(emojis: readonly PickerEmoji[], query: string): PickerEmoji[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return emojis.filter((emoji) => {
    const text = [emoji.label, ...(emoji.tags ?? [])].join(' ').toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * FR-BOARD-006: choosing a reaction: the common ones first, then every emoji by group, with a
 * search by name. Nothing is typed as an emoji; the search field only finds them, and it is not
 * focused on opening, so no keyboard covers the sheet.
 */
export function EmojiPicker({ onPick, onClose }: { readonly onPick: (emoji: string) => void; readonly onClose: () => void }) {
  const { t, language } = useI18n();
  const [emojis, setEmojis] = useState<PickerEmoji[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    loadEmojis(language).then(
      (list) => active && setEmojis(list.filter((e) => e.group !== undefined && e.group !== 2)),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [language]);

  const groups = useMemo(
    () => EMOJI_GROUPS.map((g) => ({ ...g, emojis: (emojis ?? []).filter((e) => e.group === g.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) })),
    [emojis],
  );
  const found = useMemo(() => (emojis && query.trim() ? searchEmojis(emojis, query) : null), [emojis, query]);
  const button = (emoji: PickerEmoji | string) => {
    const unicode = typeof emoji === 'string' ? emoji : emoji.unicode;
    const label = typeof emoji === 'string' ? (emojis?.find((e) => e.unicode === emoji)?.label ?? emoji) : emoji.label;
    return (
      <button key={unicode} type="button" aria-label={label} title={label} onClick={() => onPick(unicode)}>
        {unicode}
      </button>
    );
  };
  const jump = (key: string) => {
    const section = grid.current?.querySelector<HTMLElement>(`[data-group="${key}"]`);
    if (section && grid.current) grid.current.scrollTo({ top: section.offsetTop - grid.current.offsetTop, behavior: 'smooth' });
  };

  return (
    <Sheet title={t('emoji.title')} onClose={onClose}>
      <div className="emoji-grid quick" role="group" aria-label={t('emoji.common')}>
        {COMMON_REACTIONS.map(button)}
      </div>
      <input
        className="field emoji-search"
        type="search"
        aria-label={t('emoji.search')}
        placeholder={t('emoji.search')}
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {!found && (
        <div className="emoji-groups" role="group" aria-label={t('emoji.groups')}>
          {EMOJI_GROUPS.map((g) => (
            <button key={g.key} type="button" className="chip" onClick={() => jump(g.key)}>
              {t(`emoji.group.${g.key}`)}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-scroll" ref={grid}>
        {failed && <p className="sub">{t('emoji.failed')}</p>}
        {!failed && emojis === null && <p className="sub">{t('emoji.loading')}</p>}
        {found && (found.length > 0 ? <div className="emoji-grid" role="group" aria-label={t('emoji.results')}>
            {found.map(button)}
          </div> : <p className="sub">{t('emoji.none')}</p>)}
        {!found &&
          groups.map(
            (g) =>
              g.emojis.length > 0 && (
                <section key={g.key} data-group={g.key} aria-label={t(`emoji.group.${g.key}`)}>
                  <p className="section-title">{t(`emoji.group.${g.key}`)}</p>
                  <div className="emoji-grid">{g.emojis.map(button)}</div>
                </section>
              ),
          )}
      </div>
    </Sheet>
  );
}

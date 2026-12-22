import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { filterCountries, type CountryOption } from './countries.ts';

export interface CountryChoice {
  readonly ring: string;
  readonly code: string;
}

/**
 * FR-MAP-005: the country of a book. A list grouped by the five rings that also filters as one
 * types; with a ring chosen, only that ring's countries are offered. FR-BOOK-016: "No country" is
 * offered only where a book may stay without one (`optional`). Follows the ARIA combobox pattern.
 */
export function CountryPicker({
  options,
  rings,
  ring,
  value,
  onChange,
  optional = false,
}: {
  readonly options: readonly CountryOption[];
  readonly rings: readonly string[];
  readonly ring: string | null;
  readonly value: CountryChoice | null;
  readonly onChange: (choice: CountryChoice | null) => void;
  readonly optional?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const offered = useMemo(() => filterCountries(ring ? options.filter((o) => o.ring === ring) : options, query), [options, ring, query]);
  // Where a book may stay without one, the first entry is "No country".
  const first = optional ? 1 : 0;
  const entries: (CountryOption | null)[] = useMemo(() => (optional ? [null, ...offered] : offered), [optional, offered]);
  const selected = value ? options.find((o) => o.ring === value.ring && o.code === value.code) : undefined;
  const optionId = (index: number) => `${id}-o${String(index)}`;

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (entry: CountryOption | null) => {
    onChange(entry ? { ring: entry.ring, code: entry.code } : null);
    close();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const show = () => {
    setOpen(true);
    setActive(0);
  };

  // Closed by a tap or focus outside the field and its list. Not on blur: on the iPhone, the
  // field loses focus before a tapped country receives the tap, which would close the list first.
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && box.current?.contains(event.target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  // The open list, and the entry chosen with the keys, are moved into view (above the tab bar).
  useEffect(() => {
    if (open) list.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  });

  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => Math.min(entries.length - 1, Math.max(0, current + step)));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const entry = entries[active];
      if (entry !== undefined) choose(entry);
    } else if (event.key === 'Tab' && open) {
      close();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  };

  const row = (entry: CountryOption | null, index: number) => (
    <li
      key={entry ? `${entry.ring}-${entry.code}` : 'none'}
      id={optionId(index)}
      role="option"
      aria-selected={entry ? selected === entry : !selected}
      className={`country${index === active ? ' active' : ''}`}
      // Keeps the focus in the field where the browser allows it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => choose(entry)}
    >
      {entry ? (
        <>
          <span className="flag" aria-hidden="true">
            {entry.flag}
          </span>
          {entry.name}
        </>
      ) : (
        t('books.noCountry')
      )}
    </li>
  );

  // Without a ring, the countries are grouped under the five rings.
  const groups = ring ? [ring] : rings;
  let index = first;

  return (
    <div className="country-picker" ref={box}>
      <span className="flag shown" aria-hidden="true">
        {!open && selected ? selected.flag : ''}
      </span>
      <input
        className="field"
        role="combobox"
        aria-label={t('books.where')}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open ? optionId(active) : undefined}
        placeholder={selected ? selected.name : t('books.countryFilter')}
        value={open ? query : (selected?.name ?? '')}
        onFocus={show}
        onClick={() => !open && show()}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(event.target.value.trim() ? first : 0);
        }}
        onKeyDown={keys}
        autoComplete="off"
        enterKeyHint="done"
      />
      {open && (
        <ul ref={list} className="countries" id={`${id}-list`} role="listbox" aria-label={t('books.where')}>
          {optional && row(null, 0)}
          {groups.map((group) => {
            const inGroup = offered.filter((o) => o.ring === group);
            if (inGroup.length === 0) return null;
            return (
              <li key={group} role="presentation">
                <ul role="group" aria-label={t(`books.ring.${group}`)}>
                  {!ring && (
                    <li role="presentation" className={`country-ring pick-${group}`}>
                      <i aria-hidden="true" />
                      {t(`books.ring.${group}`)}
                    </li>
                  )}
                  {inGroup.map((entry) => row(entry, index++))}
                </ul>
              </li>
            );
          })}
          {offered.length === 0 && (
            <li role="presentation" className="country-none">
              {t('books.noCountryFound')}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

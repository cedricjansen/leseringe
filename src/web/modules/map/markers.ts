import { clusterSlices, type Ring } from './pins.ts';

const SVG = 'http://www.w3.org/2000/svg';

function svgElement<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string>): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function button(label: string, className: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.setAttribute('aria-label', label);
  return element;
}

/**
 * FR-MAP-002: one book: a circle in its ring's colour with the reader's initial, hollow while
 * reading, filled when finished. Colours come from CSS classes (no inline styles: NFR-SEC-009).
 */
export function pinElement(options: { readonly ring: Ring; readonly done: boolean; readonly initial: string; readonly label: string; readonly photo?: string | null }): HTMLButtonElement {
  const element = button(options.label, `map-pin${options.done ? ' done' : ''}`);
  const svg = svgElement('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true' });
  svg.append(svgElement('circle', { cx: '16', cy: '16', r: '13', class: `pin-circle ring-${options.ring}${options.done ? ` fill-${options.ring}` : ''}` }));
  const text = svgElement('text', { x: '16', y: '20.5', 'text-anchor': 'middle', class: `pin-initial${options.done ? ` on-${options.ring}` : ''}` });
  text.textContent = options.initial;
  svg.append(text);
  element.append(svg);
  // FR-PROF-002: the reader's photo inside the ring; a finished book's ring shows thicker.
  if (options.photo) {
    const photo = document.createElement('img');
    photo.className = 'pin-photo';
    photo.src = options.photo;
    photo.alt = '';
    photo.addEventListener('error', () => photo.remove());
    element.append(photo);
  }
  return element;
}

/** FR-MAP-004: several books: the count inside a ring of colours, one slice per ring. */
export function clusterElement(options: { readonly counts: Readonly<Partial<Record<Ring, number>>>; readonly total: number; readonly label: string }): HTMLButtonElement {
  const element = button(options.label, 'map-cluster');
  const svg = svgElement('svg', { viewBox: '0 0 44 44', 'aria-hidden': 'true' });
  const radius = 18;
  const around = 2 * Math.PI * radius;
  svg.append(svgElement('circle', { cx: '22', cy: '22', r: String(radius), class: 'cluster-back' }));
  const slices = svgElement('g', { transform: 'rotate(-90 22 22)' });
  for (const slice of clusterSlices(options.counts)) {
    const length = slice.length * around;
    slices.append(
      svgElement('circle', {
        cx: '22',
        cy: '22',
        r: String(radius),
        class: `cluster-slice ring-${slice.ring}`,
        'stroke-dasharray': `${length.toFixed(2)} ${(around - length).toFixed(2)}`,
        'stroke-dashoffset': (-slice.start * around).toFixed(2),
      }),
    );
  }
  svg.append(slices);
  const text = svgElement('text', { x: '22', y: '27', 'text-anchor': 'middle', class: 'cluster-count' });
  text.textContent = String(options.total);
  svg.append(text);
  element.append(svg);
  return element;
}

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { scrollQuietly } from '../../core/collapse.ts';
import { useI18n } from '../../core/i18n.ts';
import { BookCover } from './BookCover.tsx';
import { confettiOn, type Moment } from './celebration.ts';
import { ringPlace } from './Rings.tsx';
import { RINGS, type Book } from './types.ts';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The size of the book in the middle of the screen; the shelf's covers have the same shape. */
const BOOK = { width: 132, height: 195 };
/** The ring drawn around it: the line's middle, and its box. */
const RING = { across: 236, box: 260 };
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Where a ring of the profile lies on the screen: its middle, and how wide it is. */
function ringOnScreen(ring: string): { x: number; y: number; across: number } | null {
  const box = document.querySelector('#main .profile-rings .rings')?.getBoundingClientRect();
  if (!box) return null;
  const place = ringPlace(ring);
  const scale = box.width / 250;
  return { x: box.left + place.x * scale, y: box.top + place.y * scale, across: 68 * scale };
}

/**
 * FR-PROF-005: a book just finished: the ring draws itself around it with sparks, bursts into
 * confetti and spins like a coin into its place, while the book lands on the shelf. A milestone
 * (FR-BOARD-008) gets more: a wave through the rings, paper from both sides, a few words. It
 * lies over the page without taking any touch; a tap ends it.
 */
export function Celebration({
  book,
  moment,
  filled,
  onRing,
  onBook,
  onEnd,
}: {
  readonly book: Book;
  readonly moment: Moment;
  readonly filled: readonly string[];
  /** The ring has reached its place. */
  readonly onRing: () => void;
  /** The book stands on the shelf. */
  readonly onBook: () => void;
  readonly onEnd: () => void;
}) {
  const { t } = useI18n();
  const layer = useRef<HTMLDivElement>(null);
  const tell = useRef({ onRing, onBook, onEnd });
  useEffect(() => {
    tell.current = { onRing, onBook, onEnd };
  });
  const milestone = moment === 'first' || moment === 'third' || moment === 'all';

  useEffect(() => {
    const root = layer.current;
    const find = (name: string) => root?.querySelector<HTMLElement>(`.party-${name}`) ?? null;
    const [veil, volume, ring, wave, words] = [find('veil'), find('book'), find('ring'), find('wave'), find('words')];
    const canvas = root?.querySelector('canvas');
    const main = document.getElementById('main');
    const line = ring?.querySelector('circle');
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      tell.current.onRing();
      tell.current.onBook();
      tell.current.onEnd();
    };
    // Browsers without animations, and anything unexpected, show the result at once.
    if (!root || !veil || !volume || !ring || !wave || !canvas || !main || !line || typeof root.animate !== 'function') {
      end();
      return undefined;
    }

    const confetti = confettiOn(canvas);
    const playing: Animation[] = [];
    const move = (element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation => {
      const animation = element.animate(frames, { fill: 'both', easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', ...options });
      animation.finished.catch(() => undefined);
      playing.push(animation);
      return animation;
    };
    const colourOf = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--ring-${name}`).trim();
    const own = colourOf(book.ring);
    const all = RINGS.map(colourOf);

    const placeWords = () => {
      const card = document.querySelector('#main .profile-rings')?.getBoundingClientRect();
      if (words && card) words.style.top = `${String(Math.round(card.bottom - 18))}px`;
    };

    const quiet = async () => {
      tell.current.onRing();
      tell.current.onBook();
      if (!words) return;
      placeWords();
      await move(words, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 2600, easing: 'linear' }).finished;
    };

    const loud = async () => {
      // The page change has its own movement; the party waits for it.
      for (let i = 0; i < 40 && document.documentElement.dataset['nav']; i++) await wait(20);
      if (over) return;
      const page = main.getBoundingClientRect();
      const cover = () => document.querySelector<HTMLElement>(`#main [data-book="${CSS.escape(book.id)}"] .cover`);
      // Shelf and rings both in view, as far as they fit.
      const shelf = cover()?.getBoundingClientRect();
      const rings = document.querySelector('#main .profile-rings .rings')?.getBoundingClientRect();
      const bars = Math.min(page.bottom, ...[...document.querySelectorAll('.tabbar, .status-bar')].map((bar) => bar.getBoundingClientRect().top));
      if (shelf && rings) scrollQuietly(main, main.scrollTop + Math.max(0, Math.min(shelf.bottom - (bars - 32), rings.top - page.top - 24)));

      const centre = { x: page.left + page.width / 2, y: page.top + Math.max(170, page.height * 0.4) };
      volume.style.left = `${String(centre.x - BOOK.width / 2)}px`;
      volume.style.top = `${String(centre.y - BOOK.height / 2)}px`;
      for (const round of [ring, wave]) {
        round.style.left = `${String(centre.x - RING.box / 2)}px`;
        round.style.top = `${String(centre.y - RING.box / 2)}px`;
      }

      // 1. The book comes up, and its ring draws itself around it, throwing sparks.
      move(veil, [{ opacity: 0 }, { opacity: 0.8 }], { duration: 180 });
      move(volume, [{ transform: 'translateY(50px) scale(0.6) rotate(-6deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.3, 1.6, 0.5, 1)' });
      const glint = volume.querySelector('.party-glint');
      if (glint) move(glint, [{ transform: 'translateX(-160%) skewX(-18deg)' }, { transform: 'translateX(260%) skewX(-18deg)' }], { duration: 620, delay: 220, easing: 'ease-in-out' });
      move(ring, [{ opacity: 1 }, { opacity: 1 }], { duration: 1 });
      const drawing = move(line, [{ strokeDasharray: '0 1' }, { strokeDasharray: '1 1' }], { duration: 560, delay: 120, easing: 'cubic-bezier(0.5, 0, 0.25, 1)' });
      const spark = () => {
        const at = drawing.effect?.getComputedTiming().progress ?? 0;
        if (over || drawing.playState !== 'running') return;
        if (at > 0.01) {
          const angle = at * Math.PI * 2 - Math.PI / 2;
          confetti.throw(centre.x + (Math.cos(angle) * RING.across) / 2, centre.y + (Math.sin(angle) * RING.across) / 2, {
            count: 3, colours: [own, '#fff', own], shape: 'spark', towards: angle - 1, fan: 1.6, speed: 170, gravity: 260, size: 5, life: 0.5,
          });
        }
        sparking = requestAnimationFrame(spark);
      };
      let sparking = requestAnimationFrame(spark);
      await drawing.finished;
      cancelAnimationFrame(sparking);
      if (over) return;

      // 2. The ring closes: a shock wave, the book jumps, confetti all around.
      move(wave, [{ transform: 'scale(0.9)', opacity: 0.8 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 520, easing: 'ease-out' });
      move(volume, [{ transform: 'none' }, { transform: 'scale(1.12) rotate(2deg)' }, { transform: 'none' }], { duration: 260 });
      confetti.throw(centre.x, centre.y, { count: milestone ? 90 : 60, colours: [own, ...all], fan: Math.PI * 2, speed: 620, gravity: 620 });
      if (milestone) confetti.throw(centre.x, centre.y, { count: 14, colours: ['#fffdf5', '#f1e8d2'], shape: 'page', speed: 640, fan: 2.6, size: 17, life: 2, gravity: 420 });
      await wait(240);
      if (over) return;

      // 3. The ring spins like a coin into its place, the book flies to the shelf.
      move(veil, [{ opacity: 0.8 }, { opacity: 0 }], { duration: 320 });
      const goal = ringOnScreen(book.ring);
      const spinning = goal
        ? move(
            ring,
            Array.from({ length: 21 }, (_, i) => {
              const at = i / 20;
              const eased = at * at * (3 - 2 * at);
              const x = (goal.x - centre.x) * eased;
              const y = (goal.y - centre.y) * eased - 46 * Math.sin(Math.PI * at);
              const scale = 1 + (goal.across / RING.across - 1) * eased;
              return { transform: `translate(${String(x)}px, ${String(y)}px) perspective(900px) rotateY(${String(720 * at)}deg) scale(${String(scale)})`, opacity: 1 };
            }),
            { duration: 640, easing: 'linear' },
          )
        : null;
      const target = cover();
      const to = target?.getBoundingClientRect();
      const landing = to
        ? move(
            volume,
            Array.from({ length: 17 }, (_, i) => {
              const at = i / 16;
              const eased = at * at * (3 - 2 * at);
              const x = (to.left + to.width / 2 - centre.x) * eased;
              const y = (to.top + to.height / 2 - centre.y) * at * at - 60 * Math.sin(Math.PI * at);
              const scale = 1 + (to.width / BOOK.width - 1) * eased;
              return { transform: `translate(${String(x)}px, ${String(y)}px) rotate(${String(12 * Math.sin(Math.PI * at))}deg) scale(${String(scale)})` };
            }),
            { duration: 520, easing: 'linear' },
          )
        : null;

      const onShelf = async () => {
        await landing?.finished;
        if (over) return;
        volume.style.visibility = 'hidden';
        tell.current.onBook();
        if (!target || !to) return;
        target.style.transformOrigin = '50% 100%';
        move(target, [{ transform: 'scale(1.16, 0.82)' }, { transform: 'scale(0.94, 1.08)' }, { transform: 'scale(1.03, 0.98)' }, { transform: 'none' }], { duration: 420 });
        confetti.throw(to.left + to.width / 2, to.bottom, { count: 14, colours: ['#c7c7cc', '#a9a9b0'], shape: 'spark', fan: 3, speed: 170, gravity: 90, size: 7, life: 0.55 });
        const neighbours = [...document.querySelectorAll<HTMLElement>('#main .profile-shelf .cover')].filter((c) => c !== target).slice(0, 8);
        neighbours.forEach((c, i) => {
          move(c, [{ transform: 'none' }, { transform: `translateY(${String(Math.min(-3, -12 + i * 2))}px) rotate(${String(i % 2 ? -2 : 2)}deg)` }, { transform: 'none' }], { duration: 320, delay: i * 35 });
        });
        if (typeof navigator.vibrate === 'function') navigator.vibrate(14);
      };
      const inPlace = async () => {
        await spinning?.finished;
        if (over) return;
        ring.style.visibility = 'hidden';
        tell.current.onRing();
        if (!goal) return;
        const sides = 16;
        for (let i = 0; i < sides; i++) {
          const angle = (i / sides) * Math.PI * 2;
          confetti.throw(goal.x + (Math.cos(angle) * goal.across) / 2, goal.y + (Math.sin(angle) * goal.across) / 2, {
            count: 2, colours: [own, '#fff'], shape: 'spark', towards: angle, fan: 0.4, speed: 190, gravity: 0, size: 5, life: 0.55,
          });
        }
      };
      await Promise.all([onShelf(), inPlace()]);
      if (over) return;

      // 4. A milestone: the rings do the wave, paper from both sides, a few words.
      if (milestone && words) {
        const circles = [...document.querySelectorAll<SVGCircleElement>('#main .profile-rings .rings circle.filled')];
        circles
          .sort((a, b) => Number(a.getAttribute('cx')) - Number(b.getAttribute('cx')))
          .forEach((c, i) => {
            move(c, [0, -16, 0, -6, 0].map((y) => ({ transform: `translateY(${String(y)}px)` })), { duration: 720, delay: i * 80, easing: 'ease-in-out' });
          });
        placeWords();
        move(words, [{ opacity: 0, transform: 'translate(-50%, 24px) scale(0.7)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 440, easing: 'cubic-bezier(0.3, 1.7, 0.5, 1)' });
        const colours = filled.map(colourOf);
        const count = moment === 'first' ? 26 : moment === 'third' ? 50 : 80;
        for (const [x, towards] of [[page.left, -1.05], [page.right, Math.PI + 1.05]] as const)
          confetti.throw(x, page.top + page.height * 0.72, { count, colours, towards, fan: 0.7, speed: 1050, gravity: 760, life: 2.2, size: 9 });
        if (moment === 'all') {
          // Fireworks: every ring bursts in its own colour, one after another.
          for (const name of RINGS) {
            const at = ringOnScreen(name);
            if (at) confetti.throw(at.x, at.y, { count: 30, colours: [colourOf(name), '#fff'], shape: 'spark', fan: Math.PI * 2, speed: 330, gravity: 160, size: 6, life: 1 });
            await wait(150);
            if (over) return;
          }
          confetti.throw(centre.x, page.top - 10, { count: 90, colours: all, towards: Math.PI / 2, fan: 3, speed: 520, gravity: 240, life: 2.4, size: 9 });
        }
        await wait(moment === 'all' ? 2000 : 1500);
        if (over) return;
        move(words, [{ opacity: 1, transform: 'translate(-50%, 0)' }, { opacity: 0, transform: 'translate(-50%, -10px)' }], { duration: 280 });
      }
      // The last pieces fall in peace.
      while (!over && confetti.busy()) await wait(60);
    };

    window.addEventListener('pointerdown', end);
    void (calm() ? quiet() : loud()).catch(() => undefined).finally(end);
    return () => {
      over = true;
      window.removeEventListener('pointerdown', end);
      confetti.stop();
      for (const animation of playing) animation.cancel();
    };
    // Played once for this book; the parent keys it by the book.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div ref={layer} className="party" data-moment={moment}>
      <div aria-hidden="true">
        <div className="party-veil" />
        <svg className="party-wave" viewBox={`0 0 ${String(RING.box)} ${String(RING.box)}`} width={RING.box} height={RING.box}>
          <circle className={`ring-${book.ring}`} cx="130" cy="130" r={RING.across / 2} strokeWidth="6" />
        </svg>
        <div className="party-book">
          <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} />
          <span className="party-glint-clip">
            <span className="party-glint" />
          </span>
        </div>
        <svg className="party-ring" viewBox={`0 0 ${String(RING.box)} ${String(RING.box)}`} width={RING.box} height={RING.box}>
          <circle className={`ring-${book.ring}`} cx="130" cy="130" r={RING.across / 2} strokeWidth="22" strokeLinecap="round" pathLength="1" transform="rotate(-90 130 130)" />
        </svg>
        <canvas />
      </div>
      {milestone && (
        <div className="party-words" role="status">
          <b>{t(`books.party.${moment}`)}</b>
          <span className="sub">{t(`books.party.${moment}Sub`)}</span>
        </div>
      )}
    </div>,
    document.body,
  );
}

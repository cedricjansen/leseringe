import { useEffect, useRef, type ReactNode } from 'react';
import { flight, laps, LIFT_OFF, smooth, type Comparison } from './space.ts';
import { calm } from './useSeen.ts';

const FILES = import.meta.glob<string>('./data/space/*.svg', { eager: true, query: '?no-inline', import: 'default' });
const file = (key: string): string => FILES[`./data/space/${key}.svg`] ?? '';

const W = 175;
const H = 132;
/** Where the rocket flies, and the scale beside it. */
const X = 52;
const SCALE = W - 13;
const TOP = 14;
const BOTTOM = H - 22;
const MIDDLE = H * 0.6;

/** Repeatable, so the stars stay in place. */
const STARS = (() => {
  let seed = 77;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 34 }, () => ({ x: Math.round(random() * W), y: Math.round(random() * H), size: 0.5 + random() * 0.9 }));
})();

function Art({ name, x, y, size, turn }: { readonly name: string; readonly x: number; readonly y: number; readonly size: number; readonly turn?: number }) {
  return <image href={file(name)} x={x - size / 2} y={y - size / 2} width={size} height={size} {...(turn !== undefined && { transform: `rotate(${String(turn)} ${String(x)} ${String(y)})` })} />;
}

/** Points up. */
function Rocket() {
  return (
    <g strokeLinejoin="round">
      <g className="flame">
        <path d="M-4 9Q-5 17 0 23 5 17 4 9z" fill="#ff9d2e" />
        <path d="M-2 9Q-2.5 14 0 17.5 2.500 14 2 9z" fill="#ffe89a" />
      </g>
      <g stroke="#3c4454" strokeWidth="1.1">
        <path d="M-7 1Q-14 5-12.500 14-10 10-6 10zM7 1Q14 5 12.500 14 10 10 6 10z" fill="#ee334e" />
        <path d="M0-17C8-11 10.500 0 7 10H-7C-10.500 0-8-11 0-17z" fill="#fff" />
        <path d="M0-17C4-14 6.500-10.500 7.800-6.500H-7.800C-6.500-10.500-4-14 0-17z" fill="#ee334e" />
        <circle r="4" fill="#5aa9e6" />
      </g>
      <path d="M-2.200-1.200Q-1.400-2.600 .4-2.500" fill="none" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" />
    </g>
  );
}

/** Points right. */
const Plane = () => (
  <g strokeLinejoin="round">
    <path d="M11 0c0-1.300-2-2-4-2H2.600L-3-9.500h-2.600L-2.800-2H-7l-2.200-2.800H-11L-9.600 0-11 4.800h1.800L-7 2h4.200L-5.600 9.500H-3L2.600 2H7c2 0 4-.7 4-2z" fill="#fff" stroke="#3c4454" strokeWidth="1.1" />
    <path d="M6.500-1.100q1.600 0 2.200 1.100-.6 1.100-2.200 1.100z" fill="#5aa9e6" />
  </g>
);

const FLAT = new Set(['iss', 'voyager', 'andromeda', 'milkyway', 'hyper', 'proxima']);

/** Ships in a row, nose to tail, smaller and smaller into the distance: middle and size of each. */
function chain(key: string): { readonly x: number; readonly y: number; readonly size: number }[] {
  const shrink = 0.66;
  const filled = key === 'borg' ? 0.74 : key === 'falcon' ? 0.92 : 0.97;
  const from = key === 'borg' ? 30 : 40;
  const [endX, endY] = [W - 6, 16];
  // So large that each touches the next one.
  const size = Math.min(78, ((1 - shrink) * (endX - from)) / ((filled * (1 + shrink)) / 2));
  return Array.from({ length: 11 }, (_, i) => {
    const near = shrink ** i;
    return { x: endX + (from - endX) * near, y: endY + (H - 38 - endY) * near, size: size * near };
  });
}

const ROUND = { x: W / 2, y: H / 2 + 2, r: 50 };

type Move = (scene: HTMLElement, time: number) => void;
const part = (scene: HTMLElement, name: string) => scene.querySelector<SVGElement>(`[data-part="${name}"]`);

/**
 * What moves lies in a picture of its own, shifted as a whole (in units of the drawing): the phone
 * then only moves finished pictures and does not draw planets anew for every frame.
 */
const shift = (layer: SVGElement | null, x: number, y: number, more = '') => {
  if (layer) layer.style.transform = `translate(${((x / W) * 100).toFixed(3)}%, ${((y / H) * 100).toFixed(3)}%)${more}`;
};

function Layer({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <svg data-part={name} className="space-layer" viewBox={`0 0 ${String(W)} ${String(H)}`}>
      {children}
    </svg>
  );
}

const goRound = (share: number): Move => {
  const total = laps(share);
  return (scene, time) => {
    const turns = total * (1 - (1 - time) ** 3);
    // Once around, the trail is closed and stays as it is.
    const trail = `${Math.min(1, turns).toFixed(3)} 2`;
    const line = part(scene, 'trail');
    if (line?.getAttribute('stroke-dasharray') !== trail) line?.setAttribute('stroke-dasharray', trail);
    // The craft is drawn at the top of its way; its picture turns around the planet.
    const craft = part(scene, 'craft');
    if (craft) craft.style.transform = `rotate(${(turns * 360).toFixed(2)}deg)`;
  };
};

const goStraight =
  (kilometres: number, target: number, label: (km: number) => string): Move =>
  (scene, time) => {
    const { up, at, gone, rush, earth, target: near, whole, sign } = flight(kilometres, target, time);
    const set = (name: string, attribute: string, value: string | number) => part(scene, name)?.setAttribute(attribute, String(value));
    const show = (name: string, share: number) => {
      const layer = part(scene, name);
      if (layer) layer.style.opacity = String(share);
    };
    shift(part(scene, 'earth'), 0, 14 * up + 230 * earth);
    shift(part(scene, 'target'), 0, -150 * (1 - near));
    shift(part(scene, 'craft'), 0, (1 - up) * 20 + Math.sin(time * 60) * rush * 0.6);
    scene.querySelectorAll('[data-part="dust"] path').forEach((star, i) => {
      const { x, y, size } = STARS[i] ?? { x: 0, y: 0, size: 1 };
      star.setAttribute('d', `M${String(x)} ${(((y + gone * (0.25 + size * 0.3)) % (H + 40)) - 20).toFixed(1)}v${(0.1 + rush * 34 * size).toFixed(1)}`);
    });
    let marks = '';
    for (let y = (gone % 10) - 10, k = -Math.floor(gone / 10); y < H; y += 10, k++) {
      const long = k % 5 === 0 ? 7 : 4;
      marks += `M${String(SCALE - long)} ${y.toFixed(1)}h${String(long)}`;
    }
    set('marks', 'd', marks);
    set('marks', 'opacity', 1 - 0.55 * rush);
    const reading = part(scene, 'reading');
    if (reading) reading.textContent = label(at);
    // The group's own place on the scale falls behind as the time-lapse begins.
    set('own', 'transform', `translate(0 ${String(MIDDLE + gone - 70)})`);
    set('own', 'opacity', kilometres >= target || gone < 82 ? 0 : 1);
    show('scale', 1 - whole);
    show('whole', whole);
    show('sign', sign);
  };

const goInRow: Move = (scene, time) =>
  scene.querySelectorAll<SVGElement>('[data-part="ship"]').forEach((ship, i, all) => {
    const order = all.length - 1 - i;
    const come = Math.max(0, Math.min(1, time * 2.4 - order * 0.1));
    const left = (1 - come) ** 2;
    shift(ship, left * 150, left * -88);
    ship.style.opacity = String(Math.min(1, come * 3));
  });

const goWarp: Move = (scene, time) => shift(part(scene, 'craft'), (1 - time) ** 3 * W, 0);

/** How long each kind plays (ms). */
const TIME = { round: 2800, line: 7000, row: 2600, time: 2000 } as const;

export interface SceneWords {
  readonly you: string;
  readonly lapse: string;
  readonly km: (kilometres: number) => string;
}

/**
 * FR-STATS-014: the comparison as a moving picture. A rocket (around the Earth a plane) goes around
 * a planet, or straight up to a far one: once under way it stays in the middle while the kilometres
 * rush past, and the whole way at the end shows the group's place on it, true to scale.
 */
export function SpaceScene({ comparison, kilometres, play, words, onShare }: { readonly comparison: Comparison; readonly kilometres: number; readonly play: boolean; readonly words: SceneWords; /** How much of the group's kilometres has been travelled (0 to 1), as it plays. */ readonly onShare: (share: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ words, onShare });
  useEffect(() => {
    latest.current = { words, onShare };
  });
  const { key, kind, km } = comparison;
  useEffect(() => {
    const picture = box.current;
    if (!picture) return undefined;
    const move = kind === 'round' ? goRound(kilometres / km) : kind === 'line' ? goStraight(kilometres, km, (at) => latest.current.words.km(at)) : kind === 'row' ? goInRow : goWarp;
    const show = (time: number) => {
      move(picture, time);
      latest.current.onShare(kind === 'line' ? smooth(time / LIFT_OFF) : 1 - (1 - time) ** 3);
    };
    if (calm() || !play) {
      show(play ? 1 : 0);
      return undefined;
    }
    let started: number | null = null;
    let frame = requestAnimationFrame(function draw(now) {
      started ??= now;
      const time = Math.min(1, (now - started) / TIME[kind]);
      show(time);
      // The flame burns only on the way: a flame for ever would keep the phone drawing for ever.
      picture.classList.toggle('flying', time < 1);
      if (time < 1) frame = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(frame);
      picture.classList.remove('flying');
    };
  }, [key, kind, km, kilometres, play]);

  const own = BOTTOM - (BOTTOM - TOP) * Math.min(1, kilometres / km);
  return (
    <div ref={box} className="space-scene" aria-hidden="true">
      <svg className="space-sky" viewBox={`0 0 ${String(W)} ${String(H)}`}>
        <g data-part="dust" stroke="#fff" strokeLinecap="round">
          {STARS.map(({ x, y, size }, i) => (
            <path key={i} d={`M${String(x)} ${String(y)}v.1`} strokeWidth={size} opacity={size * 0.6} />
          ))}
        </g>
      </svg>
      {kind === 'round' && (
        <>
          <Layer name="planet">
            <Art name={key} x={ROUND.x} y={ROUND.y} size={key === 'saturn' || key === 'ds9' ? 80 : 86} />
            <circle cx={ROUND.x} cy={ROUND.y} r={ROUND.r} fill="none" stroke="#ffffff40" strokeWidth="3" />
          </Layer>
          <Layer name="orbit">
            <circle data-part="trail" cx={ROUND.x} cy={ROUND.y} r={ROUND.r} fill="none" stroke="#7cc0ff" strokeWidth="3.6" strokeLinecap="round" pathLength="1" strokeDasharray="0 2" transform={`rotate(-90 ${String(ROUND.x)} ${String(ROUND.y)})`} />
          </Layer>
          <Layer name="craft">
            <g transform={`translate(${String(ROUND.x)} ${String(ROUND.y - ROUND.r)})`}>
              {key === 'earth' ? (
                <Plane />
              ) : (
                <g transform="rotate(90) scale(0.72)">
                  <Rocket />
                </g>
              )}
            </g>
          </Layer>
        </>
      )}
      {kind === 'line' && (
        <>
          <Layer name="earth">
            <circle cx={X} cy={H + 92} r="128" className="space-air" />
            <Art name="earth" x={X} y={H + 92} size={300} turn={62} />
          </Layer>
          <Layer name="target">{FLAT.has(key) ? <Art name={key} x={X + 4} y={34} size={82} /> : <Art name={key} x={X - 4} y={-30} size={key === 'saturn' ? 190 : 170} />}</Layer>
          <Layer name="craft">
            <g transform={`translate(${String(X)} ${String(H * 0.55)}) scale(1.15)`}>
              <Rocket />
            </g>
          </Layer>
          <Layer name="scale">
            <path d={`M${String(SCALE)} 0V${String(H)}`} stroke="#ffffff80" strokeWidth="1.5" />
            <path data-part="marks" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
            <g data-part="own" opacity="0">
              <path d={`M${String(SCALE)} 0l-7-4v8z`} fill="#7cc0ff" />
              <text x={SCALE - 10} y="3.4" textAnchor="end">
                {words.you}
              </text>
            </g>
            <text data-part="reading" x={SCALE - 10} y={MIDDLE + 3} textAnchor="end" />
            <path d={`M${String(SCALE - 8)} ${String(MIDDLE)}h16`} stroke="#ffd23f" strokeWidth="2" strokeLinecap="round" />
          </Layer>
          <Layer name="whole">
            <path d={`M${String(SCALE)} ${String(TOP)}V${String(BOTTOM)}`} stroke="#ffffff60" strokeWidth="3" strokeLinecap="round" />
            <path d={`M${String(SCALE)} ${String(BOTTOM)}V${String(own)}`} stroke="#7cc0ff" strokeWidth="3.6" strokeLinecap="round" />
            {[0, 0.25, 0.5, 0.75, 1].map((quarter) => (
              <path key={quarter} d={`M${String(SCALE - 4)} ${String(BOTTOM - (BOTTOM - TOP) * quarter)}h8`} stroke="#ffffffb0" strokeWidth="1.3" strokeLinecap="round" />
            ))}
            <text x={SCALE - 10} y={TOP + 3} textAnchor="end">
              {words.km(km)}
            </text>
            {kilometres < km && (
              <>
                <path d={`M${String(SCALE - 2)} ${String(own)}l-8-4.500v9z`} fill="#7cc0ff" />
                {/* Never over the name of the whole way above it. */}
                <text data-part="you" x={SCALE - 13} y={Math.max(own + 3, TOP + 15)} textAnchor="end">
                  {words.you}
                </text>
              </>
            )}
          </Layer>
          <Layer name="sign">
            <path d={`M10 ${String(H - 19)}l6 4.500-6 4.500zM16.500 ${String(H - 19)}l6 4.500-6 4.500z`} fill="#ffd23f" />
            <text x="26" y={H - 11}>
              {words.lapse}
            </text>
          </Layer>
        </>
      )}
      {kind === 'row' &&
        chain(key)
          .toReversed()
          .map(({ x, y, size }, i) => (
            <Layer key={i} name="ship">
              <Art name={key} x={x} y={y} size={size} />
            </Layer>
          ))}
      {kind === 'time' && (
        <>
          <Layer name="warp">
            {[0.24, 0.34, 0.45, 0.56, 0.66, 0.74].map((y, i) => (
              <rect key={y} x={W * 0.42 + (i % 3) * 9} y={H * y} width={W * 0.62} height={1.6 + (i % 3)} rx="1.5" className="space-warp" opacity={0.45 + (i % 3) * 0.2} />
            ))}
          </Layer>
          <Layer name="craft">
            <Art name={key} x={66} y={H / 2} size={108} />
          </Layer>
        </>
      )}
    </div>
  );
}

/** The five rings of the mockup, in the order they draw in: top row, then bottom row. */
const RINGS = [
  ['europe', 45, 45],
  ['africa', 125, 45],
  ['americas', 205, 45],
  ['asia', 85, 75],
  ['oceania', 165, 75],
] as const;

/**
 * The app's logo. Animated, the rings draw themselves one after another and settle with a soft
 * spring; people who ask their device for less motion see it still (see styles.css).
 */
export function Logo({
  animate = false,
  label,
  progress,
  className,
}: {
  readonly animate?: boolean;
  readonly label?: string;
  /** NFR-UX-009: 0 to 1, the rings drawn so far, one after another (the pull to refresh). */
  readonly progress?: number;
  readonly className?: string;
}) {
  const drawn = (index: number) => (progress === undefined ? undefined : { strokeDasharray: 1, strokeDashoffset: 1 - Math.min(1, Math.max(0, progress * RINGS.length - index)) });
  return (
    <svg
      className={`${animate ? 'logo animate' : 'logo'}${className ? ` ${className}` : ''}`}
      viewBox="0 0 250 118"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {RINGS.map(([name, x, y], index) => (
        <circle key={name} className={`ring-${name}`} cx={x} cy={y} r="34" pathLength={1} style={drawn(index)} />
      ))}
    </svg>
  );
}

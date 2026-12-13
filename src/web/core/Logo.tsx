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
export function Logo({ animate = false, label }: { readonly animate?: boolean; readonly label?: string }) {
  return (
    <svg
      className={animate ? 'logo animate' : 'logo'}
      viewBox="0 0 250 118"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {RINGS.map(([name, x, y]) => (
        <circle key={name} className={`ring-${name}`} cx={x} cy={y} r="34" pathLength={1} />
      ))}
    </svg>
  );
}

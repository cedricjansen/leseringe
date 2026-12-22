import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** How many steps the dots take from the middle to the corners. */
const STEPS = 14;
const EDGE = 4;

/**
 * NFR-UX-008, FR-GROUP-014: a QR code's dots, grouped by their distance from the middle, and the
 * place left free for the rings there. The highest error correction (30%) makes up for that place.
 */
export function qrDots(text: string): { readonly size: number; readonly steps: readonly string[]; readonly half: { readonly x: number; readonly y: number } } {
  const code = qrcode(0, 'H');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  const middle = (size - 1) / 2;
  const half = { x: Math.floor(size * 0.13) + 1, y: Math.floor(size * 0.07) + 1 };
  const steps = Array.from({ length: STEPS }, () => '');
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!code.isDark(row, col) || isEye(row, col, size) || (Math.abs(col - middle) <= half.x && Math.abs(row - middle) <= half.y)) continue;
      const step = Math.min(STEPS - 1, Math.floor((Math.hypot(row - middle, col - middle) / (middle * Math.SQRT2)) * STEPS));
      steps[step] = `${steps[step] ?? ''}M${String(col + 0.04)} ${String(row + 0.5)}a.46 .46 0 1 0 .92 0a.46 .46 0 1 0 -.92 0`;
    }
  }
  return { size, steps, half };
}

/** The three squares in the corners a reader looks for; drawn whole. */
const isEye = (row: number, col: number, size: number) => (row < 7 && (col < 7 || col >= size - 7)) || (row >= size - 7 && col < 7);

/** A QR code to scan with another phone, the rings in its middle; dark on white whatever the mode, with a quiet zone. */
export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const { size, steps, half } = useMemo(() => qrDots(text), [text]);
  const middle = size / 2;
  const scale = (2 * half.x) / 250;
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`${String(-EDGE)} ${String(-EDGE)} ${String(size + 2 * EDGE)} ${String(size + 2 * EDGE)}`}>
      <rect x={-EDGE} y={-EDGE} width={size + 2 * EDGE} height={size + 2 * EDGE} fill="#fff" />
      {steps.map((path, step) => (
        <path key={step} className="qr-step" d={path} fill="#000" style={{ animationDelay: `${String(120 + step * 32)}ms`, transformOrigin: `${String(middle)}px ${String(middle)}px` }} />
      ))}
      {[[0, 0], [size - 7, 0], [0, size - 7]].map(([x = 0, y = 0]) => (
        <g key={`${String(x)}-${String(y)}`} transform={`translate(${String(x)} ${String(y)})`}>
          <rect x="0.5" y="0.5" width="6" height="6" rx="1.7" fill="none" stroke="#000" />
          <rect x="2" y="2" width="3" height="3" rx="0.9" fill="#000" />
        </g>
      ))}
      <g transform={`translate(${String(middle - 125 * scale)} ${String(middle - 60 * scale)}) scale(${String(scale)})`} fill="none" strokeWidth="10">
        {RINGS_ON_WHITE.map(([x, y, colour]) => (
          <circle key={colour} cx={x} cy={y} r="34" stroke={colour} />
        ))}
      </g>
    </svg>
  );
}

/** The rings as on the logo, in their colours on white: the ticket is white in dark mode too. */
const RINGS_ON_WHITE = [
  [45, 45, '#0081c8'],
  [125, 45, '#1c1c1e'],
  [205, 45, '#ee334e'],
  [85, 75, '#fcb131'],
  [165, 75, '#00a651'],
] as const;

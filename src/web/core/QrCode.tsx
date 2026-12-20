import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** The dark squares of a QR code for `text`, as one SVG path, with the module count. */
export function qrPath(text: string): { readonly size: number; readonly path: string } {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (code.isDark(row, col)) path += `M${String(col)} ${String(row)}h1v1h-1z`;
  return { size, path };
}

/** NFR-UX-008: a QR code to scan with another phone; dark on white whatever the mode, with a quiet zone. */
export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const { size, path } = useMemo(() => qrPath(text), [text]);
  const edge = 4;
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`${String(-edge)} ${String(-edge)} ${String(size + 2 * edge)} ${String(size + 2 * edge)}`} shapeRendering="crispEdges">
      <rect x={-edge} y={-edge} width={size + 2 * edge} height={size + 2 * edge} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

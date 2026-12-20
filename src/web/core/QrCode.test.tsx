// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QrCode, qrPath } from './QrCode.tsx';

afterEach(cleanup);

describe('NFR-UX-008: a QR code of the invitation link', () => {
  const link = 'https://leseringe.de/join#abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

  it('encodes the whole link in a square of modules, the same each time', () => {
    const { size, path } = qrPath(link);
    // A link of this length needs version 5 or more (37 modules or more) at level M.
    expect(size).toBeGreaterThanOrEqual(37);
    expect((size - 17) % 4).toBe(0);
    expect(path.length).toBeGreaterThan(0);
    expect(qrPath(link)).toEqual({ size, path });
    expect(qrPath(`${link}x`).path).not.toBe(path);
  });

  it('is drawn dark on white with a quiet zone, named for screen readers', () => {
    render(<QrCode text={link} label="QR code of the invitation link" />);
    const svg = screen.getByRole('img', { name: 'QR code of the invitation link' });
    const { size } = qrPath(link);
    expect(svg.getAttribute('viewBox')).toBe(`-4 -4 ${String(size + 8)} ${String(size + 8)}`);
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
  });
});

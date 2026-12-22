// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QrCode, qrDots } from './QrCode.tsx';

afterEach(cleanup);

describe('NFR-UX-008: a QR code of the invitation link', () => {
  const link = 'https://leseringe.de/join#abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

  it('encodes the whole link in a square of dots, the same each time', () => {
    const { size, steps } = qrDots(link);
    // A link of this length needs version 8 or more (49 modules or more) at level H.
    expect(size).toBeGreaterThanOrEqual(49);
    expect((size - 17) % 4).toBe(0);
    expect(qrDots(link).steps).toEqual(steps);
    expect(qrDots(`${link}x`).steps).not.toEqual(steps);
  });

  it('FR-GROUP-014: the rings take far less than the 30% the code can do without', () => {
    const { size, half } = qrDots(link);
    expect(((2 * half.x + 1) * (2 * half.y + 1)) / size ** 2).toBeLessThan(0.08);
  });

  it('is drawn dark on white with a quiet zone, named for screen readers', () => {
    render(<QrCode text={link} label="QR code of the invitation link" />);
    const svg = screen.getByRole('img', { name: 'QR code of the invitation link' });
    const { size } = qrDots(link);
    expect(svg.getAttribute('viewBox')).toBe(`-4 -4 ${String(size + 8)} ${String(size + 8)}`);
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
  });
});

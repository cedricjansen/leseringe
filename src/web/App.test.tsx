// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';
import type { WebRegistry } from './core/module.ts';

const registry: WebRegistry = [
  { name: 'board', screens: [{ id: 'activity', component: () => <p>board screen</p> }] },
  { name: 'map', screens: [{ id: 'map', component: () => <p>map screen</p> }] },
];

afterEach(cleanup);

describe('NFR-CFG-001: the frontend shows only enabled modules', () => {
  it('renders screens of the modules the server reports', async () => {
    render(<App registry={registry} loadInfo={async () => ({ version: '1.0.0-abcdef0', modules: ['board'] })} />);
    expect(await screen.findByText('board screen')).toBeTruthy();
    expect(screen.queryByText('map screen')).toBeNull();
  });
});

import type { ComponentType } from 'react';

export interface Screen {
  /** Unique within the app, used in the address and as the tab key. */
  readonly id: string;
  readonly component: ComponentType;
}

/**
 * The screens of a feature module. Its name matches the server module of the same name;
 * the screens show only while that module is enabled in config/app.yaml (NFR-CFG-001).
 */
export interface WebModule {
  readonly name: string;
  readonly screens: readonly Screen[];
}

export type WebRegistry = readonly WebModule[];

/** Screens of the modules the server reports as enabled, in registry order. */
export function enabledScreens(registry: WebRegistry, enabledModules: readonly string[]): Screen[] {
  return registry.filter((m) => enabledModules.includes(m.name)).flatMap((m) => m.screens);
}

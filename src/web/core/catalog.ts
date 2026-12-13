import { buildCatalog, type Messages } from './i18n.ts';

/** Every language file of the core and the modules, bundled at build time. */
export const catalog = buildCatalog(
  import.meta.glob<Messages>(['../i18n/*.json', '../modules/*/i18n/*.json'], { eager: true, import: 'default' }),
);

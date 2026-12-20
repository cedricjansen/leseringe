import { expect, test } from '@playwright/test';
import { finishBook, openSettings, signUp, startBook } from './helpers.ts';

test('NFR-I18N-003: Spanish (Mexico) is offered, every screen speaks it, dates in Mexican format', async ({ page }) => {
  await signUp(page, 'Ada');
  await finishBook(page, await startBook(page, { title: 'Pedro Páramo', ring: 'americas' }), { rating: 5 });
  await openSettings(page);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('es');
  await expect(page.getByRole('combobox', { name: 'Idioma' })).toHaveValue('es');

  const tabs = page.getByRole('navigation', { name: 'Pantallas' });
  for (const name of ['Actividad', 'Mapa', 'Agregar', 'Grupo', 'Yo']) await expect(tabs.getByRole('button', { name, exact: true }).or(tabs.getByRole('button', { name: new RegExp(`^${name}`) })).first()).toBeVisible();
  await page.goto('/activity');
  await expect(page.getByRole('heading', { level: 1, name: 'Actividad' })).toBeVisible();
  await expect(page.getByText('terminó un libro').first()).toBeVisible();
  // The month heading in Mexican Spanish.
  const month = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(new Date());
  await expect(page.getByRole('heading', { name: month })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Ada completó su primer anillo' })).toBeVisible();
});

test.describe('a phone set to Spanish', () => {
  test.use({ locale: 'es-MX' });
  test('NFR-I18N-003: opens in Spanish by itself', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Iniciar sesión' }).or(page.getByText('Iniciar sesión')).first()).toBeVisible();
  });
});

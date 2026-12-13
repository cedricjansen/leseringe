import type { WebModule } from '../../core/module.ts';
import { AddScreen } from './AddScreen.tsx';

/** Books (T10): the Add tab. */
export const booksWebModule: WebModule = { name: 'books', screens: [{ tab: 'add', component: AddScreen }] };

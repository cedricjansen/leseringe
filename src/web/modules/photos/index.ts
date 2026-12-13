import type { WebModule } from '../../core/module.ts';
import { PhotoSection } from './PhotoSection.tsx';
import { photoStore } from './store.ts';

/** Profile photos (T17, FR-PROF-002): the photo on the Me screen and in every Avatar. */
export const photosWebModule: WebModule = {
  name: 'photos',
  screens: [],
  meSection: PhotoSection,
  photos: photoStore,
};

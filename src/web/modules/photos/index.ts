import type { WebModule } from '../../core/module.ts';
import { ProfilePhoto } from './ProfilePhoto.tsx';
import { photoStore } from './store.ts';

/** Profile photos (T17, FR-PROF-002): the photo in "Edit profile" (FR-ACC-006) and in every Avatar. */
export const photosWebModule: WebModule = {
  name: 'photos',
  screens: [],
  profilePhoto: ProfilePhoto,
  photos: photoStore,
};

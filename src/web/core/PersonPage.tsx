import type { ReactNode } from 'react';
import { Avatar } from './avatar.tsx';
import { useI18n } from './i18n.ts';
import { goToTab, openPerson, type PersonRef } from './navigate.ts';
import { NavBar } from './NavBar.tsx';
import { usePersonViews, useSession } from './session.ts';

/** FR-PROF-001, FR-PROF-007: a person's profile over the current screen, from the module that offers it. */
export function PersonPage({ person, back }: { readonly person: PersonRef; readonly back: { readonly label: string; readonly onClick: () => void } }) {
  const views = usePersonViews();
  if (!views) return null;
  return (
    <div className="book-page">
      <NavBar back={back} title={person.displayName} />
      <div className="person-head">
        <Avatar user={person} size="large" />
      </div>
      <views.Profile userId={person.id} />
    </div>
  );
}

/**
 * FR-PROF-007: a person's photo that opens their profile; one's own opens the Me tab. Without a
 * module showing people it is just the photo. `children` (e.g. the name) become part of the button.
 */
export function PersonPhoto({
  user,
  onPerson = openPerson,
  children,
}: {
  readonly user: { readonly id: string; readonly displayName: string };
  readonly onPerson?: ((person: { readonly id: string; readonly displayName: string }) => void) | undefined;
  readonly children?: ReactNode;
}) {
  const { t } = useI18n();
  const { user: me } = useSession();
  const views = usePersonViews();
  if (!views) {
    return (
      <>
        <Avatar user={user} />
        {children}
      </>
    );
  }
  const own = user.id === me.id;
  return (
    <button type="button" className="person-photo" aria-label={own ? t('person.openOwn') : t('person.open', { name: user.displayName })} onClick={() => (own ? goToTab('me') : onPerson(user))}>
      <Avatar user={user} />
      {children}
    </button>
  );
}

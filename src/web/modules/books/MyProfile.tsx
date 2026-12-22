import { useEffect, useState } from 'react';
import { openBook } from '../../core/navigate.ts';
import { useMePages, useSession } from '../../core/session.ts';
import { EditPage, FinishPage } from './BookPages.tsx';
import { onBooksChanged, takeFinished } from './data.ts';
import { ProfileView } from './ProfileView.tsx';
import { UpNext } from './UpNext.tsx';
import { WhatsNext } from './WhatsNext.tsx';
import type { Book } from './types.ts';

/**
 * FR-PROF-001: one's own profile at the top of the Me screen. A book being read opens
 * "finish"; a finished one opens "edit" (FR-BOOK-008).
 */
export function MyProfile() {
  const { user } = useSession();
  const pages = useMePages();
  // FR-PROF-005: the book just finished, also when that happened over this very screen.
  const [finished, setFinished] = useState(takeFinished);
  const [changes, setChanges] = useState(0);
  useEffect(
    () =>
      onBooksChanged(() => {
        const next = takeFinished();
        if (next) setFinished(next);
        setChanges((n) => n + 1);
      }),
    [],
  );
  const open = (book: Book) => pages.open(book.status === 'started' ? <FinishPage book={book} /> : <EditPage book={book} />);
  return (
    <ProfileView
      userId={user.id}
      celebrate={finished}
      changes={changes}
      onOpen={open}
      whenNotReading={<WhatsNext />}
      upNext={<UpNext />}
    />
  );
}

/** FR-PROF-001, FR-PAGE-001: another person's profile (only people sharing a group); a book opens its page. */
export function PersonProfile({ userId }: { readonly userId: string }) {
  return <ProfileView userId={userId} onOpen={(book) => openBook({ bookId: book.id })} />;
}

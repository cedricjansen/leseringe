import { useState } from 'react';
import { openBook } from '../../core/navigate.ts';
import { useMePages, useSession } from '../../core/session.ts';
import { EditPage, FinishPage } from './BookPages.tsx';
import { takeFilled } from './data.ts';
import { ProfileView } from './ProfileView.tsx';
import { WhatsNext } from './WhatsNext.tsx';
import type { Book } from './types.ts';

/**
 * FR-PROF-001: one's own profile at the top of the Me screen. A book being read opens
 * "finish"; a finished one opens "edit" (FR-BOOK-008).
 */
export function MyProfile() {
  const { user } = useSession();
  const pages = useMePages();
  // A ring filled by the book just finished swells in once (FR-RING-002).
  const [pop] = useState(takeFilled);
  const [filledNow, setFilledNow] = useState<readonly string[]>([]);
  const open = (book: Book) => pages.open(book.status === 'started' ? <FinishPage book={book} ringFilled={filledNow.includes(book.ring)} /> : <EditPage book={book} />);
  return (
    <ProfileView
      userId={user.id}
      pop={pop}
      onOpen={open}
      onLoaded={(profile) => setFilledNow(profile.season === profile.seasons[0] ? profile.rings : [])}
      whenNotReading={<WhatsNext />}
    />
  );
}

/** FR-PROF-001, FR-PAGE-001: another person's profile (only people sharing a group); a book opens its page. */
export function PersonProfile({ userId }: { readonly userId: string }) {
  return <ProfileView userId={userId} onOpen={(book) => openBook({ bookId: book.id })} />;
}

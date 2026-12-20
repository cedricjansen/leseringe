import { useState } from 'react';

/** A book's cover, loaded through the app (NFR-SEC-011); without one, a cover made from the title (FR-BOOK-001). */
export function BookCover({
  title,
  ring,
  coverUrl,
  small = false,
  large = false,
}: {
  readonly title: string;
  readonly ring?: string | null;
  readonly coverUrl?: string | null;
  readonly small?: boolean;
  /** FR-PAGE-002: the book page's own cover. */
  readonly large?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const className = `cover${small ? ' small' : ''}${large ? ' large' : ''}${ring ? ` cover-${ring}` : ''}`;
  if (coverUrl && !broken) {
    return <img className={className} src={`/api/books/cover?src=${encodeURIComponent(coverUrl)}`} alt="" loading="lazy" onError={() => setBroken(true)} />;
  }
  return (
    <span className={`${className} made`} aria-hidden="true">
      {title}
    </span>
  );
}

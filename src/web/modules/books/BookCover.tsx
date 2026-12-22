import { useState } from 'react';

/** FR-BOOK-018: a cover photographed by a reader, "photo:<id>", kept by the app itself. */
const PHOTO = 'photo:';
export const isCoverPhoto = (coverUrl: string): boolean => coverUrl.startsWith(PHOTO);
const addressOf = (coverUrl: string) =>
  isCoverPhoto(coverUrl) ? `/api/books/covers/${encodeURIComponent(coverUrl.slice(PHOTO.length))}` : `/api/books/cover?src=${encodeURIComponent(coverUrl)}`;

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
    return <img className={className} src={addressOf(coverUrl)} alt="" loading="lazy" onError={() => setBroken(true)} />;
  }
  return (
    <span className={`${className} made`} aria-hidden="true">
      {title}
    </span>
  );
}

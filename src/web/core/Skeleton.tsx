import type { ReactNode } from 'react';
import { useI18n } from './i18n.ts';

/**
 * NFR-UX-003: grey shapes of what is coming, while it loads. Screen readers hear "Loading" once;
 * the shapes themselves are hidden from them.
 */
export function Skeleton({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  const { t } = useI18n();
  return (
    <div className={`skeleton${className ? ` ${className}` : ''}`} role="status" aria-busy="true" aria-label={t('app.loading')}>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export type BoneShape = 'line' | 'short' | 'title' | 'avatar' | 'avatar-large' | 'cover' | 'cover-small' | 'pill' | 'switch';

/** One grey shape. */
export function Bone({ shape = 'line' }: { readonly shape?: BoneShape }) {
  return <span className={`bone bone-${shape}`} />;
}

/** A list row as most lists have it: an optional picture and two lines. */
export function BoneRow({ lead, end }: { readonly lead?: BoneShape; readonly end?: BoneShape }) {
  return (
    <div className="row">
      {lead && <Bone shape={lead} />}
      <span className="grow bone-lines">
        <Bone shape="title" />
        <Bone shape="short" />
      </span>
      {end && <Bone shape={end} />}
    </div>
  );
}

/** A list of `count` rows. */
export function BoneList({ count, lead, end }: { readonly count: number; readonly lead?: BoneShape; readonly end?: BoneShape }) {
  return (
    <div className="list">
      {Array.from({ length: count }, (_, i) => (
        <BoneRow key={i} {...(lead ? { lead } : {})} {...(end ? { end } : {})} />
      ))}
    </div>
  );
}

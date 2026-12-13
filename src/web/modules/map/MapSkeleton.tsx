import { Bone, Skeleton } from '../../core/Skeleton.tsx';

/** NFR-UX-003: sea and grey land while the map library and the countries load. */
export function MapSkeleton() {
  return (
    <Skeleton className="map-skeleton">
      <span className="bone land-1" />
      <span className="bone land-2" />
      <span className="bone land-3" />
      <span className="bone land-4" />
      <Bone shape="short" />
    </Skeleton>
  );
}

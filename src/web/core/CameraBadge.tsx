export const Camera = ({ size }: { readonly size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 8h4l1.6-2.5h6.8L17 8h4v11H3z" />
    <circle cx="12" cy="13" r="3.6" />
  </svg>
);

/** FR-ACC-006: the camera on a photo that can be changed; the button or label around it does the work. */
export function CameraBadge() {
  return (
    <span className="camera-badge" aria-hidden="true">
      <Camera size={18} />
    </span>
  );
}

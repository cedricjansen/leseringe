/**
 * Shown while something loads (NFR-UI-001): an open ring that chases its own end and slowly
 * passes through the five ring colours. The motion is in styles.css (.spinner).
 */
export function Spinner({ label }: { readonly label: string }) {
  return (
    <span className="spinner" role="status" aria-label={label}>
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle cx="24" cy="24" r="20" />
      </svg>
    </span>
  );
}

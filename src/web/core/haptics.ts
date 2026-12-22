/**
 * NFR-UX-009: a short vibration, a "nudge". Browsers with the Vibration API use it; Safari on
 * iPhone has none, but since iOS 18 toggling a switch control gives a light tick, so a hidden
 * one is toggled. Where neither exists, nothing happens. Must be called from a touch or click.
 */
export function nudge(ms = 12): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms);
    return;
  }
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.appendChild(input);
  document.body.appendChild(label);
  label.click();
  label.remove();
}

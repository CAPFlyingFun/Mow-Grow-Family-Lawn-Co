// ============================================================================
// dom.ts: TWO LITTLE PAGE HELPERS the business's screens share (economyUi.ts, phoneUi.ts, mapView.ts's buttons).
// Moved here from economyUi.ts in Phase 2 (2026-11-28) when the 📱 phone needed them too: one copy, not two.
// ============================================================================

/** A new element of `tag` with class `cls`, put at the end of `parent`. */
export function make(tag: string, cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
}

/** A button with words on it (type "button", so it never sends a form). */
export function button(cls: string, text: string, parent: HTMLElement, label?: string): HTMLButtonElement {
  const b = make('button', cls, parent) as HTMLButtonElement;
  b.type = 'button';
  b.textContent = text;
  if (label) b.setAttribute('aria-label', label);
  return b;
}

/**
 * A TAP that answers as the finger lands, even while another finger holds the MOVE stick (a phone sends no `click`
 * for a second finger's tap). Copied from GDM's `tapButton` (vendor/gdm/src/ui/hud.ts, GDM commit c07b6b0;
 * Joshua, 2026-11-17: "While moving holding the joystick forward, I can't switch between cameras"): the phone's own
 * click that follows a one-finger tap is ignored, a click with no finger behind it (the keyboard) is answered.
 */
export function tapButton(target: HTMLElement, tap: () => void): void {
  let answeredAt = -Infinity;
  target.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    answeredAt = performance.now();
    event.stopPropagation(); // (a tap on our piece never also turns the camera)
    tap();
  });
  target.addEventListener('click', (event) => {
    if (event.detail === 0 && performance.now() - answeredAt > 700) tap();
  });
}

/**
 * A TAP ON A BUTTON INSIDE A LIST THAT SCROLLS (the phone's ACCEPT / DECLINE, PRINT...): answered when the finger
 * LIFTS, and only if it did not move more than a few pixels. `tapButton` answers as the finger lands, which is right
 * for the HUD's own buttons but wrong here: a thumb that lands on ACCEPT to scroll the list would accept the job.
 * Each finger is followed by its own id, so it still works with a thumb on the MOVE stick.
 */
export function tapInList(target: HTMLElement, tap: () => void): void {
  const down = new Map<number, { x: number; y: number; t: number }>();
  target.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
  });
  target.addEventListener('pointerup', (e) => {
    const d = down.get(e.pointerId);
    down.delete(e.pointerId);
    if (!d) return;
    e.stopPropagation();
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 10 && performance.now() - d.t < 800) tap();
  });
  // (the list took the finger to scroll: no tap)
  target.addEventListener('pointercancel', (e) => { down.delete(e.pointerId); });
  // (the keyboard: Enter or Space gives a click with no finger behind it)
  target.addEventListener('click', (e) => { if (e.detail === 0) tap(); });
}

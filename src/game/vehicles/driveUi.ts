// ============================================================================
// driveUi.ts: THE DRIVE BADGE, one small chip at the top left (Phase 2, 2026-11-28), in GDM's look (driveUi.css):
//   DRIVING        the speed (km/h, as a dashboard), and a note when it can't climb ("Too steep!") or is off the road
//   AUTO-TRAVEL    🛻 where it is going, the ETA counting down, ⏩ SPEED UP (spends an earned speed-up: how many they
//                  have is stream A's, handed in as `speedUps`) and ↩ RECALL (Lords Mobile style: GAME_DESIGN.md 8)
//   nothing        hidden
// It is redrawn only when what it shows changes (a phone pays more for touching the page than for the sums), at most
// 4 times a second. Settings -> Edit controls moves and sizes it (`DRIVE_CONTROLS`, id mgDrive).
// ============================================================================
import './driveUi.css';

/** The piece, for GDM's Edit controls (layoutEditor.ts `addControls`). */
export const DRIVE_CONTROLS = [{ id: 'mgDrive', selector: '.mg-drive', label: 'Driving (speed, auto-travel ETA)', whenNeeded: true }] as const;

/** What the badge shows this frame. */
export type DriveView =
  | { kind: 'driving'; speed: number; note?: string }
  | { kind: 'travel'; to: string; etaText: string; speedUps: number; returning: boolean }
  | null;

const REFRESH = 0.25;

export class DriveBadge {
  readonly el: HTMLElement;
  private shown = '';
  private wait = 0;

  /** `onSpeedUp` / `onRecall`: the buttons (the game spends a speed-up, or recalls the drive). */
  constructor(host: HTMLElement, private readonly onSpeedUp: () => void, private readonly onRecall: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'mg-drive';
    this.el.hidden = true;
    // (what Edit controls shows before anything is driven)
    this.el.innerHTML = '<span class="mg-drive-speed">0<small>km/h</small></span>';
    host.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.act === 'speed') this.onSpeedUp();
      else if (b.dataset.act === 'recall') this.onRecall();
    });
  }

  /** Each frame: what to show (null: hidden). */
  update(dt: number, view: DriveView): void {
    this.wait -= dt;
    if (this.wait > 0 && view !== null && this.shown !== '') return;
    this.wait = REFRESH;
    const html = view ? driveHtml(view) : '';
    if (html === this.shown) return;
    this.shown = html;
    this.el.hidden = !view;
    if (view) this.el.innerHTML = html;
  }
}

/** The badge's inside, from what it shows (pure: it can be tried in node). */
export function driveHtml(v: NonNullable<DriveView>): string {
  if (v.kind === 'driving') {
    const kmh = Math.round(Math.abs(v.speed) * 3.6);
    return `<span class="mg-drive-speed">${v.speed < -0.05 ? 'R ' : ''}${kmh}<small>km/h</small></span>${v.note ? `<span class="mg-drive-note">${v.note}</span>` : ''}`;
  }
  const where = v.returning ? 'Coming home' : `To ${v.to}`;
  return `<span>🛻 ${where} · ${v.etaText}</span>`
    + `<button class="mg-drive-btn" data-act="speed"${v.speedUps > 0 ? '' : ' disabled'}>⏩ SPEED UP${v.speedUps > 0 ? ` ×${v.speedUps}` : ''}</button>`
    + (v.returning ? '' : '<button class="mg-drive-btn" data-act="recall">↩ RECALL</button>');
}

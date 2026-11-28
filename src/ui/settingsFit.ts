// ============================================================================
// settingsFit.ts: GDM'S OWN SETTINGS PANEL, FITTED TO MOW & GROW.
//
// Joshua, 2026-11-28: "Can you fix the new game's settings to match exactly as well as the UI and customization
// HUD?"; then "Can you add all the other settings first? Have it smart where if something is unavailable it will be
// grayed out". So the ⚙ opens GDM's very panel (vendor/gdm/src/ui/hud.ts makes it, in its own look: hud.css), EVERY
// row of it, with Settings -> Edit controls under it (GDM's layoutEditor.ts). GDM's files are never changed here
// (vendor/README.md), so this file takes the finished panel and:
//   - GREYS OUT what this game cannot do yet (`UNAVAILABLE`, each with why): the row is dimmed as GDM dims the other
//     body's rows (hud.css `.is-off`), its list, slider or buttons switched off, and the reason added to its note.
//     When Mow & Grow gains one (shadows, its own sky, the mind...), take it out of the list and wire it in main.ts;
//   - says where a note of GDM's is not true here (a few notes are written again for this game);
//   - ADDS this game's own rows in GDM's look (the same tags and classes as hud.ts makes): the 1 m ground in WORLD,
//     MOW & GROW TESTS (the free camera, places, its speeds), Clear saved files (this game's own), and the version line
//     at the bottom (GDM's versionTag.ts look).
// Every row that is not greyed is wired up live by main.ts (`onGraphicsChange`), as GDM's main.ts wires it.
//
// IF GDM'S PANEL CHANGES (a newer copy in vendor/): a row named here that is not found is reported once in the
// console ("[settings] not found: ..."), so a renamed row is noticed and this list brought up to date.
// ============================================================================

/**
 * WHAT MOW & GROW CANNOT DO YET, greyed out with the reason shown under it. A row's words as GDM's panel starts it
 * (a label's first <span>, or a part's heading as 'part NAME', or a test button's words as 'button WORDS').
 */
const UNAVAILABLE: Record<string, string> = {
  // WORLD: GDM's island, sky and ground are drawn by GDM's island code; Mow & Grow draws its own (src/terrain/, world/)
  'Map': 'Mow & Grow has one map: the island, starting at Wailua.',
  'World textures': 'Mow & Grow\'s ground is drawn in colours, without pictures, for now.',
  'Ground': 'Mow & Grow draws its own ground (src/terrain/): its colours come later.',
  'Sky': 'Mow & Grow\'s sky is a plain colour for now; GDM\'s sky by code comes later.',
  'Time of day': 'No day and night in Mow & Grow yet (the sky above): the game clock still runs (Game speed).',
  'Sky event': 'Comes with the sky.',
  'Clouds': 'Comes with the sky.',
  'Island grid': 'Mow & Grow streams its own ground in chunks (the 1 m square, a 14 km region and the whole island).',
  'Rivers & lakes': 'The waterways come later (Mow & Grow\'s build order: roads, houses, then waterways).',
  'Landscaping': 'Trees and plants come later.',
  // HEROINE
  'Outfit': 'Kimberly and Mark each have one look for now (Joshua\'s Character Builder export).',
  'Catsuit style': 'Only for GDM\'s catsuits.',
  'Body': 'Mow & Grow uses GDM\'s fast body only.',
  'Suit fabric': 'Only for GDM\'s Shadow Operative catsuit.',
  'Shadows': 'No shadows in Mow & Grow yet.',
  // COMBAT (and GDM's Visual body's Skin row, which sits in it), THE WEAPON TABLE
  'part COMBAT': 'No guns in Mow & Grow.',
  'part WEAPON TABLE': 'No guns in Mow & Grow.',
  // FOOD & DRINK
  'button Must go now': 'The 🚽 button and its countdown come later: Bathroom empties them now.',
  'button Restock fridge': 'No house, fridge or pantry yet.',
  // TEST TOOLS
  'button Hit dome -25': 'No dome in Mow & Grow.',
  'button Shatter': 'No dome in Mow & Grow.',
  'button Repair all': 'No dome in Mow & Grow.',
  'Ground colours (base · accent)': 'The colours of GDM\'s island ground; Mow & Grow\'s ground has its own.',
  'AI thoughts': 'Their minds come later (GDM\'s household minds, given lawn work).',
  'Knee pillow': 'No beds yet.',
};

/**
 * The rows that work here but are chosen as she is MADE (GDM changes them while it runs, its outfit change; Mow & Grow
 * makes the couple again by starting over): picking one reloads the game (main.ts), and their notes say so.
 */
export const RELOAD_KEYS = ['skinTexture', 'faceLocks', 'hairStrands', 'sharpParts', 'liveBody'] as const;

/** A choice for one of our rows: what is shown, and what is kept. */
export type Choice<T> = readonly [string, T];

const missing: string[] = [];

/** The panel's direct children, in order. */
const kids = (panel: HTMLElement): HTMLElement[] => [...panel.children] as HTMLElement[];

/** A row of GDM's by the words it starts with (a label's first <span>, or the outfit block's title). */
function row(panel: HTMLElement, text: string): HTMLElement | null {
  for (const el of kids(panel)) {
    const span = el.querySelector(':scope > span');
    if (span && span.textContent?.trim() === text) return el;
  }
  missing.push(text);
  return null;
}

/** The note (<small class="gd-note">) right after an element, if there is one. */
function noteAfter(el: Element | null): HTMLElement | null {
  const next = el?.nextElementSibling as HTMLElement | null;
  return next && next.matches('small.gd-note') ? next : null;
}

/** A part's heading (WORLD, HEROINE...): GDM's <h2 class="gd-settings-part">. */
function heading(panel: HTMLElement, title: string): HTMLElement | null {
  const h = kids(panel).find((el) => el.matches('h2.gd-settings-part') && el.textContent?.trim() === title) ?? null;
  if (!h) missing.push(`part ${title}`);
  return h;
}

/** Dim an element and switch off what it holds (lists, sliders, buttons, colour pickers). */
function off(el: Element, reason: string): void {
  el.classList.add(el.matches('label.gd-choice') ? 'is-off' : 'mg-off');
  (el as HTMLElement).title = reason;
  for (const c of el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('select, input, button')) c.disabled = true;
  if (el.matches('button')) (el as HTMLButtonElement).disabled = true;
}

/** The reason, under a greyed row (in its note, or a note of its own). */
function why(after: Element, reason: string): void {
  const note = noteAfter(after);
  const text = `Not in Mow & Grow yet: ${reason}`;
  if (note) {
    const tag = document.createElement('span');
    tag.className = 'mg-why';
    tag.textContent = ` ${text}`;
    note.appendChild(tag);
  } else {
    const small = document.createElement('small');
    small.className = 'gd-note';
    const tag = document.createElement('span');
    tag.className = 'mg-why';
    tag.textContent = text;
    small.appendChild(tag);
    after.after(small);
  }
}

/** GREY OUT one entry of `UNAVAILABLE`: a row, a whole part, or a test button. */
function greyOut(panel: HTMLElement, name: string, reason: string): void {
  if (name.startsWith('part ')) {
    const h = heading(panel, name.slice(5));
    if (!h) return;
    h.classList.add('mg-off');
    let el = h.nextElementSibling;
    while (el && !el.matches('h2.gd-settings-part')) { off(el, reason); el = el.nextElementSibling; }
    // (the reason once, under the heading)
    const small = document.createElement('small');
    small.className = 'gd-note';
    const tag = document.createElement('span');
    tag.className = 'mg-why';
    tag.textContent = `Not in Mow & Grow yet: ${reason}`;
    small.appendChild(tag);
    h.after(small);
    return;
  }
  if (name.startsWith('button ')) {
    const words = name.slice(7);
    const b = [...panel.querySelectorAll<HTMLButtonElement>('.gd-debug-row > button')].find((x) => x.textContent?.trim() === words);
    if (!b) { missing.push(name); return; }
    off(b, reason);
    return;
  }
  const el = row(panel, name);
  if (!el) return;
  off(el, reason);
  why(el, reason);
}

/** Say something else in the note after a row (or after a part's heading's first row of buttons). */
function renote(el: Element | null, text: string): void {
  const note = noteAfter(el);
  if (note) note.textContent = text;
}

// ---- making our own rows in GDM's look (hud.ts `choiceRow`, the debug rows, the version line) ----------------------

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** Where our rows go: before `at` (null: the end of the panel). */
export class Rows {
  constructor(private readonly panel: HTMLElement, private at: Element | null) {}
  private put(el: HTMLElement): HTMLElement { this.panel.insertBefore(el, this.at); return el; }
  /** A part's heading (GDM's gold letters). */
  part(title: string): void { this.put(make('h2', 'gd-settings-part', title)); }
  /** A row with a drop-down list, as GDM's `choiceRow`. */
  choice<T>(label: string, choices: readonly Choice<T>[], now: T, change: (value: T) => void): HTMLSelectElement {
    const line = this.put(make('label', 'gd-choice'));
    line.appendChild(make('span', '', label));
    const list = make('select', '');
    choices.forEach(([text, value], i) => {
      const option = make('option', '', text);
      option.value = String(i);
      if (value === now) option.selected = true;
      list.appendChild(option);
    });
    list.addEventListener('change', () => change(choices[Number(list.value)][1]));
    line.appendChild(list);
    return list;
  }
  /** A row of buttons, as GDM's test buttons; each returned to be lit or renamed. */
  buttons(items: readonly (readonly [string, () => void])[], className = ''): HTMLButtonElement[] {
    const line = this.put(make('div', `gd-debug-row${className ? ` ${className}` : ''}`));
    return items.map(([text, tap]) => {
      const b = make('button', 'gd-button', text);
      b.type = 'button';
      b.addEventListener('click', tap);
      line.appendChild(b);
      return b;
    });
  }
  /** A note under a row, GDM's small grey words. */
  note(text: string, className = ''): void { this.put(make('small', `gd-note${className ? ` ${className}` : ''}`, text)); }
}

export interface FitOptions {
  /** This game's version line ("Mow & Grow v0.7.0 · build ..."), the last thing in the panel. */
  version: string;
  /** Clear saved files (TEST TOOLS): this game's own (its stores on the phone), not GDM's. */
  clearSaved: () => void;
}

/**
 * Fit GDM's Settings panel to this game. Returns where our own rows go: `world` (in WORLD, after GDM's rows) and
 * `tests` (our tests, before TEST TOOLS).
 */
export function fitSettings(panel: HTMLElement, options: FitOptions): { world: Rows; tests: Rows } {
  // THE KEY, once, at the top: what grey means here
  const top = panel.querySelector(':scope > label');
  if (top) {
    const key = make('small', 'gd-note', 'Greyed out: Galaxy Defenders\' settings that Mow & Grow doesn\'t have yet (each says why). They come alive as the game gets them.');
    top.after(key);
  }
  for (const [name, reason] of Object.entries(UNAVAILABLE)) greyOut(panel, name, reason);
  // (the Visual body's Skin row sits in COMBAT in GDM's panel: greyed with it)
  // WORLD: our own rows after GDM's (before HEROINE)
  const world = new Rows(panel, heading(panel, 'HEROINE'));
  renote(row(panel, 'Game speed'), 'How fast game time runs for each real second: their stomachs and bladders, their sleepiness and sleep follow it; their walk, stamina, heart and breathing stay in real time. 6x is normal play (a game day in 4 hours); Stopped holds it still. Changes at once.');
  // HEROINE: the choices made as she is made reload the game here (RELOAD_KEYS)
  for (const name of ['Skin depth', 'Locks by her face', 'Hair strands', 'Sharp face, bust & belly', 'Live body']) {
    const note = noteAfter(row(panel, name));
    if (note) note.textContent = note.textContent!.replace(/It changes while you play \(a few seconds\)\.|Changing it remakes her while the game runs, as an outfit change does\./, 'Changing it reloads Mow & Grow (a few seconds).');
  }
  renote(row(panel, 'Character textures'), 'The largest her (and Mark\'s) outfit, skin depth and hair pictures are drawn (pixels; each step down is a quarter of the memory). It changes while you play (a few seconds).');
  renote(row(panel, 'Target FPS'), 'Detail is Kimberly\'s (Mark keeps his own light level, his face and hands sharper). Auto live: from 30% down to 1% by the frame rate (her face, bust, belly and hands kept sharp near the camera). Auto: up to 100%, lighter only if the frame rate needs it.');
  // PREGNANCY: her chart is Kimberly's own (full term at 130%)
  renote(row(panel, 'Pregnancy'), 'On: her belly stands for a week of her pregnancy (her own chart: full term at 130%), her baby kicks, and she tires sooner as it grows. Off: her belly is only her shape.');
  {
    const steps = [...panel.querySelectorAll<HTMLButtonElement>('.gd-debug-row > button')].find((b) => b.textContent?.includes('story event'));
    renote(steps?.parentElement ?? null, 'What a quest or story event does to her belly: one percent at a time (hold to keep going), up as she grows, down as she settles after the birth. Not pregnant, + makes her pregnant at the belly she has; at 0%, − makes her not pregnant.');
  }
  // FOOD & DRINK: what it does here
  {
    const sleep = [...panel.querySelectorAll<HTMLButtonElement>('.gd-debug-row > button')].find((b) => b.textContent?.trim() === 'Sleep 8 hours');
    renote(sleep?.parentElement ?? null, 'Close Settings to watch: the one you play eats or drinks over a few seconds, and the food or water bar and the belly rise with it. Make hungry / thirsty: the bar to 25%. Bathroom: they squat where they stand, held still (12 s with the bowels to go, else 5 s), and are emptied. Need to go: the bladder to the urge (350 mL), #2 the bowels (200 mL). Make tired: energy to 10% (only sleep brings it back). Sleep 8 hours: both of them sleep through 8 game hours where they stand.');
  }
  // TEST TOOLS: Clear saved files is this game's own (GDM's would clear GDM's), in the same place
  {
    const gdmFresh = [...panel.querySelectorAll<HTMLButtonElement>('.gd-debug-row > button')].find((b) => b.textContent?.trim() === 'Clear saved files');
    if (!gdmFresh) missing.push('button Clear saved files');
    else {
      const fresh = make('button', 'gd-button', 'Clear saved files');
      fresh.type = 'button';
      let armed = 0;
      fresh.addEventListener('click', () => {
        // (two taps, so it is never done by a slip of the finger: GDM's own way)
        if (!armed) {
          fresh.textContent = 'Tap again to clear';
          armed = window.setTimeout(() => { armed = 0; fresh.textContent = 'Clear saved files'; }, 3000);
          return;
        }
        window.clearTimeout(armed);
        fresh.textContent = 'Clearing…';
        options.clearSaved();
      });
      gdmFresh.replaceWith(fresh);
      renote(fresh.parentElement, 'Get wet: the one you play soaked (shiny skin for 2 minutes, then drying). Clear saved files: everything Mow & Grow keeps on this phone (the island, the Smiths, the builder\'s files, its code) is let go and the game starts again, downloading it all. Your settings are kept.');
    }
  }
  // OUR TESTS: before TEST TOOLS
  const tests = new Rows(panel, heading(panel, 'TEST TOOLS'));
  // THE VERSION LINE, last (GDM's versionTag.ts look; Edit controls goes above it)
  const line = make('div', 'gd-version', options.version);
  line.style.cssText = 'margin-top:10px;padding-top:8px;border-top:1px solid rgba(143,163,200,.25);font-size:11px;letter-spacing:.04em;color:#8fa3c8;';
  panel.appendChild(line);
  if (missing.length) console.warn(`[settings] not found in GDM's panel (vendor/gdm/src/ui/hud.ts changed?): ${missing.join(', ')}`);
  return { world, tests };
}

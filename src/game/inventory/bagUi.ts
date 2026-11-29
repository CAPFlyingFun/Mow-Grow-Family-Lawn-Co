// ============================================================================
// bagUi.ts: THE 🎒 BUTTON AND THE BAG'S PANEL (Joshua, 2026-11-28: "a personal inventory with a house key 🔑").
//
// IN GDM'S LOOK: the button is GDM's round HUD button (`.gd-button`'s look, as this game's 📱 is: game/ui/economy.css
// `.mg-btn`), the panel is GDM's fridge panel's look (world/home/foodPanel.css, copied from GDM's ui/foodPanel.css:
// navy glass, a teal line, a gold title, tiles with a big emoji picture). It shows the bag of whoever is PLAYED (🔄
// swaps it with them): each item a tile with how many; a tap on a tile says what it is for, under the tiles.
//
// Both are elements directly inside GDM's HUD root (`.gd-hud`), so Edit controls can move and size them, on their own
// tab (BAG_CONTROLS below, given a `group` by game.ts: Joshua's "sort under different tab layers").
// ============================================================================
import './bag.css';
import { tapButton } from '../ui/dom';
import type { BagOwner, Inventory, ItemSpec } from './inventory';

/** For Edit controls (game.ts: `addControls(BAG_CONTROLS.map((c) => ({ ...c, group: 'Bag' })))`). */
export const BAG_CONTROLS = [
  { id: 'mgBagButton', selector: '.mg-bag-btn', label: 'Bag button (🎒)' },
  { id: 'mgBag', selector: '.mg-bag', label: 'Bag (🎒 what each of them carries)', whenNeeded: true },
] as const;

const NAME: Record<BagOwner, string> = { kimberly: 'Kimberly', mark: 'Mark' };

export class BagUi {
  readonly button: HTMLButtonElement;
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly note: HTMLElement;
  private drawnFor: BagOwner | null = null;
  private drawnKey = '';

  constructor(layer: HTMLElement, private readonly inventory: Inventory, private readonly who: () => BagOwner) {
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'mg-btn mg-bag-btn';
    this.button.textContent = '🎒';
    this.button.setAttribute('aria-label', 'Bag');
    tapButton(this.button, () => (this.isOpen ? this.close() : this.open()));
    this.root = document.createElement('div');
    this.root.className = 'mg-bag';
    this.root.hidden = true;
    const head = document.createElement('div');
    head.className = 'mg-bag-head';
    this.title = document.createElement('div');
    this.title.className = 'mg-bag-title';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'mg-bag-close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '✕';
    tapButton(close, () => this.close());
    head.append(this.title, close);
    this.grid = document.createElement('div');
    this.grid.className = 'mg-bag-grid';
    this.note = document.createElement('div');
    this.note.className = 'mg-bag-note';
    this.root.append(head, this.grid, this.note);
    // (touches on the panel never reach the game behind it: GDM's food panel)
    for (const kind of ['pointerdown', 'pointermove', 'pointerup', 'touchstart'] as const) this.root.addEventListener(kind, (e) => e.stopPropagation());
    layer.appendChild(this.button);
    layer.appendChild(this.root);
    inventory.onChange((owner) => { if (this.isOpen && owner === this.who()) this.draw(true); });
  }

  get isOpen(): boolean { return !this.root.hidden; }

  open(): void {
    this.root.hidden = false;
    this.button.classList.add('is-on');
    this.note.textContent = 'Tap something to see what it is for.';
    this.draw(true);
  }

  close(): void {
    this.root.hidden = true;
    this.button.classList.remove('is-on');
  }

  /** Each frame (cheap): drawn again when the one played changes (🔄) while it is open. */
  update(): void {
    if (this.isOpen && this.who() !== this.drawnFor) this.draw(true);
  }

  private draw(force: boolean): void {
    const who = this.who(), list = this.inventory.list(who);
    const key = `${who}|${list.map((e) => `${e.item.id}:${e.count}`).join(',')}`;
    if (!force && key === this.drawnKey) return;
    this.drawnKey = key;
    this.drawnFor = who;
    this.title.textContent = `🎒 ${NAME[who]}'s bag`;
    this.grid.replaceChildren();
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'mg-bag-empty';
      empty.textContent = 'Nothing in it.';
      this.grid.appendChild(empty);
    }
    for (const { item, count } of list) this.grid.appendChild(this.tile(item, count));
  }

  private tile(item: ItemSpec, count: number): HTMLElement {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'mg-bag-tile';
    const pic = document.createElement('span');
    pic.className = 'mg-bag-pic';
    pic.textContent = item.emoji;
    const words = document.createElement('span');
    words.className = 'mg-bag-words';
    const name = document.createElement('span');
    name.className = 'mg-bag-name';
    name.textContent = item.name;
    const left = document.createElement('span');
    left.className = 'mg-bag-left';
    left.textContent = `×${count}`;
    words.append(name, left);
    tile.append(pic, words);
    tapButton(tile, () => { this.note.textContent = `${item.emoji} ${item.name}: ${item.about}`; });
    return tile;
  }
}

// ============================================================================
// homeUi.ts: THE HOME'S PIECE OF SCREEN: GDM's fridge and pantry panel (foodPanel.ts, copied), shown while someone has
// opened the fridge or the pantry (life.ts `panelAt`), a tile picked eaten there (life.ts `eat`).
//
// It is an element directly inside GDM's HUD root (`.gd-hud`), so Edit controls can move and size it on its own tab
// (HOME_CONTROLS, given a `group` by game.ts).
// ============================================================================
import './foodPanel.css';
import { FoodPanel } from './foodPanel';
import type { Home } from './home';
import type { Resident } from './life';

/** For Edit controls (game.ts: `addControls(HOME_CONTROLS.map((c) => ({ ...c, group: 'Home' })))`). */
export const HOME_CONTROLS = [
  { id: 'mgFood', selector: '.mg-food', label: 'Fridge and pantry (food and drinks)', whenNeeded: true },
] as const;

export class HomeUi {
  private readonly panel: FoodPanel;
  private openFor: string | null = null;

  constructor(layer: HTMLElement, private readonly home: Home, played: () => Resident) {
    this.panel = new FoodPanel(layer, (item) => this.home.life.eat(played(), item), () => { this.home.life.panelAt = null; });
  }

  /** Each frame: shown while the fridge or the pantry is open (life.ts), with its counts as they are now. */
  update(): void {
    const at = this.home.life.panelAt;
    if (!at) {
      if (this.panel.isOpen) this.panel.close();
      this.openFor = null;
      return;
    }
    const items = this.home.life.items(at.object.id);
    if (this.openFor !== at.object.id || !this.panel.isOpen) {
      this.openFor = at.object.id;
      this.panel.open(at.object.type === 'fridge' ? 'fridge' : 'pantry', items);
    } else this.panel.update(items);
  }
}

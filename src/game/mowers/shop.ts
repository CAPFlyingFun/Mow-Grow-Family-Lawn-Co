// ============================================================================
// shop.ts: THE SHED'S MOWER SHOP: the panel opened at the home shed (index.ts says where, and when).
//
// In GDM's look (shop.css: its Settings panel and buttons, copied under our own names). From the top:
//   THE SHED       money, a ✕ to close, and Kimberly's note when she is pregnant (which mowers are off for her now)
//   YOUR MOWERS    each one owned: OUT (the one in the world) or TAKE OUT, and SELL with what it would pay. Tap one to
//                  pick it: its upgrades show under the list, and TRADE IN on the shop's mowers trades that one.
//   UPGRADES       the picked mower's five tracks, Hill Climb Racing style: a row of 10 pips filled to its level, the next
//                  level's price, and UPGRADE (GAME_DESIGN.md 7)
//   FOR SALE       every mower on the list: its price and what it does; BUY, or TRADE IN the picked one (the price after
//                  its trade-in value). Ones you can't afford yet are greyed with their price; riding mowers say "coming
//                  soon" (their models come in Phase 2); one she can't use at her weeks says so
//
// The whole panel is drawn again after any change (they are rare, and it is a few dozen rows): one click handler on the
// panel finds which button was pressed by its data-act. Nothing here keeps money or mowers: fleet.ts does.
// ============================================================================
import './shop.css';
import type { OwnedMower, UpgradeTrack, Wallet } from '../contracts';
import type { Fleet, Outcome } from './fleet';
import { MOWER_KINDS, FIELD_WORK_STOPS_WEEK, isWalkBehind, kimberlyCanUse, mowerKind, type MowerKind } from './specs';
import { TRACKS, UPGRADE_LEVELS, mowerStats, noLevels, sellValue, trackDoes, trackName, tradeInValue, type MowerStats } from './upgrades';

export class ShopPanel {
  readonly el: HTMLElement;
  /** The owned mower whose upgrades are shown (and that TRADE IN trades); '' the one that is out. */
  private picked = '';

  constructor(
    host: HTMLElement,
    private readonly fleet: Fleet,
    private readonly wallet: Wallet,
    private readonly notice: (text: string) => void,
    private readonly kimberlyWeek: () => number,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'mg-shop';
    this.el.hidden = true;
    host.appendChild(this.el);
    this.el.addEventListener('click', (e) => this.click(e));
    // (drawn again whenever the money or the mowers change, while it is open)
    fleet.onChange(() => { if (this.isOpen) this.draw(); });
    wallet.onChange(() => { if (this.isOpen) this.draw(); });
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.isOpen) this.close(); });
    // (what Edit controls shows before it is ever opened: the shop drawn once, hidden)
    this.draw();
  }

  get isOpen(): boolean { return !this.el.hidden; }
  open(): void { this.picked = ''; this.draw(); this.el.hidden = false; this.el.scrollTop = 0; }
  close(): void { this.el.hidden = true; }

  private pickedMower(): OwnedMower {
    return this.fleet.get(this.picked) ?? this.fleet.out();
  }

  private click(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!target || !this.el.contains(target)) return;
    e.stopPropagation();
    const { act, uid = '', kind = '', track = '' } = target.dataset;
    let r: Outcome | null = null;
    switch (act) {
      case 'close': this.close(); return;
      case 'pick': this.picked = uid; this.draw(); return;
      case 'out': r = this.fleet.takeOut(uid); break;
      case 'sell': r = this.fleet.sell(uid); if (r.ok && this.picked === uid) this.picked = ''; break;
      case 'upgrade': r = this.fleet.upgrade(uid, track as UpgradeTrack); break;
      case 'buy': r = this.fleet.buy(kind); break;
      case 'trade': {
        const old = this.pickedMower();
        r = this.fleet.tradeIn(old.uid, kind);
        if (r.ok) this.picked = '';
        break;
      }
    }
    if (r?.text) this.notice(r.text);
    this.draw();
  }

  /** The whole panel, from what the fleet and the wallet say now. */
  private draw(): void {
    const money = this.wallet.money;
    const week = this.kimberlyWeek();
    const out = this.fleet.out();
    const picked = this.pickedMower();
    const pickedKind = mowerKind(picked.kind);
    const h: string[] = [];
    // ---- the head ----
    h.push(`<div class="mg-shop-head"><h2>🏚 THE SHED · MOWERS</h2><span class="mg-shop-money">💵 $${money.toLocaleString()}</span>`,
      `<button class="mg-shop-btn mg-shop-close" data-act="close" aria-label="Close">✕</button></div>`);
    const her = herNote(week);
    if (her) h.push(`<span class="mg-shop-note">${her}</span>`);
    // ---- your mowers ----
    h.push('<h2 class="mg-shop-part">YOUR MOWERS</h2>');
    const mine = this.fleet.fleet('personal');
    for (const m of mine) {
      const k = mowerKind(m.kind);
      const s = mowerStats(k, m.levels);
      const isOut = m.uid === out.uid;
      const only = mine.length <= 1;
      h.push(`<div class="mg-shop-card${m.uid === picked.uid ? ' is-picked' : ''}" data-act="pick" data-uid="${m.uid}">`,
        `<div class="mg-shop-what"><div class="mg-shop-name">${k.name}${isOut ? '<span class="mg-shop-tag">OUT</span>' : ''}${herTag(k, week)}</div>`,
        `<div class="mg-shop-stats">${statsLine(s)} · ${levelsLine(m)}</div></div><div class="mg-shop-actions">`,
        isOut ? '' : `<button class="mg-shop-btn" data-act="out" data-uid="${m.uid}">TAKE OUT</button>`,
        `<button class="mg-shop-btn is-sell" data-act="sell" data-uid="${m.uid}"${only ? ' disabled' : ''}>SELL $${sellValue(k, m.levels).toLocaleString()}</button>`,
        '</div></div>');
    }
    // ---- the picked one's upgrades ----
    h.push(`<h2 class="mg-shop-part">UPGRADES · ${pickedKind.name.toUpperCase()}</h2>`);
    for (const t of TRACKS) {
      const level = picked.levels[t] ?? 0;
      const cost = this.fleet.nextCost(picked.uid, t);
      const pips: string[] = [];
      for (let i = 1; i <= UPGRADE_LEVELS; i++) pips.push(`<i${i <= level ? ' class="is-on"' : ''}></i>`);
      const button = cost === null
        ? '<button class="mg-shop-btn" disabled>MAX</button>'
        : `<button class="mg-shop-btn is-buy" data-act="upgrade" data-uid="${picked.uid}" data-track="${t}"${cost > money ? ' disabled' : ''}>UPGRADE $${cost.toLocaleString()}</button>`;
      h.push(`<div class="mg-shop-track"><span class="mg-shop-track-name">${trackName(t, pickedKind.power)}<small>${trackDoes(t, pickedKind.power)} · ${level}/${UPGRADE_LEVELS}</small></span>`,
        `<span class="mg-shop-pips">${pips.join('')}</span>${button}</div>`);
    }
    // ---- for sale ----
    const off = tradeInValue(pickedKind, picked.levels);
    h.push(`<h2 class="mg-shop-part">FOR SALE <small>· trade-in uses the picked mower ($${off.toLocaleString()} off)</small></h2>`);
    const order = [...MOWER_KINDS.filter((k) => !k.lateGame), ...MOWER_KINDS.filter((k) => k.lateGame)];
    for (const k of order) {
      if (k.price === 0) continue; // (the free reel mower is the shed's own: not for sale)
      const owe = k.price - off;
      const locked = !k.hasModel, short = !locked && k.price > money && owe > money;
      const cls = locked ? ' is-locked' : short ? ' is-short' : '';
      h.push(`<div class="mg-shop-card${cls}"><div class="mg-shop-what"><div class="mg-shop-name">${k.name} <span class="mg-shop-price">$${k.price.toLocaleString()}</span>`,
        `${k.lateGame ? '<span class="mg-shop-tag">LATE GAME</span>' : ''}${herTag(k, week)}</div>`,
        `<div class="mg-shop-stats">${statsLine(mowerStats(k, noLevels()))} · ${k.blurb}</div></div>`,
        '<div class="mg-shop-actions">');
      if (locked) h.push('<button class="mg-shop-btn" disabled>COMING SOON</button>');
      else {
        h.push(`<button class="mg-shop-btn is-buy" data-act="buy" data-kind="${k.id}"${k.price > money ? ' disabled' : ''}>BUY</button>`);
        const tradeText = owe >= 0 ? `TRADE IN $${owe.toLocaleString()}` : `TRADE IN +$${(-owe).toLocaleString()}`;
        h.push(`<button class="mg-shop-btn" data-act="trade" data-kind="${k.id}"${owe > money ? ' disabled' : ''}>${tradeText}</button>`);
      }
      h.push('</div></div>');
    }
    this.el.innerHTML = h.join('');
  }
}

/** "53 cm cut · up to a jog · 45 % harder than walking", or a ridden one's speed. */
function statsLine(s: MowerStats): string {
  const cut = s.cutWidth < 1 ? `${Math.round(s.cutWidth * 100)} cm cut` : `${s.cutWidth.toFixed(2)} m cut`;
  if (isWalkBehind(s)) {
    const effort = Math.round((s.effort - 1) * 100);
    return `${cut} · up to a ${paceName(s.topPace)} · ${effort > 0 ? `${effort} % harder than walking` : 'easy as walking'}`;
  }
  return `${cut} · ${Math.round(s.topSpeed * 3.6)} km/h`;
}

/** GDM's paces by name (1 walk, 2 jog, 3 run, 4 sprint). */
function paceName(p: number): string {
  if (p < 1.5) return 'walk';
  if (p < 2.4) return 'jog';
  if (p < 2.6) return 'brisk jog';
  if (p < 3.5) return 'run';
  return 'sprint';
}

/** Its upgrades so far, short ("no upgrades", "12 upgrades"). */
function levelsLine(m: OwnedMower): string {
  const n = TRACKS.reduce((a, t) => a + (m.levels[t] ?? 0), 0);
  return n === 0 ? 'no upgrades' : `${n} upgrade${n === 1 ? '' : 's'}`;
}

/** The note at the top while Kimberly is pregnant (her weeks: GAME_DESIGN.md 3). */
function herNote(week: number): string {
  if (week <= 0) return '';
  const w = Math.floor(week);
  if (week >= FIELD_WORK_STOPS_WEEK) return `🤰 Kimberly is ${w} weeks along: no more field work for her now. Mark mows until Hope comes.`;
  const hers = MOWER_KINDS.filter((k) => k.style !== 'robot' && kimberlyCanUse(k, week) && week >= k.pregnantFromWeek);
  const names = hers.length ? hers.map((k) => k.name).slice(0, 3).join(', ') + (hers.length > 3 ? '…' : '') : '';
  if (week < 28) return `🤰 Kimberly is ${w} weeks along: any mower is fine for her until 28 weeks.`;
  if (week < 30) return `🤰 Kimberly is ${w} weeks along: no more reel or riding mowers but the Cloud Nine; powered push mowers are fine.`;
  return `🤰 Kimberly is ${w} weeks along: she'd rather ride the Cloud Nine's cool cab now; a powered push mower if a small yard needs it, until 36 weeks.`;
}

/** A pink tag on a mower she won't use at her weeks. */
function herTag(k: MowerKind, week: number): string {
  if (week <= 0 || kimberlyCanUse(k, week)) return '';
  return '<span class="mg-shop-tag is-her">NOT FOR KIMBERLY NOW</span>';
}

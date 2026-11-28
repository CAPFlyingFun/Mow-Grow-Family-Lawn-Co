// ============================================================================
// economy.selftest.ts: THE ECONOMY TRIED WITHOUT A BROWSER (not part of the game: nothing imports it).
//
// Plays a short game in node with the stand-ins (mocks.ts): the old v0.8 save carried over, the tutorial lawn, a knock,
// a paid job, a week going by, the game closed and opened again (time away), a broken save, and the clock's three
// modes. PHASE 2 (the 📱 phone): flyers bought and put in mailboxes, the calls they bring (accepted, declined, missed,
// none), word of mouth and a regular booking ahead after a 5★ job, a call waiting through time away, the money's day
// totals, the phone's words (Jobs, Money, Calls, map pins, a route), and a Phase 1 'mg.save.v2' opened by this version.
// Each check prints ✓ or ✗; any ✗ ends it with an error.
//
// Run it (from the repo):
//   npx esbuild src/game/economy/economy.selftest.ts --bundle --platform=node --loader:.css=empty --outfile=/tmp/mg-econ-test.cjs && node /tmp/mg-econ-test.cjs
// ============================================================================

import { LocalSaveStore, memoryStorage, OLD_SAVE_KEY, SAVE_KEY } from '../core/saveStore';
import { GameClock, hawaiiHour, timeText } from '../core/clock';
import { createEconomy } from './economy';
import { MOCK_LOTS, MockLawnPatch } from './mocks';
import { gradeJob, knockChance, payFor, starsFor, tipFor } from './quality';
import { cardText } from '../ui/economyUi';
import { callsTabLines, jobsTabLines, moneyTabLines, pinsFor, routeLine, whenText } from '../ui/phoneUi';
import { streetThrough } from '../ui/mapView';
import { daytime, flyerChance, callLine } from './calls';
import { TUNING, priceFor } from './tuning';
import type { JobResult } from './jobs';

declare const process: { exit(code: number): never }; // (node's; the game's types are the browser's)

let failed = 0;
function check(what: string, ok: boolean, more = ''): void {
  console.log(`${ok ? '✓' : '✗'} ${what}${more ? `  (${more})` : ''}`);
  if (!ok) failed++;
}

// ---- the clock ----
{
  let t = Date.UTC(2026, 10, 28, 20, 0, 0); // 20:00 UTC = 10:00 am in Hawaiʻi
  const c = new GameClock(() => t);
  check('starts Day 0 at 7:00 am', c.day === 0 && c.hourOfDay === 7, c.text);
  c.advance(60);
  check('Fast: a real minute is a game hour', Math.abs(c.hours - 8) < 1e-9, c.text);
  c.mode = 'relaxed';
  c.advance(150);
  check('Relaxed: a day an hour (150 s = 1 h)', Math.abs(c.hours - 9) < 1e-9);
  check('Hawaiʻi hour at 20:00 UTC is 10', Math.abs(hawaiiHour(t) - 10) < 1e-9);
  c.mode = 'real';
  check('Real: moved forward to Hawaiʻi time', Math.abs(c.hourOfDay - 10) < 1e-6 && c.day === 0, c.text);
  t += 600_000; c.advance(0.1); // (a frame, 10 real minutes after: the drift caught up)
  check('Real: follows Hawaiʻi as it runs', Math.abs(c.hourOfDay - (10 + 1 / 6)) < 1e-3, c.text);
  const before = c.hours;
  c.mode = 'fast';
  const r = c.catchUp(10 * 3600);
  check('away 10 h in Fast: only 8 real hours count (480 game h)', Math.abs(r.gameHours - 480) < 1e-6 && r.capped && c.hours - before === r.gameHours);
  check('time text', timeText(0) === '12:00 am' && timeText(13.5) === '1:30 pm' && timeText(7.05) === '7:03 am');
}

// ---- the pure grading ----
{
  const fast = gradeJob({ area: 100, coverage: 0.99, stripes: 0.85, seconds: 200, cutWidth: 0.45, damage: 0 });
  const slow = gradeJob({ area: 100, coverage: 0.95, stripes: 0.4, seconds: 900, cutWidth: 0.45, damage: 2 });
  check('a tidy, quick job is 5★', fast.stars === 5, `score ${fast.score.toFixed(2)}`);
  check('a slow, messy one with damage is poor', slow.stars <= 2, `score ${slow.score.toFixed(2)}, ${slow.stars}★`);
  check('stars by score', starsFor(0) === 1 && starsFor(1) === 5);
  check('tips: 0 at 3★, 25 % at 5★', tipFor(27, 3) === 0 && tipFor(27, 5) === 7);
  check('knock chance: 60 % new, better with a good name', knockChance(null) === 0.6 && knockChance(5) > 0.75 && knockChance(1) >= TUNING.knock.minChance);
  check('price: $0.20 a m² + $5', priceFor(108) === 27);
  check('poor work pays less: 60 % at 1★, 85 % at 2★, all from 3★', payFor(100, 1) === 60 && payFor(100, 2) === 85 && payFor(100, 3) === 100);
}

// ---- a short game ----
const storage = memoryStorage({ [OLD_SAVE_KEY]: JSON.stringify({ money: 42, paidAt: { akana: 1 } }) });
let realNow = Date.UTC(2026, 10, 28, 18, 0, 0);
const notices: string[] = [];
let roll = 0.1;
function open() {
  const save = new LocalSaveStore(storage, null);
  const eco = createEconomy({ save, lots: MOCK_LOTS, notice: (t) => notices.push(t), uiRoot: null, random: () => roll, now: () => realNow });
  const patches = new Map<string, MockLawnPatch>();
  for (const lot of MOCK_LOTS) { const p = new MockLawnPatch(lot.id, lot.lawnArea); patches.set(lot.id, p); eco.attachLawns(lot.id, [p]); }
  return { save, eco, patches };
}
/** Play `seconds` of real time in frames of a tenth of a second (as main.ts does). */
function play(eco: ReturnType<typeof open>['eco'], seconds: number, each?: (t: number) => void): void {
  for (let t = 0; t < seconds; t += 0.1) { realNow += 100; each?.(t); eco.update(0.1); }
}
/** Mow a lawn from nothing to `to` over `seconds`, then stand still. */
function mow(g: ReturnType<typeof open>, lotId: string, seconds: number, to = 0.97): void {
  const p = g.patches.get(lotId)!;
  const from = p.cutShare;
  play(g.eco, seconds, (t) => p.setCut(from + (to - from) * Math.min(1, t / seconds)));
  play(g.eco, TUNING.finishGraceSeconds + 1);
}

{
  let g = open();
  const done: JobResult[] = [];
  g.eco.jobs.onFinished((r) => done.push(r));
  check('v0.8 money carried over', g.eco.wallet.money === 42 && g.save instanceof LocalSaveStore && g.save.migratedFromV1);
  check('home lawn due first (the tutorial)', g.eco.jobs.view('home')?.state === 'due');
  check('neighbours are prospects', g.eco.jobs.view('akana')?.state === 'prospect');
  const akana = MOCK_LOTS.find((l) => l.id === 'akana')!;
  check('no KNOCK before the tutorial', g.eco.promptAt(akana.entry.x, akana.entry.z) === null);
  check('knocking anyway: "mow your own first"', g.eco.jobs.knock('akana') === 'notYet');

  mow(g, 'home', 60);
  check('home lawn finished, graded, unpaid', done.length === 1 && done[0].isHome && g.eco.wallet.money === 42, `${done[0]?.grade.stars}★`);
  check('tutorial done', g.eco.jobs.tutorial.done);
  check('home due again in a week', g.eco.jobs.view('home')?.state === 'done');

  const prompt = g.eco.promptAt(akana.entry.x + 1, akana.entry.z);
  check('KNOCK at the Akanas\' door', prompt?.label === 'KNOCK' && prompt.lotId === 'akana');
  roll = 0.99; // (a "no")
  g.eco.act(prompt!);
  check('a no: try again tomorrow', g.eco.jobs.view('akana')?.state === 'prospect' && /tomorrow/.test(notices.at(-1) ?? ''));
  roll = 0.1;
  check('again the same day: nobody answers', g.eco.jobs.knock('akana') === 'tomorrow');
  g.eco.clock.skip(24);
  check('the next day: yes', g.eco.jobs.knock('akana') === 'won' && g.eco.jobs.view('akana')?.state === 'due');

  g.patches.get('akana')!.setCut(0);
  play(g.eco, 1);
  mow(g, 'akana', 150, 0.99);
  const price = priceFor(akana.lawnArea);
  const last = done.at(-1)!;
  check('the Akanas paid price + tip', last.lotId === 'akana' && g.eco.wallet.money === 42 + price + last.tip, `${cardText(last).who} · ${cardText(last).stars} · ${cardText(last).pay}`);
  check('ledger says why', /Akanas' lawn/.test(g.eco.wallet.ledger.at(-1)?.why ?? ''));
  check('reputation from their stars', g.eco.jobs.reputation === last.grade.stars);
  console.log('   card:', cardText(last).lines.join(' | '));

  // damage counts
  g.eco.jobs.knock('lee'); // (rolls 0.1: yes)
  g.patches.get('lee')!.setCut(0);
  play(g.eco, 1);
  const lee = g.patches.get('lee')!;
  play(g.eco, 5, (t) => lee.setCut(t / 50));
  g.eco.recordDamage('lee', 'ran over a flower bed');
  g.eco.recordDamage('lee', 'ran over a flower bed'); // (the same, at once: one event)
  mow(g, 'lee', 400, 0.96);
  check('damage counted once, care lower', done.at(-1)!.damage === 1 && done.at(-1)!.grade.care < 1, `${done.at(-1)!.grade.stars}★`);

  const jt = jobsTabLines(g.eco.jobs.list(), (id) => g.eco.jobs.lastJob(id), g.eco.clock.day, true, g.eco.jobs.reputation, g.eco.calls.flyers);
  console.log('   jobs tab:', jt.sections.map((x) => `${x.title}: ${x.rows.map((r) => `${r.who} ${r.price} ${r.status}`).join(' / ') || '-'}`).join(' | '));

  // a week passes: due again
  g.eco.skip(TUNING.repeatHours);
  play(g.eco, 1);
  check('a week on: the Akanas are an OFFER', g.eco.jobs.view('akana')?.state === 'offer' && notices.some((n) => /on the phone/.test(n)));
  check('the home lawn needs no accepting', g.eco.jobs.view('home')?.state === 'due');
  // mowing an offer not accepted earns nothing
  const m0 = g.eco.wallet.money, n0 = done.length;
  g.patches.get('akana')!.setCut(0); play(g.eco, 1);
  mow(g, 'akana', 100, 0.99);
  check('mowing it unbooked: nothing paid, still an offer', g.eco.wallet.money === m0 && done.length === n0 && g.eco.jobs.view('akana')?.booked === false);
  // accepted: paid
  g.patches.get('akana')!.setCut(0); play(g.eco, 1);
  check('ACCEPT books it', g.eco.jobs.accept('akana') && g.eco.jobs.view('akana')?.state === 'due');
  play(g.eco, 1);
  mow(g, 'akana', 150, 0.99);
  check('booked and mown: paid', g.eco.wallet.money > m0 && done.at(-1)?.lotId === 'akana');
  // Mrs. Lee: decline costs this week only
  const rep0 = g.eco.jobs.reputation, leeDue = g.eco.jobs.view('lee')!.dueAt;
  check('Mrs. Lee is an offer too', g.eco.jobs.view('lee')?.state === 'offer');
  check('DECLINE: next offer a week on, reputation kept', g.eco.jobs.decline('lee') && g.eco.jobs.view('lee')?.state === 'done'
    && g.eco.jobs.view('lee')!.dueAt === leeDue + TUNING.repeatHours && g.eco.jobs.reputation === rep0);
  // an offer left a whole week lapses to the next week's
  g.eco.skip(TUNING.repeatHours * 2 + 1);
  play(g.eco, 1);
  const lee2 = g.eco.jobs.view('lee')!;
  check('an offer left a week: the next week\'s offer instead', lee2.state === 'offer' && g.eco.clock.hours - lee2.dueAt < TUNING.repeatHours);
  // a poor job pays less (a slow one with damage)
  g.eco.jobs.accept('lee');
  const leeP = g.patches.get('lee')!; leeP.stripeScore = 0.1; leeP.setCut(0); play(g.eco, 1);
  play(g.eco, 2, (t) => leeP.setCut(t / 20));
  g.eco.recordDamage('lee', 'a flower bed'); play(g.eco, 4); g.eco.recordDamage('lee', 'a pot'); play(g.eco, 4); g.eco.recordDamage('lee', 'the hose');
  mow(g, 'lee', 1500, 0.951);
  const poor = done.at(-1)!;
  check('a poor job pays less, and the card says so', poor.grade.stars <= 2 && poor.pay < poor.price && /of \$/.test(cardText(poor).lines.join(' ')), `${poor.grade.stars}★ $${poor.pay} of $${poor.price}`);
  if (poor.dropped) g.eco.jobs.knock('lee'); // (they may stop booking: dropChance; knocked again later in a real game)

  // closed and opened again, 3 real hours later
  const money = g.eco.wallet.money, hours = g.eco.clock.hours;
  g.save.flush();
  realNow += 3 * 3600_000;
  g = open();
  check('reopened: money kept', g.eco.wallet.money === money);
  check('reopened: customers kept', g.eco.jobs.view('akana')?.jobs === 2 && g.eco.jobs.view('lee')?.jobs === 2 && g.eco.jobs.tutorial.done);
  check('reopened: 3 real hours away in Fast = 180 game hours', !!g.eco.away && Math.abs(g.eco.clock.hours - hours - 180) < 0.01, notices.at(-1));
  check('reopened: not carried from v0.8 again', !(g.save as LocalSaveStore).migratedFromV1);
  check('the lawn mown earlier has grown back (mownAgo)', g.patches.get('akana')!.cutShare < 0.05);

  // a broken save
  storage.data[SAVE_KEY] = '{not json';
  const broken = open();
  check('a broken save: a fresh start, the text kept aside', broken.eco.wallet.money === 0 && storage.data['mg.save.v2.broken'] === '{not json');
}

// ================================================================================== PHASE 2: the 📱 phone's business
/** A game on its own storage, with its own dice (`dice.v`, 0..1: below a chance means "it happens"). */
function openOn(store: ReturnType<typeof memoryStorage>, dice: { v: number }) {
  const save = new LocalSaveStore(store, null);
  const eco = createEconomy({ save, lots: MOCK_LOTS, notice: (t) => notices.push(t), uiRoot: null, random: () => dice.v, now: () => realNow });
  const patches = new Map<string, MockLawnPatch>();
  for (const lot of MOCK_LOTS) { const p = new MockLawnPatch(lot.id, lot.lawnArea); patches.set(lot.id, p); eco.attachLawns(lot.id, [p]); }
  return { save, eco, patches };
}
const mailboxOf = (id: string) => MOCK_LOTS.find((l) => l.id === id)!.mailbox!;
const entryOf = (id: string) => MOCK_LOTS.find((l) => l.id === id)!.entry;
/** The call ringing for a lot now, if any. */
const ringingFor = (g: ReturnType<typeof open>, id: string) => g.eco.calls.list().find((c) => c.lotId === id && c.state === 'ringing');

// ---- the pure parts ----
{
  const fixed = () => 0.5;
  check('daytime: a call due at 2 am rings a little after 8 am', daytime(2, fixed) >= 8 && daytime(2, fixed) <= 10);
  check('daytime: noon stays noon; 8 pm rings next morning', daytime(12, fixed) === 12 && daytime(20, fixed) >= 32 && daytime(20, fixed) <= 34);
  check('flyer chance: 45 % new, better with good stars, kept 20..80 %', flyerChance(null) === 0.45 && flyerChance(5) > 0.6 && flyerChance(1) >= 0.2 && flyerChance(9) <= 0.8);
  const line = streetThrough([[0, 3], [10, -3], [20, 3], [30, -3], [40, 3]]);
  check('a street line through both sides\' driveway ends runs down the middle', line.length === 5 && Math.abs(line[2][1]) < 1.5 && line[0][0] < line[4][0]);
  const r = { points: [{ x: 0, z: 0 }, { x: 1320, z: 0 }], metres: 1320, roads: ['Kūhiō Hwy', 'Kūhiō Hwy', 'Kuamoʻo Rd'] };
  check('route line: length, ETA, roads', routeLine(r, 11) === '🛻 1.3 km · about 2 min driving · Kūhiō Hwy → Kuamoʻo Rd', routeLine(r, 11));
  check('when text', whenText(24 * 2 + 9) === 'Day 3, 9:00 am');
}

// ---- flyers → calls → offers ----
{
  const store = memoryStorage();
  const dice = { v: 0.1 };
  let g = openOn(store, dice);
  const done: JobResult[] = [];
  g.eco.jobs.onFinished((r) => done.push(r));
  const akMail = mailboxOf('akana');
  check('no FLYER before the tutorial', g.eco.promptAt(akMail.x, akMail.z) === null);
  mow(g, 'home', 60);
  const fp = g.eco.promptAt(akMail.x, akMail.z);
  check('FLYER at the Akanas\' mailbox', fp?.kind === 'flyer' && fp.label === 'FLYER' && fp.lotId === 'akana');
  const ak = entryOf('akana');
  check('KNOCK still at their door (the nearer wins)', g.eco.promptAt(ak.x, ak.z)?.kind === 'knock');
  g.eco.act(fp!);
  check('no flyers in hand: told where to get some', g.eco.calls.flyers === 0 && /print a stack/.test(notices.at(-1) ?? ''));
  check('no money: no flyers', g.eco.wallet.money === 0 && !g.eco.calls.buyFlyers());
  g.eco.wallet.earn(20, 'test money');
  check('print 50 flyers for $15', g.eco.calls.buyFlyers() && g.eco.calls.flyers === 50 && g.eco.wallet.money === 5
    && /Flyers printed/.test(g.eco.wallet.ledger.at(-1)?.why ?? ''));
  const d0 = g.eco.clock.day, t0 = g.eco.wallet.totals(d0, d0);
  check('today\'s money: in $20, out $15', t0.earned === 20 && t0.spent === 15, JSON.stringify(t0));
  g.eco.act(g.eco.promptAt(akMail.x, akMail.z)!);
  check('a flyer in the Akanas\' mailbox', g.eco.calls.flyers === 49 && g.eco.calls.hasFlyer('akana') && /Flyer in/.test(notices.at(-1) ?? ''));
  check('their mailbox takes no second flyer (no FLYER prompt)', g.eco.promptAt(akMail.x, akMail.z)?.kind !== 'flyer');
  check('not ringing yet', g.eco.calls.ringing === 0);
  g.eco.skip(48); play(g.eco, 0.5);
  const call = ringingFor(g, 'akana');
  check('within two days: the Akanas call about the flyer', !!call && call.source === 'flyer' && /saw your flyer/.test(callLine(call)) && /📞/.test(notices.join(' ')));
  check('the call shows in the Calls tab with ACCEPT / DECLINE', callsTabLines(g.eco.calls.list(), g.eco.clock.hours).sections[0].rows[0]?.answer === 'call');
  check('ACCEPT the call: a customer, first mow booked', g.eco.calls.accept(call!.id) && g.eco.jobs.view('akana')?.state === 'due'
    && g.eco.jobs.view('akana')?.booked === true && g.eco.calls.list().find((c) => c.id === call!.id)?.state === 'accepted');

  // Mrs. Lee: a flyer, a call, DECLINE: nothing lost, her mailbox can have another
  g.eco.calls.drop('lee');
  g.eco.skip(48); play(g.eco, 0.5);
  const leeCall = ringingFor(g, 'lee');
  const rep0 = g.eco.jobs.reputation;
  check('DECLINE Mrs. Lee\'s call: still not a customer, reputation the same, flyer again', !!leeCall && g.eco.calls.decline(leeCall.id)
    && g.eco.jobs.view('lee')?.state === 'prospect' && g.eco.jobs.reputation === rep0 && !g.eco.calls.hasFlyer('lee'));

  // The Silvas: a flyer that brings no call (the dice say no)
  dice.v = 0.99;
  g.eco.calls.drop('silva');
  g.eco.skip(48); play(g.eco, 0.5);
  check('a flyer may bring no call', !ringingFor(g, 'silva') && g.eco.calls.hasFlyer('silva'));
  g.eco.skip(TUNING.flyers.againAfter); play(g.eco, 0.5);
  check('3 days on, their mailbox takes a flyer again', !g.eco.calls.hasFlyer('silva') && g.eco.promptAt(mailboxOf('silva').x, mailboxOf('silva').z)?.kind === 'flyer');
  dice.v = 0.1;
  g.eco.calls.drop('silva');
  g.eco.skip(48); play(g.eco, 0.5);
  const silvaCall = ringingFor(g, 'silva');
  check('the Silvas call this time', !!silvaCall);

  // a ringing call waits through time away (closed 3 real hours: 180 game hours, far past its 36)
  g.save.flush();
  realNow += 3 * 3600_000;
  g = openOn(store, dice);
  g.eco.jobs.onFinished((r) => done.push(r));
  play(g.eco, 0.5);
  check('closed and reopened: the Silvas\' call still waits, flyers kept', !!ringingFor(g, 'silva') && g.eco.calls.flyers === 46 && !!g.eco.away);
  // ...but left 36 game hours while playing, it is missed (no penalty)
  g.eco.skip(TUNING.calls.waitHours + 1); play(g.eco, 0.5);
  check('left 36 game hours: missed, nothing else lost', !ringingFor(g, 'silva') && g.eco.calls.list().some((c) => c.lotId === 'silva' && c.state === 'missed')
    && g.eco.jobs.view('silva')?.state === 'prospect');

  // a 5★ job for the Akanas: word of mouth (a neighbour calls) and a regular's call (booking next week ahead)
  const akP = g.patches.get('akana')!;
  akP.setCut(0); akP.stripeScore = 0.8; play(g.eco, 1);
  check('the Akanas\' lawn is due (booked by the call)', g.eco.jobs.view('akana')?.state === 'due');
  mow(g, 'akana', 120, 0.995);
  const five = done.at(-1)!;
  check('a 5★ job for the Akanas, paid', five.lotId === 'akana' && five.grade.stars === 5 && five.pay === five.price, `${five.grade.stars}★ score ${five.grade.score.toFixed(2)}`);
  g.eco.skip(24); play(g.eco, 0.5);
  const word = g.eco.calls.list().find((c) => c.source === 'word' && c.state === 'ringing');
  check('word of mouth: a neighbour heard about you from the Akanas', !!word && word.via === 'The Akanas' && /heard about you from The Akanas/.test(callLine(word)), word && callLine(word));
  const regular = ringingFor(g, 'akana');
  check('a regular: the Akanas call to book next week now', regular?.source === 'regular');
  check('ACCEPT it: next week booked ahead', g.eco.calls.accept(regular!.id) && g.eco.jobs.view('akana')?.bookedAhead === true);
  const jt = jobsTabLines(g.eco.jobs.list(), (id) => g.eco.jobs.lastJob(id), g.eco.clock.day, true, g.eco.jobs.reputation, g.eco.calls.flyers);
  const bookedRow = jt.sections[1].rows.find((r) => r.lotId === 'akana');
  check('the Jobs tab lists it under BOOKED with its day', !!bookedRow && /booked for Day/.test(bookedRow.status), bookedRow?.status);
  g.eco.skip(TUNING.repeatHours); play(g.eco, 0.5);
  check('a week on: due and booked, never an offer', g.eco.jobs.view('akana')?.state === 'due' && g.eco.jobs.view('akana')?.booked === true);
  if (word) g.eco.calls.accept(word.id);
  const doneRows = jobsTabLines(g.eco.jobs.list(), (id) => g.eco.jobs.lastJob(id), g.eco.clock.day, true, null, 0);
  console.log('   jobs tab:', doneRows.sections.map((x) => `${x.title}: ${x.rows.map((r) => `${r.who} ${r.price} ${r.status}`).join(' / ') || '-'}`).join(' | '));

  // the money: day totals and the Money tab
  const today = g.eco.clock.day;
  const m = moneyTabLines(g.eco.wallet, today, g.eco.calls.flyers);
  check('only the last 14 days are kept (the game is on day ' + (today + 1) + ')', g.eco.wallet.days.every((t) => t.day > today - TUNING.save.daysKept)
    && g.eco.wallet.totals(0, d0).earned === 0);
  check('the Money tab: balance, 7 bars, a printing button, the ledger newest first', m.balance === `💵 $${g.eco.wallet.money}` && m.bars.length === 7
    && m.bars[6].label === 'today' && /PRINT 50 · \$15/.test(m.printText) && /Akanas/.test(m.ledger[0]?.why ?? ''));
  const fiveDay = Math.floor(g.eco.jobs.lastJob('akana')!.at / 24);
  check('the day of the 5★ job earned its pay and tip', g.eco.wallet.totals(fiveDay, fiveDay).earned === five.pay + five.tip);

  // the map's pins
  const ringingSet = new Set(g.eco.calls.list().filter((c) => c.state === 'ringing').map((c) => c.lotId));
  const pins = pinsFor(g.eco.jobs.list(), MOCK_LOTS, ringingSet, (id) => g.eco.calls.hasFlyer(id));
  check('a pin per lot: home blue, the Akanas booked', pins.length === MOCK_LOTS.length && pins.find((p) => p.lotId === 'home')?.state === 'home'
    && pins.find((p) => p.lotId === 'akana')?.state === 'due');
}

// ---- a Phase 1 save (v0.9.0's 'mg.save.v2', no flyers, calls, day totals or job history) opened by this version ----
{
  const phase1 = {
    version: 2, savedAt: realNow,
    parts: {
      clock: { hours: 31, mode: 'fast', realAt: realNow },
      wallet: { money: 120, ledger: [
        { amount: 27, why: "The Akanas' lawn ⭐⭐⭐⭐ (+$3 tip)", at: 20 },
        { amount: 33, why: "Mrs. Lee's lawn ⭐⭐⭐", at: 29 },
        { amount: 60, why: "The Silvas' lawn ⭐⭐⭐⭐⭐", at: 30.5 },
      ] },
      jobs: {
        customers: {
          home: { won: true, accepted: true, dueAt: 7 + 168, lastDoneAt: 7, lastStars: 4, jobs: 1, knockFailDay: null },
          akana: { won: true, accepted: false, dueAt: 20 + 168, lastDoneAt: 20, lastStars: 4, jobs: 1, knockFailDay: null },
        },
        tutorialDone: true, recent: [4, 3, 5],
      },
      mowers: { owned: ['reel'] }, // (stream B's piece: must come through untouched)
    },
  };
  const store = memoryStorage({ [SAVE_KEY]: JSON.stringify(phase1) });
  const g = openOn(store, { v: 0.5 });
  check('Phase 1 save: money and ledger kept', g.eco.wallet.money === 120 && g.eco.wallet.ledger.length === 3);
  check('Phase 1 save: day totals worked out from its ledger', g.eco.wallet.totals(0, 0).earned === 27 && g.eco.wallet.totals(1, 1).earned === 93);
  check('Phase 1 save: customers, tutorial, reputation kept', g.eco.jobs.view('akana')?.state === 'done' && g.eco.jobs.view('akana')?.jobs === 1
    && g.eco.jobs.tutorial.done && Math.abs((g.eco.jobs.reputation ?? 0) - 4) < 1e-9);
  check('Phase 1 save: no flyers, no calls, no job history yet', g.eco.calls.flyers === 0 && g.eco.calls.list().length === 0 && g.eco.jobs.recentJobs.length === 0);
  g.save.flush();
  const after = JSON.parse(store.data[SAVE_KEY]) as { parts: Record<string, Record<string, unknown>> };
  check('written back: the new pieces added, the old ones and B\'s kept', !!after.parts.calls && Array.isArray(after.parts.wallet.days)
    && Array.isArray(after.parts.jobs.history) && !!(after.parts.jobs.customers as Record<string, unknown>).akana
    && JSON.stringify(after.parts.mowers) === JSON.stringify(phase1.parts.mowers));
}

// ---- private browsing: no storage at all ----
{
  const eco = createEconomy({ save: new LocalSaveStore(null, null), lots: MOCK_LOTS, notice: () => {}, uiRoot: null });
  eco.wallet.earn(10, 'test');
  (eco.save as LocalSaveStore).flush();
  check('no storage: plays on, unsaved', eco.wallet.money === 10);
}

console.log(failed ? `\n${failed} FAILED` : '\nall good');
if (failed) process.exit(1);
process.exit(0);

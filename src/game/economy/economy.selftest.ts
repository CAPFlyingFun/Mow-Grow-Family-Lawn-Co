// ============================================================================
// economy.selftest.ts: THE ECONOMY TRIED WITHOUT A BROWSER (not part of the game: nothing imports it).
//
// Plays a short game in node with the stand-ins (mocks.ts): the old v0.8 save carried over, the tutorial lawn, a knock,
// a paid job, a week going by, the game closed and opened again (time away), a broken save, and the clock's three
// modes. Each check prints ✓ or ✗; any ✗ ends it with an error.
//
// Run it (from the repo):
//   npx esbuild src/game/economy/economy.selftest.ts --bundle --platform=node --loader:.css=empty --outfile=/tmp/mg-econ-test.cjs && node /tmp/mg-econ-test.cjs
// ============================================================================

import { LocalSaveStore, memoryStorage, OLD_SAVE_KEY, SAVE_KEY } from '../core/saveStore';
import { GameClock, hawaiiHour, timeText } from '../core/clock';
import { createEconomy } from './economy';
import { MOCK_LOTS, MockLawnPatch } from './mocks';
import { gradeJob, knockChance, payFor, starsFor, tipFor } from './quality';
import { jobListLines, cardText } from '../ui/economyUi';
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

  console.log('   list:', JSON.stringify(jobListLines(g.eco.jobs.list(), g.eco.clock, true, g.eco.jobs.reputation), null, 1).replace(/\n\s*/g, ' '));

  // a week passes: due again
  g.eco.skip(TUNING.repeatHours);
  play(g.eco, 1);
  check('a week on: the Akanas are an OFFER', g.eco.jobs.view('akana')?.state === 'offer' && notices.some((n) => /accept it in|offers in/.test(n)));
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

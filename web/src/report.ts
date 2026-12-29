// The page of a witness: find an open trap, look at its reward, report.
import { leftToReport } from '../../shared/rules.ts';
import { isOpen, getPartners, openTraps, type Trap } from './chain.ts';
import { relayInfo } from './relay.ts';
import { forgetReports } from './reports.ts';
import { showReward } from './reward.ts';
import { closing, findTrap, isDemo, nameOf } from './trap.ts';
import { $, el, show } from './ui.ts';
import { clearReport, connectReports, freeze, LOSE_WORDS, offerZec, takeZec } from './witness.ts';
import { zama } from './zama.ts';

/** The trap on screen, and what a report can still do there. */
let shown: Trap | undefined;
let left: ReturnType<typeof leftToReport> | undefined;
const news = el('p');

const open = findTrap(async (found) => {
  shown = found;
  left = undefined;
  clearReport();
  $('step-report').hidden = true;
  $('reward').hidden = false;
  void showReward($('reward'), found.id);
  const now = await look(found);
  if (now === undefined) return;
  $('trap-card').append(news);
  $('step-report').hidden = !now.canReport;
  offerZec();
});

/** Reads the bonds. `leaker` is a partner found a moment ago: the chain may show it a little later. */
async function look(trap: Trap, leaker = 0) {
  const bonds = (await getPartners(trap)).map(({ number, status }) => (number === leaker ? 'seized' : status));
  // The visitor may have opened another trap in the meantime.
  if (shown?.id !== trap.id) return undefined;
  left = leftToReport(bonds);
  if (!isOpen(trap)) left = { ...left, canReport: false, text: 'This trap is closed: it takes no more reports.' };
  news.textContent = left.text;
  news.className = left.canReport ? '' : 'error';
  $('report-form').hidden = !left.canReport;
  return left;
}

connectReports({
  trap: () => (shown && left?.canReport ? { ...shown, rewardGone: left.rewardGone } : undefined),
  refresh: async (trapId, leaker) => {
    if (shown?.id !== trapId) return;
    await look(shown, leaker);
    // Nothing left to report, and no answer on screen: say why the form is gone.
    if (!left?.canReport && leaker === undefined) show('trap-card');
  },
  buttons: (words) => {
    const forget = el('button', { type: 'button', className: 'second' }, 'Delete the trace of my reports');
    forget.addEventListener('click', () => {
      if (words !== undefined && !confirm(LOSE_WORDS)) return;
      forgetReports();
      clearReport();
      $('step-kept').hidden = true;
      if (left?.canReport) show('report-form');
    });
    return [forget];
  },
});
freeze(false);

/** The open traps, those of real teams first. */
async function listTraps() {
  const traps = (await openTraps()).sort((a, b) => Number(isDemo(a)) - Number(isDemo(b))).slice(0, 6);
  const place = $('open-traps');
  if (traps.length === 0) return place.replaceChildren(el('p', { className: 'hint' }, 'No trap is open right now.'));
  place.replaceChildren(
    el('p', { className: 'hint' }, 'Open now:'),
    el(
      'ul',
      { className: 'traps' },
      ...traps.map((each) => {
        const button = el('button', { type: 'button', className: 'second small' }, `Trap ${each.id}`);
        button.addEventListener('click', () => void open(each.id));
        return el('li', {}, button, ` ${nameOf(each)}, closes ${closing(each)}`);
      }),
    ),
  );
}
listTraps().catch(() => undefined);

relayInfo().then(({ zcash }) => takeZec(zcash), () => undefined);
// Zama takes a second or two to load: start early. If it fails, the report tries again.
zama().catch(() => undefined);

// The page of a witness: find an open trap, look at its reward, report.
import { isOpen, getPartners, openTraps, type Trap } from './chain.ts';
import { relayInfo } from './relay.ts';
import { forgetReports } from './reports.ts';
import { showReward } from './reward.ts';
import { closing, findTrap, isDemo, nameOf } from './trap.ts';
import { $, el, show } from './ui.ts';
import { clearReport, connectReports, freeze, LOSE_WORDS } from './witness.ts';
import { zama } from './zama.ts';

let trap: Trap | undefined;

const open = findTrap(async (found) => {
  trap = found;
  clearReport();
  $('step-report').hidden = true;
  $('reward').hidden = false;
  void showReward($('reward'), found.id);
  const locked = (await getPartners(found)).filter(({ status }) => status !== 'missing').length;
  const refusal = !isOpen(found)
    ? 'This trap is closed: it takes no more reports.'
    : locked === 0
      ? 'No partner has locked a bond yet, so nobody has a version to leak. Come back later.'
      : undefined;
  $('trap-card').append(el('p', refusal ? { className: 'error' } : {}, refusal ?? `${locked} of ${found.partners} partners have a version.`));
  $('step-report').hidden = refusal !== undefined;
});

connectReports({
  trap: () => trap!,
  aboutReward: 'Import them in an empty Noir Wallet, in Testnet Mode, then send the money to a new address.',
  buttons: (words) => {
    const forget = el('button', { type: 'button', className: 'second' }, 'Delete the trace of my reports');
    forget.addEventListener('click', () => {
      if (words !== undefined && !confirm(LOSE_WORDS)) return;
      forgetReports();
      clearReport();
      $('step-kept').hidden = true;
      show('report-form');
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

relayInfo().then(({ zcash }) => ($('zec-choice').hidden = !zcash), () => undefined);
// Zama takes a second or two to load: start early. If it fails, the report tries again.
zama().catch(() => undefined);

// Keeps the reading place when a phone turns. Every line then changes its height, and the browser shows another part of the page.
const LINES = ':is(main, footer) :is(h2, h3, p, li, tr, button, summary)';
/** The big title takes its new size a few images after the turn: the place is put back until then. */
const SETTLING = 600;

let width = innerWidth;
let place: { line: Element; share: number } | undefined;
let settled = 0;
let timer = 0;

/** The first line that starts inside the window, and how far down. At the top of the page, there is nothing to keep. */
function remember() {
  place = undefined;
  if (scrollY < 1) return;
  for (const line of document.querySelectorAll(LINES)) {
    const { top, height } = line.getBoundingClientRect();
    if (height === 0 || top < 0) continue;
    if (top < innerHeight) place = { line, share: top / innerHeight };
    return;
  }
}

function putBack() {
  if (place === undefined || performance.now() > settled || place.line.getClientRects().length === 0) return;
  const away = place.line.getBoundingClientRect().top - place.share * innerHeight;
  if (Math.abs(away) > 1) scrollBy({ top: away, behavior: 'instant' });
  requestAnimationFrame(putBack);
}

addEventListener('scroll', () => {
  clearTimeout(timer);
  timer = window.setTimeout(remember, Math.max(120, settled - performance.now()));
}, { passive: true });
addEventListener('resize', () => {
  // The address bar of a phone changes the height alone: nothing moves then.
  if (innerWidth === width) return;
  width = innerWidth;
  clearTimeout(timer);
  settled = performance.now() + SETTLING;
  putBack();
});
// The visitor moves again: the page is in its hands.
for (const event of ['touchstart', 'wheel', 'keydown']) addEventListener(event, () => (settled = 0), { passive: true });

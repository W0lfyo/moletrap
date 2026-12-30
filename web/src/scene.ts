// The mole under the page. It wanders, it talks, it is afraid, it comes up. It only follows the stage, never the other way.
import { createFur, type Fur, type Stroke } from './fur.ts';
import { onStage, stage, type Written } from './stage.ts';
import { $ } from './ui.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const linear = (color: string) => [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
/** The colors of a mole: its coat, and pink only for what gives it away. */
const COLORS = Object.fromEntries(
  Object.entries({
    root: '#32221b',
    tip: '#775a4b',
    ink: '#fff0de',
    hot: '#ff9d8d',
    hotRoot: '#a8443a',
    hotTip: '#f5a99b',
    skin: '#f7a99c',
  }).map(([name, color]) => [name, linear(color)]),
);
const FONT = '"Host Grotesk", Arial, sans-serif';
/** One set of big words, two letters closer than usual. */
const TRACKING = -0.045;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const between = (low: number, x: number, high: number) => Math.max(low, Math.min(high, x));
/** Moves a value toward another one. At once for people who asked for less motion. */
const toward = (from: number, to: number, speed: number, seconds: number) =>
  calm ? to : mix(from, to, 1 - Math.exp(-seconds * speed));

type Mole = { x: number; y: number; size: number; high: number; nose: number };
const below = (): Mole => ({ x: 0, y: 0, size: 90, high: 0, nose: 0 });

const hero = $('hero');
const title = $('title');
const panel = $('panel');
const canvas = $<HTMLCanvasElement>('fur');

/** Every way to cut words into this number of lines. */
function cuts(words: string[], lines: number): string[][] {
  if (lines === 1) return [[words.join(' ')]];
  return words
    .slice(0, words.length - lines + 1)
    .flatMap((_, i) => cuts(words.slice(i + 1), lines - 1).map((rest) => [words.slice(0, i + 1).join(' '), ...rest]));
}

function start(fur: Fur) {
  let [width, height, heroHeight] = [1, 1, 1];
  let sharpness = Math.min(devicePixelRatio, 1.5, Math.max(0.8, Math.sqrt(1.45e6 / (innerWidth * innerHeight))));
  const small = () => width < 821;
  /** A phone held sideways: a smaller title leaves room for what comes under it. */
  const flat = () => height < 481 && width > height;

  // The hand of the visitor.
  const FAR: [number, number] = [-999, -999];
  let hand = FAR;
  let lastHand: [number, number] | undefined;
  let lastTouch = performance.now();
  const look = { x: 0.5, y: 0.4, toX: 0.5, toY: 0.4 };
  const strokes: Stroke[] = [];

  // The moles, and time.
  const lone = { ...below(), speedX: 60, speedY: 0 };
  const partners = [below(), below(), below()];
  const head = { x: 0, y: 0, size: 0, open: 0, nose: 0 };
  let [time, since, chaos, fright, dye, shortHair] = [0, 0, 0, 0, -80, 0];
  let lastStep = '';

  // What is written in the coat.
  const paper = document.createElement('canvas');
  let written = '';
  let stale = true;
  let swap = 1;
  let swapFrom = [0, 0];
  let numberSize = 100;

  function resize() {
    [width, height, heroHeight] = [innerWidth, innerHeight, hero.clientHeight];
    fur.resize(width, height, sharpness);
    written = '';
    stale = true;
    lastTouch = performance.now();
  }

  /** The text of the moment: the version under the pointer, or the numbers of the plan, one after the other. */
  function numberNow(): Written | undefined {
    return stage.written[calm ? 0 : Math.floor(since / 3.5) % Math.max(1, stage.written.length)];
  }

  /** Writes the title, the number or the 24 words in the coat, at the place of the real text. */
  function write() {
    stale = false;
    const number = numberNow();
    const words = stage.words && !small() ? [...$('words').children] : [];
    const now = [words.length > 0 ? 'words' : (number?.text ?? ''), stage.title, stage.step, panel.offsetHeight].join('|');
    if (now === written) return;
    const first = written === '';
    const sameText = !first && now.split('|').slice(0, 2).join('|') === written.split('|').slice(0, 2).join('|');
    written = now;

    const margin = small() ? 16 : Math.max(20, width * 0.032);
    const room = width - margin * 2;
    const g = paper.getContext('2d')!;
    const widthOf = (text: string, size: number) => {
      g.font = `800 ${size}px ${FONT}`;
      g.letterSpacing = `${TRACKING * size}px`;
      return g.measureText(text).width;
    };

    // The largest title that fits above the panel. The real one gets the same lines, for selection and for a page without fur.
    const screen = Math.max(parseFloat(getComputedStyle(hero).minHeight) || 0, 320);
    const share = stage.step === 'start' ? (flat() ? 0.34 : small() ? 0.44 : 0.54) : flat() ? 0.2 : 0.3;
    const tallest = Math.min(screen * share, Math.max(90, (screen - panel.offsetHeight - title.offsetTop - 42) / 1.08));
    let best = { size: 0, lines: [stage.title] };
    const all = stage.title.split(' ');
    for (let count = 1; count <= Math.min(all.length, small() ? 4 : 2); count++) {
      for (const lines of cuts(all, count)) {
        const size = Math.min(tallest / (count * 0.92), (100 * room) / Math.max(...lines.map((line) => widthOf(line, 100))));
        if (size > best.size * 1.04) best = { size, lines };
      }
    }
    title.replaceChildren(...best.lines.flatMap((line, i) => {
      const span = document.createElement('span');
      span.textContent = line;
      return i === 0 ? [span] : [' ', span];
    }));
    title.style.fontSize = `${best.size}px`;

    // A price is cut in two on a phone: the part that everybody shares, then the part that gives the mole away.
    const cut = small() && number?.text.startsWith('$') ? 6 : 99;
    if (number) numberSize = Math.min(screen * (small() ? 0.16 : 0.3), (100 * room) / widthOf(number.text.slice(0, cut), 100));
    title.style.minHeight = number && small() ? `${numberSize * (cut < 99 ? 1.86 : 1)}px` : '';

    heroHeight = hero.clientHeight;
    const scale = Math.min(1, 1600 / width);
    paper.width = Math.round(width * scale);
    paper.height = Math.round(heroHeight * scale);
    g.fillStyle = '#000';
    g.fillRect(0, 0, paper.width, paper.height);
    g.scale(scale, scale);
    g.globalCompositeOperation = 'lighter';
    /** Red or green for the color of the hairs, and a soft blue copy for the relief: a shadow, cast by letters out of sight. */
    const ink = (text: string, x: number, y: number, size: number, color: '#f00' | '#0f0') => {
      widthOf('', size);
      g.fillStyle = color;
      g.fillText(text, x, y);
      const away = width * 2;
      g.shadowColor = '#00f';
      g.shadowBlur = (small() ? 6 : 12) * scale;
      g.shadowOffsetX = away * scale;
      g.fillText(text, x - away, y);
      g.shadowColor = 'transparent';
    };
    const top = title.offsetTop;
    if (words.length > 0) {
      const cell = words[0].getBoundingClientRect();
      const size = Math.min(cell.height * 0.86, (100 * (cell.width - 40)) / Math.max(...words.map((word) => widthOf(word.textContent!, 100))));
      const from = hero.getBoundingClientRect();
      $('words').style.fontSize = `${size}px`;
      for (const word of words) {
        const place = word.firstElementChild!.getBoundingClientRect();
        ink(word.textContent!, place.left - from.left, place.top - from.top + place.height / 2 + size * 0.3, size, '#f00');
      }
    } else if (number) {
      const left = margin - numberSize * 0.03;
      let x = left;
      [...number.text].forEach((character, i) => {
        if (i === cut) x = left;
        const changed = number.real !== undefined && character !== number.real[i];
        ink(character, x, top + numberSize * (i < cut ? 0.8 : 1.72), numberSize, changed ? '#0f0' : '#f00');
        x += widthOf(character, numberSize);
      });
    } else {
      best.lines.forEach((line, i) => ink(line, margin - best.size * 0.035, top + best.size * (0.8 + i * 0.92), best.size, '#f00'));
    }

    fur.write(paper);
    const atOnce = first || sameText || calm;
    if (atOnce) fur.write(paper);
    swap = atOnce ? 1 : 0;
    const pointed = partners[stage.pointed - 1];
    swapFrom = pointed ? [pointed.x, pointed.y - scrollY] : hand[0] > 0 ? [...hand] : [width * 0.2, height * 0.2];
  }

  /** One mole wanders under the letters and runs from the hand. */
  function wander(seconds: number, moves: Stroke[]) {
    const [top, bottom] = [title.offsetTop, title.offsetTop + title.offsetHeight];
    const alone = stage.step === 'waiting' || (stage.partners === 0 && ['start', 'setting', 'report'].includes(stage.step));
    lone.high = toward(lone.high, alone ? 0.82 : 0, 4, seconds);
    lone.size = (small() ? 74 : 122) * (1 + 0.05 * Math.sin(time * 7));
    if (lone.x === 0 || calm) [lone.x, lone.y] = [width * 0.72, mix(top, bottom, 0.7)];
    if (calm) return;
    let forceX = width * (0.5 + 0.42 * Math.sin(time * 0.31 + 0.9)) - lone.x;
    let forceY = mix(top, bottom, 0.5 + 0.55 * Math.sin(time * 0.53)) - lone.y;
    const [awayX, awayY] = [lone.x - hand[0], lone.y - hand[1] - scrollY];
    const away = Math.hypot(awayX, awayY) || 1;
    const fear = small() ? 130 : 220;
    if (away < fear) {
      // It turns around the hand, on the side where there is room.
      const push = ((1 - away / fear) * 2_600) / away;
      const side = awayX * ((top + bottom) / 2 - lone.y) - awayY * (width / 2 - lone.x) > 0 ? 1 : -1;
      forceX += (awayX - awayY * side) * push;
      forceY += (awayY + awayX * side) * push;
    }
    lone.speedX = toward(lone.speedX, forceX, 2.6, seconds);
    lone.speedY = toward(lone.speedY, forceY, 2.6, seconds);
    const limit = Math.min(1, (away < fear ? 620 : 210) / Math.hypot(lone.speedX, lone.speedY));
    const [fromX, fromY] = [lone.x, lone.y];
    lone.x = between(lone.size * 0.5, lone.x + lone.speedX * limit * seconds, width - lone.size * 0.5);
    lone.y = between(lone.size * 0.5, lone.y + lone.speedY * limit * seconds, bottom + lone.size * 0.9);
    if (lone.high > 0.1) {
      moves.push({
        segment: [fromX, fromY - scrollY, lone.x, lone.y - scrollY],
        push: [(-lone.speedX * limit) / 420, (-lone.speedY * limit) / 420, lone.size * 0.62, 0.1],
      });
    }
  }

  /** How close the hand is to the button that sends the report, from 0 to 1. */
  function danger() {
    if (stage.step !== 'report' || stage.partners === 0) return 0;
    const button = $('send-report');
    if (button.matches(':focus-visible')) return 1;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const away = Math.hypot(Math.max(left - hand[0], 0, hand[0] - right), Math.max(top - hand[1], 0, hand[1] - bottom));
    return Math.max(0, 1 - away / 260) ** 0.7;
  }

  /** The three partners of the demo, side by side, or only the one that talks. */
  function placePartners(seconds: number) {
    const near = danger();
    document.body.classList.toggle('afraid', near > 0.3);
    fright = toward(fright, near, near > fright ? 11 : 5, seconds);
    const [top, bottom] = [title.offsetTop + title.offsetHeight, panel.offsetTop - (small() ? 50 : 84)];
    const size = Math.max(0, Math.min(width * (small() ? 0.155 : 0.115), (bottom - top) * 0.47));
    const seats = document.querySelectorAll<HTMLElement>('#holes > *');
    partners.forEach((mole, i) => {
      const number = i + 1;
      const talking = ['reading', 'report'].includes(stage.step) && stage.talking === number;
      const on = talking || (stage.step === 'choose' && stage.pointed === number);
      // The witness sees who talks from close: alone, beside the form, or under the number on a phone.
      const closeUp = stage.step === 'report' || (small() && stage.step === 'reading');
      const here =
        number <= stage.partners &&
        (['choose', 'reading', 'sending', 'nobody'].includes(stage.step) || closeUp) &&
        (!closeUp || talking) &&
        (stage.step !== 'choose' || since > i * 0.35 || calm);
      const beside = closeUp && !small();
      const [oneX, oneY] = beside ? [width * 0.79, mix(top, heroHeight, 0.5) + fright * 10] : [width * 0.79, title.offsetTop + numberSize * 1.34];
      const x = closeUp && talking ? oneX : width / 2 + (i - 1) * (small() ? width * 0.315 : Math.min(width * 0.25, 380));
      const y = closeUp && talking ? oneY : mix(top, bottom, 0.5);
      mole.x = mole.x ? toward(mole.x, x, 6, seconds) : x;
      mole.y = mole.y ? toward(mole.y, y, 5, seconds) : y;
      const tremble = on && !calm ? fright * (4.5 * Math.sin(time * 52) + 2 * Math.sin(time * 87)) : 0;

      const own = beside ? Math.min(width * 0.15, (heroHeight - top) * 0.42) : closeUp ? width * 0.145 : size;
      mole.size = toward(mole.size, own * (on ? 1.14 : 1), 5, seconds);
      const beat = stage.step === 'sending' ? 0.1 * Math.sin(time * 9 + i * 2.1) : on ? 0.05 * Math.sin(time * 11) : 0.02 * Math.sin(time * 1.6 + i * 2);
      const high = on ? 0.74 + 0.1 * fright : stage.step === 'nobody' ? 0.34 : stage.step === 'reading' ? 0.36 : 0.5;
      mole.high = toward(mole.high, here ? high + (calm ? 0 : beat) : 0, on ? 7 : 4, seconds);
      const blink = !calm && Math.sin(time * 1.25 + i * 2.3) > 0.985;
      const nose = !here || blink || stage.step === 'sending' ? 0 : on ? 1.4 - 0.12 * fright : stage.step === 'choose' ? 0.92 : 0.62;
      mole.nose = toward(mole.nose, nose, blink ? 30 : nose > 0 ? 8 : 12, seconds);

      if (i < seats.length) {
        seats[i].style.left = `${mole.x}px`;
        seats[i].style.top = `${mole.y + own * (small() ? 1.02 : 1.06)}px`;
        seats[i].style.visibility = here ? '' : 'hidden';
      }
      mole.x += tremble;
    });
  }

  /** The one that the contract named comes up through the fur, and everything around it turns pink. */
  function surface(seconds: number) {
    const found = stage.step === 'found';
    const top = title.offsetTop + title.offsetHeight;
    const bottom = panel.offsetTop;
    const peeping = stage.words && !small();
    let [x, y, size] = [width / 2, 0, 0];
    if (found && small()) {
      size = stage.words ? 0 : Math.min(width * 0.4, (bottom - top - 24) / 1.86);
      if (size < 40) size = 0;
      y = bottom - 14 - size * 0.86;
    } else if (found && peeping) {
      size = Math.min(width * 0.105, 140);
      [x, y] = [width * 0.82, heroHeight - size * 0.3];
    } else if (found) {
      const text = Math.max(0, ...[...panel.querySelectorAll('p, button')].map((each) => each.getBoundingClientRect().right)) + 14;
      size = Math.min(width * 0.23, (heroHeight - top) * 0.5, (width - text) / 2.5);
      [x, y] = [Math.max(width * 0.63, text + size * 1.24), top + size * 1.1];
    }
    if (found && head.size < 2) {
      const from = partners[stage.partners > 0 ? stage.found - 1 : -1];
      [head.x, head.y] = from ? [from.x, from.y] : [x, heroHeight];
    }
    if (found) [head.x, head.y] = [toward(head.x, x, 3.4, seconds), toward(head.y, y, 3.4, seconds)];
    head.size = toward(head.size, size, found ? 3.4 : 7, seconds);
    if (!found && head.size < 2) head.size = 0;
    const up = size > 0 && head.size > size * 0.82;
    head.nose = toward(head.nose, up ? 1 : 0, up ? 9 : 16, seconds);
    head.open = toward(head.open, up && head.nose > 0.7 ? 1 : 0, up ? 8 : 16, seconds);
    shortHair = toward(shortHair, peeping ? 1 : 0, 4, seconds);

    const everywhere = Math.hypot(width, document.documentElement.scrollHeight) + 80;
    if (calm) dye = found ? everywhere : -80;
    else if (found) dye = Math.min(everywhere, dye + seconds * (260 + Math.max(0, dye) * 2.6));
    else dye = Math.max(-80, Math.min(dye, Math.hypot(width, height)) - seconds * Math.hypot(width, height) * 2.4);
  }

  function play(seconds: number): Stroke[] {
    time += seconds;
    since = stage.step === lastStep ? since + seconds : 0;
    lastStep = stage.step;
    if (stale || stage.written.length > 1) write();
    swap = Math.min(1, swap + seconds * 0.95);
    const moves: Stroke[] = [];
    wander(seconds, moves);
    placePartners(seconds);
    surface(seconds);
    chaos = toward(chaos, stage.step === 'sending' ? 1 : 0, 3, seconds);
    look.x = toward(look.x, look.toX, 4, seconds);
    look.y = toward(look.y, look.toY, 4, seconds);
    if (!calm && stage.step === 'start' && performance.now() - lastTouch > 5_000 && time % 9 < 1.5) {
      // Nobody touches it: a slow hand shows that it can be stroked.
      const u = (time % 9) / 1.5;
      const y = title.offsetTop + title.offsetHeight / 2 + Math.sin(u * 5) * 40 - scrollY;
      moves.push({ segment: [width * (u - 0.03), y, width * u, y], push: [0.9, 0.2, small() ? 40 : 62, 0.55] });
    }
    return moves;
  }

  function draw(moves: Stroke[], seconds: number) {
    const text = panel.getBoundingClientRect();
    const blink = !calm && Math.sin(time * 1.7) > 0.985 ? 0.08 : 1;
    const talking = partners[Math.max(stage.talking, 1) - 1];
    const values = {
      ...COLORS,
      t: calm ? 0 : time,
      scroll: scrollY,
      hero: [width, heroHeight],
      light: [-0.62 + (look.x - 0.5) * 0.9, -0.7 + (look.y - 0.5) * 0.5],
      cell: small() ? 1.35 : 2.1,
      len: small() ? 11 : 19 - 6 * shortHair,
      bend: small() ? 9 : 15,
      relief: small() ? 5 : 11,
      swap,
      swapFrom,
      chaos,
      dye,
      dyeFrom: [head.x, head.y - scrollY],
      mole: [lone, ...partners].flatMap(({ x, y, size, high }) => [x, y - scrollY, size, high]),
      noses: [...partners.map(({ nose }) => nose), 0],
      head: [head.x, head.y - scrollY, head.size, 0],
      eye: [(look.x - 0.5) * 2, (look.y - 0.5) * 2, head.open * blink, head.nose],
      paws: [1, stage.words ? 0.36 : 0.62],
      fright,
      spot: [talking.x, talking.y - scrollY, Math.max(talking.size, 1)],
      quiet: [text.left + text.width / 2, text.top + text.height / 2, text.width / 2 + 10, text.height / 2 + 4],
    };
    fur.draw(values, [...strokes.splice(0, 3), ...moves], seconds);
    strokes.length = 0;
  }

  // A slow computer gets fewer pixels. If that is not enough, the page goes on without fur.
  let [drawn, late] = [0, 0];
  let stopped = false;
  function stop() {
    stopped = true;
    document.body.classList.remove('furry');
    title.removeAttribute('style');
    canvas.remove();
  }
  function adapt(seconds: number) {
    // Encryption keeps the processor busy for a few seconds: that says nothing about the graphics card.
    if (['setting', 'sending'].includes(stage.step)) return;
    drawn++;
    if (seconds > 0.024) late++;
    if (drawn < 60) return;
    // One image in ten too late can be seen. One in three: speed matters more than fine hairs.
    const less = late > 20 && sharpness > 0.6 ? 0.84 : late > 6 && sharpness > 0.85 ? 0.92 : 1;
    if (less < 1) {
      sharpness *= less;
      fur.resize(width, height, sharpness);
    } else if (late > 40 && seconds > 0.12) {
      stop();
    }
    [drawn, late] = [0, 0];
  }

  let last = performance.now();
  function frame(now: number) {
    if (stopped) return;
    requestAnimationFrame(frame);
    const seconds = Math.max(0, (now - last) / 1000);
    last = now;
    // Nothing moves here, or nobody can see it move: let the graphics card rest.
    const still = calm || scrollY > heroHeight;
    if (document.hidden || (still && !stale && now - lastTouch > 4_000)) return;
    adapt(seconds);
    const step = Math.min(seconds, 0.033);
    draw(play(step), step);
  }

  addEventListener('resize', resize);
  addEventListener('scroll', () => (lastTouch = performance.now()), { passive: true });
  addEventListener('pointermove', ({ clientX: x, clientY: y }) => {
    if (lastHand) {
      const [dx, dy] = [x - lastHand[0], y - lastHand[1]];
      const speed = Math.hypot(dx, dy);
      if (speed > 0.5) {
        strokes.push({ segment: [...lastHand, x, y], push: [dx / speed, dy / speed, small() ? 44 : 58, Math.min(1, 0.25 + speed / 26)] });
      }
    }
    [hand, lastHand, lastTouch] = [[x, y], [x, y], performance.now()];
    [look.toX, look.toY] = [x / width, y / height];
  }, { passive: true });
  const letGo = () => ([hand, lastHand] = [FAR, undefined]);
  document.addEventListener('pointerleave', letGo);
  addEventListener('pointerup', (event) => event.pointerType === 'touch' && letGo());
  canvas.addEventListener('webglcontextlost', stop);
  onStage(() => ([stale, lastTouch] = [true, performance.now()]));
  new ResizeObserver(() => ([stale, lastTouch] = [true, performance.now()])).observe(panel);

  document.body.classList.add('furry');
  resize();
  requestAnimationFrame(frame);
  /** Which partner is at this point of the window, 0 for none. */
  return (x: number, y: number) =>
    partners.findIndex((mole) => mole.high > 0.1 && Math.hypot(mole.x - x, mole.y - scrollY - y) < mole.size * 0.78) + 1;
}

/** Finds the partner under a point. Nobody before the fur is there, or without it: the buttons still work. */
export let partnerAt = (_x: number, _y: number) => 0;

// The big words are drawn with this font: wait for it, but not for long.
const fonts = Promise.all([document.fonts.load(`800 100px ${FONT}`), document.fonts.load(`500 20px ${FONT}`)]);
Promise.race([fonts, new Promise((resolve) => setTimeout(resolve, 2_000))])
  .catch(() => undefined)
  .then(() => {
    const fur = createFur(canvas);
    if (fur) partnerAt = start(fur);
    else canvas.remove();
  })
  .catch((error: unknown) => {
    // A drawing problem must never stop a report.
    console.warn('No fur on this computer:', error);
    document.body.classList.remove('furry');
    canvas.remove();
  });

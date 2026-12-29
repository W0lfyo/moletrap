// What the first screen shows now. The real steps move it: nothing here waits, and nothing here guesses a result.
import { $ } from './ui.ts';

export type Step = 'start' | 'setting' | 'choose' | 'reading' | 'report' | 'sending' | 'waiting' | 'found' | 'nobody';
/** The five chapters at the top of the demo. */
const CHAPTER: Record<Step, number> = { start: 0, setting: 1, choose: 1, reading: 2, report: 3, sending: 3, waiting: 3, nobody: 3, found: 4 };

/** Something written in the fur. The characters that differ from `real` are pink. */
export type Written = { text: string; real?: string };

type Stage = {
  step: Step;
  title: string;
  /** Written instead of the title, one after the other when there are several. */
  written: Written[];
  /** How many partners are under the page. */
  partners: number;
  /** Partner numbers, 0 for nobody: under the pointer, talking, named by the contract. */
  pointed: number;
  talking: number;
  found: number;
  /** True while the 24 words are on screen. */
  words: boolean;
};
export const stage: Stage = {
  step: 'start',
  title: $('title').textContent!,
  written: [],
  partners: 0,
  pointed: 0,
  talking: 0,
  found: 0,
  words: false,
};

const listeners: (() => void)[] = [];
export const onStage = (listener: () => void) => void listeners.push(listener);

/** Shows the parts of the page made for this step: `data-in` lists the steps of each part. */
function showParts() {
  document.body.dataset.step = stage.step;
  for (const part of document.querySelectorAll<HTMLElement>('[data-in]')) {
    part.hidden = !part.dataset.in!.split(' ').includes(stage.step);
  }
  document.querySelectorAll('#tale li').forEach((chapter, i) => {
    chapter.classList.toggle('past', i < CHAPTER[stage.step]);
    if (i === CHAPTER[stage.step]) chapter.setAttribute('aria-current', 'step');
    else chapter.removeAttribute('aria-current');
  });
}

/** Steps where the visitor has something new to read or to do. */
const NEWS: Step[] = ['choose', 'report', 'found', 'nobody'];

export function setStage(change: Partial<Stage>) {
  const moved = change.step !== undefined && change.step !== stage.step;
  const renamed = change.title !== undefined && change.title !== stage.title;
  Object.assign(stage, change);
  if (renamed) $('title').textContent = stage.title;
  document.body.classList.toggle('words-shown', stage.words);
  if (moved) {
    showParts();
    if (NEWS.includes(stage.step)) {
      scrollTo({ top: 0, behavior: 'smooth' });
      $('title').focus({ preventScroll: true });
    }
  }
  listeners.forEach((listener) => listener());
}
showParts();

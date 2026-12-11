import { App } from './ui/app';
import type { Difficulty } from './game/constants';

const SIZES = {
  small: { width: 260, height: 160 },
  medium: { width: 360, height: 220 },
  large: { width: 480, height: 300 },
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const bots = $<HTMLInputElement>('opt-bots');
bots.addEventListener('input', () => ($('opt-bots-val').textContent = bots.value));

const saved = localStorage.getItem('nukestrat-name');
if (saved) $<HTMLInputElement>('opt-name').value = saved;

$('btn-play').addEventListener('click', () => {
  const name = $<HTMLInputElement>('opt-name').value.trim() || 'Vous';
  localStorage.setItem('nukestrat-name', name);
  const size = SIZES[$<HTMLSelectElement>('opt-size').value as keyof typeof SIZES];
  const seedStr = $<HTMLInputElement>('opt-seed').value.trim();
  const seed = seedStr ? Number(seedStr) || hash(seedStr) : Math.floor(Math.random() * 1e9);
  $('menu').classList.add('hidden');
  const app = new App({
    ...size,
    seed,
    bots: Number(bots.value),
    difficulty: $<HTMLSelectElement>('opt-diff').value as Difficulty,
    playerName: name,
  });
  (window as unknown as { nukestrat: App }).nukestrat = app;
});

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

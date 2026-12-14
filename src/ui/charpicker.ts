// Avatar customizer for the Pepe Hold'em theme: base character plus layered hat, glasses, outfit, extra and watch,
// with a live preview and a dice button. Saved locally and broadcast to the table.
import { avatarKey, avatarSvg, myAvatar, parseAvatar, randomAvatar, saveAvatar, BASES } from '../theme';
import { HATS, GLASSES, OUTFITS, EXTRAS, WATCHES, type Avatar } from '../theme/characters';
import { watch } from '../theme/watches';
import { h, sheet } from './dom';

type Slot = { key: keyof Avatar; label: string; options: { id: string; name: string }[]; none: boolean };
const SLOTS: Slot[] = [
  { key: 'base', label: 'Character', options: BASES, none: false },
  { key: 'hat', label: 'Hat', options: HATS, none: true },
  { key: 'glasses', label: 'Eyes', options: GLASSES, none: true },
  { key: 'outfit', label: 'Fit', options: OUTFITS, none: true },
  { key: 'watch', label: 'Watch', options: WATCHES, none: true },
  { key: 'extra', label: 'Extra', options: EXTRAS, none: true },
];

export function openCustomizer(onSave: (key: string) => void) {
  let cur: Avatar = parseAvatar(myAvatar())!;
  let tab: Slot = SLOTS[0];
  sheet((b, close) => {
    const preview = h('div', { class: 'cz-preview', 'aria-live': 'polite' });
    const label = h('div', { class: 'cz-label' });
    const tabs = h('div', { class: 'seg cz-tabs', role: 'tablist' });
    const grid = h('div', { class: 'cz-grid', role: 'radiogroup' });
    const render = () => {
      preview.innerHTML = avatarSvg(avatarKey(cur));
      const base = BASES.find((x) => x.id === cur.base)!;
      const bits = [base.name, ...SLOTS.slice(1).map((s) => s.options.find((o) => o.id === cur[s.key])?.name).filter(Boolean)];
      label.textContent = bits.join(', ');
      tabs.replaceChildren(...SLOTS.map((s) => h('button', { type: 'button', role: 'tab', 'aria-pressed': String(s === tab), onclick: () => { tab = s; render(); } }, s.label)));
      const opts = [...(tab.none ? [{ id: '', name: 'None' }] : []), ...tab.options];
      grid.replaceChildren(...opts.map((o) => {
        const trial = { ...cur, [tab.key]: o.id };
        return h('button', { type: 'button', role: 'radio', class: 'cz-opt', 'aria-checked': String(cur[tab.key] === o.id), 'data-opt': o.id || 'none', onclick: () => { cur = trial; render(); } },
          tab.key === 'watch' && o.id
            ? h('span', { class: 'char-face cz-watch', html: watch(o.id)!.svg() })
            : h('span', { class: 'char-face', html: avatarSvg(avatarKey(trial)) }),
          h('span', { class: 'char-name' }, o.name));
      }));
    };
    const dice = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', id: 'cz-random', onclick: () => { cur = randomAvatar(); render(); } }, '🎲 Random');
    b.append(
      h('h2', {}, 'Your look'),
      h('div', { class: 'cz-head' }, preview, h('div', { class: 'cz-side' }, label, dice)),
      tabs, grid,
      h('button', { class: 'btn btn-brass', id: 'cz-save', style: { width: '100%', marginTop: '14px' }, onclick: () => { const k = avatarKey(cur); saveAvatar(k); onSave(k); close(); } }, 'Looks good'));
    render();
  }, 'cz-sheet');
}

/** Compact "your look" row for the home screen and the join sheet. */
export function avatarButton(onChange: (key: string) => void = () => {}): HTMLElement {
  const face = h('span', { class: 'char-face' });
  const btn = h('button', { type: 'button', class: 'look-btn', id: 'customize' }, face, h('span', {}, h('b', {}, 'Your look'), h('small', {}, 'Tap to customize')));
  const paint = () => { face.innerHTML = avatarSvg(myAvatar()); };
  btn.addEventListener('click', () => openCustomizer((k) => { paint(); onChange(k); }));
  paint();
  return btn;
}

// Home: name, start a table, join by code, and the list of open tables.
import { cardEl, h, seg, sheet, toggle, toast, ICON } from './dom';
import { parseCard } from '../engine/cards';
import { cleanCode } from '../net/link';
import { myName, saveName } from '../game/session';
import type { Settings } from '../game/types';
import { STAKES, levelsFor, RISES } from './presets';
import { THEME, avatarSvg, avatarKey, randomAvatar, BASES } from '../theme';
import { avatarButton } from './charpicker';

export interface CreateChoice { settings: Settings; bots: number; dealOnly: boolean }
interface Listing { code: string; name: string; host: string; sb: number; bb: number; seated: number; seats: number; rising: boolean }

export function renderHome(app: HTMLElement, go: { create: (c: CreateChoice) => void; join: (code: string, watch: boolean) => void }) {
  const nameInput = h('input', { class: 'input', id: 'name', maxlength: 16, placeholder: 'Your name', value: myName(), autocomplete: 'nickname', 'aria-label': 'Your name' }) as HTMLInputElement;
  const needName = () => {
    const n = nameInput.value.trim();
    if (!n) { nameInput.focus(); toast('Pick a name first', true); return false; }
    saveName(n);
    return true;
  };
  const codeInput = h('input', { class: 'input code-input', id: 'code', maxlength: 5, placeholder: 'CODE', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Table code' }) as HTMLInputElement;
  codeInput.addEventListener('input', () => { codeInput.value = cleanCode(codeInput.value); });
  const join = () => {
    const c = cleanCode(codeInput.value);
    if (c.length !== 5) { codeInput.focus(); toast('Table codes have 5 characters', true); return; }
    if (needName()) go.join(c, false);
  };
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

  const list = h('div', { class: 'lobby-list', 'aria-live': 'polite' }, h('div', { class: 'lobby-empty' }, 'Looking for open tables…'));
  const fan = THEME.characters
    ? h('div', { class: 'hero-crew', 'aria-hidden': 'true' }, ...['pepe', 'brett', 'andy', 'landwolf'].map((base) => h('span', { class: 'crew-face', html: avatarSvg(avatarKey({ ...randomAvatar(), base, extra: '' })) })))
    : h('div', { class: 'hero-fan', 'aria-hidden': 'true' }, cardEl(parseCard('As')), cardEl(parseCard('Kh')));
  const picker = THEME.characters ? avatarButton() : null;
  void BASES;

  app.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-hero' }, fan, h('h1', { class: 'wordmark' }, THEME.brand),
      h('p', { class: 'tagline' }, THEME.tagline)),
    h('main', { class: 'home-main' },
      h('section', { class: 'panel' },
        h('label', { class: 'field' }, h('span', {}, 'Your name at the table'), nameInput),
        picker,
        h('button', { class: 'btn btn-brass', id: 'start', onclick: () => { if (needName()) openCreate(nameInput.value.trim(), go.create); } }, 'Start a table'),
        h('div', { class: 'join-row' }, codeInput, h('button', { class: 'btn btn-ivory', id: 'join', onclick: join }, 'Join'))),
      h('section', {},
        h('div', { class: 'section-head' }, h('h2', {}, 'Open tables'), h('span', {}, 'Watch or sit in')),
        h('div', { style: { height: '10px' } }), list)),
    h('footer', { class: 'home-foot' },
      h('a', { href: THEME.repo, target: '_blank', rel: 'noopener' }, 'Open source'),
      h('button', { onclick: () => howItWorks() }, 'How it works')),
    THEME.credit ? h('p', { class: 'credit' }, THEME.credit) : null));

  let alive = true;
  const refresh = async () => {
    if (!alive || !document.body.contains(list)) { alive = false; return; }
    try {
      const r = await fetch('/api/lobby', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const { tables } = (await r.json()) as { tables: Listing[] };
      if (!tables.length) { list.replaceChildren(h('div', { class: 'lobby-empty' }, 'No open tables right now. Start one and it shows up here.')); return; }
      list.replaceChildren(...tables.map((t) => h('div', { class: 'lobby-row' },
        h('div', {}, h('b', {}, t.name), h('small', {}, `Blinds ${t.sb}/${t.bb}${t.rising ? ', rising' : ''}. ${t.seated} of ${t.seats} seats taken. Dealer ${t.host}.`)),
        h('div', { class: 'acts' },
          h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { if (needName()) go.join(t.code, true); } }, 'Watch'),
          t.seated < t.seats ? h('button', { class: 'btn btn-sm btn-ivory', onclick: () => { if (needName()) go.join(t.code, false); } }, 'Sit in') : null))));
    } catch {
      list.replaceChildren(h('div', { class: 'lobby-empty' }, 'The open-tables list is unavailable right now. Joining by code or link still works.'));
    }
  };
  refresh();
  const iv = window.setInterval(() => { if (!document.body.contains(list)) { clearInterval(iv); return; } refresh(); }, 10000);
}

function openCreate(name: string, create: (c: CreateChoice) => void) {
  let sb = 10, buyMult = 100, rise = 'off', turn = 30, seats = 9, bots = 0, rebuy = true, listed = true, dealOnly = false;
  sheet((b, close) => {
    const tname = h('input', { class: 'input', id: 'table-name', maxlength: 28, value: `${name}'s table`, 'aria-label': 'Table name' }) as HTMLInputElement;
    const buySeg = h('div', {});
    const renderBuy = () => buySeg.replaceChildren(seg([50, 100, 200].map((m) => ({ label: (m * sb * 2).toLocaleString('en-US'), value: m })), buyMult, (x) => { buyMult = x; }));
    renderBuy();
    b.append(h('h2', {}, 'Start a table'), h('p', { class: 'sub' }, 'You deal from this device. Keep this tab open while you play.'),
      h('div', { class: 'stack' },
        h('label', { class: 'field' }, h('span', {}, 'Table name'), tname),
        h('div', { class: 'field' }, h('span', {}, 'Blinds'), seg(STAKES.map((k) => ({ label: `${k.sb}/${k.bb}`, value: k.sb })), sb, (x) => { sb = x; renderBuy(); })),
        h('div', { class: 'field' }, h('span', {}, 'Buy-in'), buySeg),
        h('div', { class: 'field' }, h('span', {}, 'Blinds go up every'), seg(RISES.map((r) => ({ label: r.label, value: r.key })), rise, (x) => { rise = x; })),
        h('div', { class: 'field' }, h('span', {}, 'Time to act'), seg([{ label: '15s', value: 15 }, { label: '30s', value: 30 }, { label: '60s', value: 60 }, { label: 'No clock', value: 0 }], turn, (x) => { turn = x; })),
        h('div', { class: 'row2' },
          h('div', { class: 'field' }, h('span', {}, 'Seats'), seg([{ label: '6', value: 6 }, { label: '9', value: 9 }], seats, (x) => { seats = x; })),
          h('div', { class: 'field' }, h('span', {}, 'Bots'), seg([0, 1, 2, 3].map((n) => ({ label: String(n), value: n })), bots, (x) => { bots = x; }))),
        toggle('Rebuys', 'Busted players can buy back in', rebuy, (x) => { rebuy = x; }),
        toggle('List in open tables', 'Anyone can find and watch it', listed, (x) => { listed = x; }),
        toggle("I'm only dealing", 'Run the table from this screen without a seat, e.g. on a TV', dealOnly, (x) => { dealOnly = x; }),
        h('button', { class: 'btn btn-brass', id: 'open-table', onclick: () => {
          close();
          create({
            settings: {
              name: tname.value.trim() || `${name}'s table`, maxSeats: seats, buyIn: buyMult * sb * 2, levels: levelsFor(sb),
              levelUp: RISES.find((r) => r.key === rise)!.value, turnSecs: turn, allowRebuy: rebuy, listed,
            },
            bots, dealOnly,
          });
        } }, 'Open table')));
  });
}

function howItWorks() {
  sheet((b, close) => {
    b.append(h('h2', {}, 'How it works'),
      h('p', { class: 'sub' }, 'Whoever starts a table becomes the dealer. Their browser shuffles, deals and runs the clock, and everyone else connects to it directly, phone to phone, over WebRTC. There are no accounts and no game server; chips are play money.'),
      h('p', { class: 'sub' }, 'Each deck is sealed before the first action, and every player’s browser checks its own cards, the board and the shown hands against that seal. The dealer’s device can still see hole cards, so for serious games deal from a laptop or TV that isn’t playing.'),
      h('p', { class: 'sub' }, 'If the dealer closes the tab or their phone sleeps, the table pauses until they come back. A hand that was interrupted is called off and every bet is returned.'),
      h('button', { class: 'btn btn-ghost', style: { width: '100%' }, onclick: close }, 'Got it'));
  });
  void ICON;
}

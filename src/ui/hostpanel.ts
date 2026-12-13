// Dealer controls: pace of play, stakes, the player list (chip overrides, remove, bots) and announcements.
import type { Session } from '../game/session';
import type { Settings } from '../game/types';
import { fmt, h, seg, sheet, toggle, toast } from './dom';
import { STAKES, levelsFor, RISES } from './presets';

export function openHostPanel(s: Session, focusSeat?: number) {
  const host = s.host;
  if (!host) return;
  sheet((b, close) => {
    const v = s.view!;
    const st = host.settings;
    const patch = (p: Partial<Settings>) => host.updateSettings(p);
    b.append(h('h2', {}, focusSeat != null ? 'Player' : 'Dealer controls'));
    const body = h('div', { class: 'stack' });
    b.append(body);

    const players = h('div', {});
    const fillPlayers = () => {
      const view = s.view!;
      players.replaceChildren(...view.seats.map((p, i) => {
        if (!p || (focusSeat != null && i !== focusSeat)) return null;
        const inp = h('input', { class: 'input num', type: 'number', inputmode: 'numeric', min: 0, value: p.stack, 'aria-label': `${p.name} chips` }) as HTMLInputElement;
        return h('div', { class: 'player-row' },
          h('span', {}, h('b', {}, p.name), h('small', { style: { color: 'var(--ivory-dim)', display: 'block' } }, `Seat ${i + 1}${p.bot ? ', bot' : p.isHost ? ', dealer' : p.away ? ', offline' : ''}`)),
          inp,
          h('button', { class: 'btn btn-sm btn-ivory', onclick: () => { host.setStack(i, Number(inp.value)); setTimeout(fillPlayers, 50); } }, 'Set'),
          p.isHost ? h('span', {}) : h('button', { class: 'btn btn-sm btn-ox', onclick: () => { if (p.bot) host.removeSeat(i); else host.kick(p.pid); setTimeout(fillPlayers, 50); if (focusSeat != null) close(); } }, 'Remove'));
      }).filter(Boolean) as HTMLElement[]);
    };
    fillPlayers();

    if (focusSeat != null) {
      body.append(h('p', { class: 'sub' }, 'Chip changes apply between hands.'), players, h('button', { class: 'btn btn-ghost', onclick: close }, 'Done'));
      return;
    }

    const playing = v.status !== 'waiting';
    body.append(
      h('div', { class: 'row2' },
        h('button', { class: 'btn btn-brass', onclick: () => { if (!host.started) host.deal(); else host.setPaused(!host.paused); close(); } }, !host.started ? 'Start dealing' : host.paused ? 'Resume' : 'Pause after this hand'),
        h('button', { class: 'btn btn-ivory', onclick: () => { host.addBot(); setTimeout(fillPlayers, 50); } }, 'Add a bot')),
      h('label', { class: 'field' }, h('span', {}, 'Time to act'),
        seg([{ label: '15s', value: 15 }, { label: '30s', value: 30 }, { label: '60s', value: 60 }, { label: 'No clock', value: 0 }], st.turnSecs, (x) => patch({ turnSecs: x }))),
      h('label', { class: 'field' }, h('span', {}, 'Stakes (from next hand)'),
        seg(STAKES.map((k) => ({ label: `${k.sb}/${k.bb}`, value: k.sb })), st.levels[0].sb, (sb) => patch({ levels: levelsFor(sb) }))),
      h('label', { class: 'field' }, h('span', {}, 'Blinds go up'),
        seg(RISES.map((r) => ({ label: r.label, value: r.key })), RISES.find((r) => JSON.stringify(r.value) === JSON.stringify(st.levelUp))?.key || 'off', (k) => patch({ levelUp: RISES.find((r) => r.key === k)!.value }))),
      h('label', { class: 'field' }, h('span', {}, 'Buy-in'),
        seg([50, 100, 200].map((m) => ({ label: `${fmt(m * st.levels[0].bb)}`, value: m * st.levels[0].bb })), st.buyIn, (x) => patch({ buyIn: x }))),
      toggle('Rebuys', 'Busted players can buy back in', st.allowRebuy, (x) => patch({ allowRebuy: x })),
      toggle('List in open tables', 'Strangers can find and watch this table', st.listed, (x) => patch({ listed: x })),
      h('div', { class: 'field' }, h('span', {}, 'Players'), players),
    );
    const ann = h('input', { class: 'input', placeholder: 'Announcement to the table', maxlength: 200 }) as HTMLInputElement;
    body.append(h('div', { class: 'chat-form' }, ann, h('button', { class: 'btn btn-ivory', onclick: () => { host.announce(ann.value); ann.value = ''; toast('Announced'); } }, 'Send')));
    void playing;
  });
}

// Invite sheet: room code, QR code and the shareable link.
import qrcode from 'qrcode-generator';
import { h, ICON, sheet, toast } from './dom';
import { THEME } from '../theme';

export const tableUrl = (code: string) => `${location.origin}/t/${code}`;

export function qrSvg(text: string) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

export function openShare(code: string) {
  const url = tableUrl(code);
  sheet((b, close) => {
    const input = h('input', { class: 'input', value: url, readonly: true, 'aria-label': 'Table link' }) as HTMLInputElement;
    const copy = async () => {
      try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { input.select(); document.execCommand('copy'); toast('Link copied'); }
    };
    b.append(
      h('h2', {}, 'Invite friends'),
      h('p', { class: 'sub' }, 'Anyone with the link or code can join from their phone. No app, no account.'),
      h('div', { class: 'stack' },
        h('div', { class: 'share-card' },
          h('div', { class: 'qr', html: qrSvg(url), 'aria-label': 'QR code for the table link' }),
          h('div', {}, h('div', { class: 'share-code', 'aria-label': 'Table code ' + code.split('').join(' ') }, code), h('small', {}, `Point a phone camera at the code, or enter the code on the ${THEME.brand} home page.`))),
        h('div', { class: 'link-row' }, input, h('button', { class: 'btn btn-ivory', onclick: copy }, h('span', { html: ICON.copy, style: { display: 'contents' } }), 'Copy')),
        'share' in navigator ? h('button', { class: 'btn btn-brass', onclick: () => navigator.share({ title: 'Join my poker table', text: `Join my table on ${THEME.brand}. Code ${code}`, url }).catch(() => {}) }, 'Share link…') : null,
        h('button', { class: 'btn btn-ghost', onclick: close }, 'Done')));
  });
}

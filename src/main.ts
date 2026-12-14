import './ui/style.css';
import './theme/boysclub.css';
import { renderHome, CreateChoice } from './ui/home';
import { TableScreen } from './ui/table';
import { Session, myName, myToken, saveName, tableToken } from './game/session';
import { loadSaved, pidOf } from './game/host';
import { cleanCode, newCode } from './net/link';
import { h, sheet } from './ui/dom';
import { startListing } from './lobby-client';
import { THEME, applyTheme, myAvatar } from './theme';
import { avatarButton } from './ui/charpicker';

applyTheme();

const app = document.getElementById('app')!;
let screen: TableScreen | null = null;
let session: Session | null = null;
let stopListing: (() => void) | null = null;

function teardown() {
  screen?.destroy(); screen = null;
  stopListing?.(); stopListing = null;
  session?.close(); session = null;
}

function route() {
  const m = location.pathname.match(/^\/t\/([A-Za-z0-9]{5})\/?$/);
  if (m) { openTable(cleanCode(m[1])); return; }
  teardown();
  renderHome(app, {
    create: (c) => createTable(c),
    join: (code, watch) => { history.pushState({}, '', `/t/${code}${watch ? '?watch=1' : ''}`); route(); },
  });
}

function createTable(c: CreateChoice) {
  const code = newCode();
  try { sessionStorage.setItem('felt.create.' + code, JSON.stringify(c)); } catch { /* ignore */ }
  history.pushState({}, '', `/t/${code}`);
  route();
}

async function openTable(code: string) {
  teardown();
  let pending: CreateChoice | null = null;
  try { pending = JSON.parse(sessionStorage.getItem('felt.create.' + code) || 'null'); } catch { /* ignore */ }
  const token = myToken();
  const saved = loadSaved(code);
  const amHost = !!pending || (!!saved && saved.hostPid === pidOf(tableToken(token, code)));
  let name = myName();
  if (!name) name = await askName(code);
  const s = new Session(code, token, name, THEME.characters ? myAvatar() : undefined);
  session = s;
  screen = new TableScreen(app, s, () => { if (s.host) s.host.close(); history.pushState({}, '', '/'); route(); });
  if (amHost) {
    try {
      await s.startHost(pending ? pending.settings : null);
    } catch {
      s.net = 'closed';
      s.lastError = s.lastError || "Couldn't open the table. Check your connection and try again.";
      s.on(() => {});
      (screen as any)?.renderNet?.();
      return;
    }
    try { sessionStorage.removeItem('felt.create.' + code); } catch { /* ignore */ }
    if (pending) {
      if (!pending.dealOnly) s.send({ t: 'sit' });
      for (let i = 0; i < pending.bots; i++) s.host!.addBot();
    }
    stopListing = startListing(s);
  } else {
    const watch = new URLSearchParams(location.search).get('watch') === '1';
    await s.startGuest(!watch);
  }
}

function askName(code: string): Promise<string> {
  return new Promise((resolve) => {
    let done = false;
    sheet((b, close) => {
      const input = h('input', { class: 'input', id: 'gate-name', maxlength: 16, placeholder: 'Your name', autofocus: true, 'aria-label': 'Your name' }) as HTMLInputElement;
      const go = () => {
        const n = input.value.trim();
        if (!n) { input.focus(); return; }
        saveName(n); done = true; close(); resolve(n);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      b.append(h('h2', {}, 'Pull up a chair'), h('p', { class: 'sub' }, `You're joining table ${code}. What should everyone call you?`),
        h('div', { class: 'stack' }, input, THEME.characters ? avatarButton() : null, h('button', { class: 'btn btn-brass', id: 'gate-go', onclick: go }, 'Join the table')));
      const obs = new MutationObserver(() => { if (!b.isConnected) { obs.disconnect(); if (!done) { const n = 'Player ' + Math.floor(10 + Math.random() * 89); saveName(n); resolve(n); } } });
      obs.observe(document.body, { childList: true });
    });
  });
}

window.addEventListener('popstate', route);
window.addEventListener('beforeunload', (e) => { if (session?.host && session.view?.seats.some((x) => x && !x.bot && x.pid !== session!.me)) { e.preventDefault(); } });
route();

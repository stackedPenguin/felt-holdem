// The table screen: felt, seats, board, chips, the action dock and every sheet that hangs off it.
import { Card } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import { equity, startingHandName } from '../engine/odds';
import type { Session } from '../game/session';
import type { SeatView, View, ChatLine } from '../game/types';
import { $, ICON, avatarColor, cardEl, chipEl, fmt, h, initials, seg, sheet, short, toast, toggle } from './dom';
import { setSound, sfx, soundOn, unlock } from './sound';
import { openShare } from './share';
import { openHostPanel } from './hostpanel';
import { THEME, avatarSvg } from '../theme';
import { relayAvailable } from '../net/link';
import { avatarColor as charColor } from '../theme/characters';
import { openCustomizer } from './charpicker';
import type { Scene3D, Scene3DOptions } from './scene3d/types';
import { EMOTES, emoteById, type Emote, type EmoteMsg } from '../game/emotes';

type XY = { x: number; y: number };

export class TableScreen {
  private root: HTMLElement;
  private stage!: HTMLElement;
  private felt!: HTMLElement;
  private centerEl!: HTMLElement;
  private potEl!: HTMLElement;
  private boardEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private msgEl!: HTMLElement;
  private verifyEl!: HTMLElement;
  private dock!: HTMLElement;
  private titleEl!: HTMLElement;
  private chatBadge!: HTMLElement;
  private netPill!: HTMLElement;
  private netDot!: HTMLElement;
  private gate: HTMLElement | null = null;
  private seatEls: HTMLElement[] = [];
  private seatSig: string[] = [];
  private betEls: HTMLElement[] = [];
  private dealerEl!: HTMLElement;
  private prev: View | null = null;
  private pos: { seat: XY[]; bet: XY[]; dealer: XY[]; center: XY; pot: XY; w: number; h: number } | null = null;
  private raiseOpen = false;
  private raiseTo = 0;
  private preFold = false;
  private preHand = -1;
  private unread = 0;
  private chatOpen: ((l: ChatLine) => void) | null = null;
  private bubbles = new Map<number, number>();
  private eqKey = '';
  private eqVal: number | null = null;
  private dockSig = '';
  /** When the current guest reconnect began (0 = connected); after a while the pill explains why. */
  private reconnSince = 0;
  private boardSig = '';
  private timer = 0;
  private off: (() => void)[] = [];
  private wake: WakeLockSentinel | null = null;
  /** three.js renderer when 3D view is on (lazily loaded); the 2D HTML controls stay on top. */
  private scene: Scene3D | null = null;
  private sceneEl: HTMLElement | null = null;
  private view3dBtn!: HTMLButtonElement;
  /** First-person toggle, shown just above the 3D button while the 3D view is on. */
  private view1pBtn!: HTMLButtonElement;
  private viewMeBtn!: HTMLButtonElement;
  private emoteBtn!: HTMLButtonElement;
  private recenterBtn!: HTMLButtonElement;
  private sideCtl!: HTMLElement;
  private tray: HTMLElement | null = null;
  private lastEmoteAt = 0;
  /** Sunglasses / hoodie state per seat, from the action stream (cosmetic, local). */
  private looks = new Map<number, { pid: string; shades: boolean; hood: boolean }>();
  private loading3d = false;

  constructor(parent: HTMLElement, private s: Session, private onLeave: () => void) {
    this.root = h('div', { class: 'room' });
    parent.replaceChildren(this.root);
    this.build();
    this.off.push(s.on((c) => this.onChange(c)));
    const ro = new ResizeObserver(() => { this.layout(); this.render(true); this.scene?.resize(); });
    ro.observe(this.stage);
    this.off.push(() => ro.disconnect());
    this.timer = window.setInterval(() => this.tickClock(), 250);
    const unlockOnce = () => unlock();
    document.addEventListener('pointerdown', unlockOnce, { once: true });
    this.keepAwake();
    let hiddenAt = 0;
    const vis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      s.guest?.wake();
      if (s.host) {
        s.host.link.wake(away > 3000);
        if (away > 5000) toast('Players may have been unable to join while you were away. Keep this screen open while you deal.');
      }
      this.keepAwake();
    };
    const online = () => { s.guest?.wake(); s.host?.link.wake(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', online);
    this.off.push(() => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', online); });
    this.render(true);
  }

  destroy() {
    this.scene?.dispose(); this.scene = null;
    this.closeTray();
    clearInterval(this.timer);
    this.off.forEach((f) => f());
    this.wake?.release().catch(() => {});
  }

  private async keepAwake() {
    try { if ('wakeLock' in navigator && !this.wake) { this.wake = await navigator.wakeLock.request('screen'); this.wake.addEventListener('release', () => { this.wake = null; }); } } catch { /* optional */ }
  }

  // ---------------- structure ----------------
  private build() {
    const s = this.s;
    this.titleEl = h('div', { class: 'title' });
    this.netDot = h('span', { class: 'net-dot warn', role: 'img', 'aria-label': 'Connecting' });
    this.chatBadge = h('span', { class: 'badge hidden' });
    const top = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': 'Leave table', html: ICON.back, onclick: () => this.leave() }),
      this.titleEl,
      h('div', { class: 'right' }, this.netDot,
        h('button', { class: 'code-chip', 'aria-label': 'Invite friends', onclick: () => openShare(s.code) }, h('span', { html: ICON.share }), s.code),
        h('button', { class: 'icon-btn', 'aria-label': 'Chat', onclick: () => this.openChat() }, h('span', { html: ICON.chat, style: { display: 'contents' } }), this.chatBadge),
        h('button', { class: 'icon-btn', 'aria-label': 'Menu', html: ICON.menu, onclick: () => this.openMenu() })));
    this.netPill = h('div', { class: 'net-pill hidden', role: 'status' });

    this.stage = h('div', { class: 'stage' });
    this.felt = h('div', { class: 'felt' }, h('div', { class: 'felt-mark' }, THEME.characters ? '₿' : THEME.brand));
    this.potEl = h('div', { class: 'pot empty num' });
    this.boardEl = h('div', { class: 'board' });
    this.bannerEl = h('div', { class: 'banner' });
    this.msgEl = h('div', { class: 'center-msg' });
    this.verifyEl = h('div', { class: 'verify-chip' });
    this.centerEl = h('div', { class: 'center' }, this.potEl, this.boardEl, this.bannerEl, this.msgEl, this.verifyEl);
    this.dealerEl = h('div', { class: 'dealer hidden', 'aria-label': 'Dealer button' }, 'D');
    this.stage.append(this.felt, this.centerEl, this.dealerEl);
    // small control stack at the right edge, just above the action dock (same size as the tower-defense 3D toggle)
    this.recenterBtn = h('button', { class: 'ib hidden', id: 'recenter', 'aria-label': 'Recenter the 3D camera', title: 'Recenter', html: ICON_RECENTER, onclick: () => this.scene?.recenter() });
    this.emoteBtn = h('button', { class: 'ib', id: 'emote-btn', 'aria-label': 'Table actions', title: 'Table actions', html: ICON_HAND, onclick: (e: Event) => { e.stopPropagation(); this.toggleTray(); } });
    this.view3dBtn = h('button', { class: 'ib small', id: 'view3d', 'aria-label': 'Switch to 3D view', 'aria-pressed': 'false', title: '3D view', onclick: () => this.set3D(!this.scene) }, '3D');
    this.view1pBtn = h('button', { class: 'ib small hidden', id: 'view1p', 'aria-label': 'First-person view', 'aria-pressed': String(pref1p()), title: 'First person', onclick: () => this.setFirstPerson(!pref1p()) }, '1P');
    this.viewMeBtn = h('button', { class: 'ib small hidden', id: 'viewme', 'aria-label': 'Look at your character', 'aria-pressed': 'false', title: 'View yourself', onclick: () => this.scene?.setMeView(this.viewMeBtn.getAttribute('aria-pressed') !== 'true') }, 'Me');
    this.sideCtl = h('div', { class: 'sidectl hidden' }, this.recenterBtn, this.emoteBtn, this.viewMeBtn, this.view1pBtn, this.view3dBtn);
    this.stage.append(this.sideCtl);
    this.dock = h('div', { class: 'dock' });
    this.root.append(top, this.netPill, this.stage, this.dock);
  }

  private onChange(c: string) {
    const s = this.s;
    if (c === 'view') this.render(false);
    else if (c === 'net') this.renderNet();
    else if (c === 'error') toast(s.lastError, true);
    else if (c === 'verify') this.renderVerify();
    else if (c === 'emote' && s.lastEmote) this.playEmote(s.lastEmote);
    else if (c === 'chat') {
      const last = s.chat[s.chat.length - 1];
      if (!last) return;
      if (this.chatOpen) this.chatOpen(last);
      else if (last.kind === 'chat') { this.unread++; this.chatBadge.textContent = String(this.unread); this.chatBadge.classList.remove('hidden'); }
      if (last.kind === 'chat' && last.seat != null && Date.now() - last.ts < 5000) this.bubble(last.seat, last.text);
    }
  }

  // ---------------- geometry ----------------
  private layout() {
    const W = this.stage.clientWidth, H = this.stage.clientHeight;
    if (!W || !H) return;
    const portrait = W / H < 1.05;
    let w: number, hgt: number;
    if (portrait) {
      w = Math.min(W - 92, 560);
      hgt = Math.min(H - 96, w * 1.95);
      w = Math.min(w, hgt / 1.2);
    } else {
      hgt = Math.min(H - 110, 560);
      w = Math.min(W - 200, hgt * 2.1);
      hgt = Math.min(hgt, w / 1.15);
    }
    const cx = W / 2, cy = H / 2 - (portrait ? 4 : 0);
    Object.assign(this.felt.style, { width: w + 'px', height: hgt + 'px', left: cx - w / 2 + 'px', top: cy - hgt / 2 + 'px' });
    const cardW = Math.max(30, Math.min(portrait ? 50 : 58, (Math.min(w, hgt * 1.6) - 40) / 5.7));
    this.root.style.setProperty('--card-w', cardW + 'px');
    const n = this.s.view?.settings.maxSeats || 9;
    const rx = w / 2 + 2, ry = hgt / 2 + 2;
    // equal arc-length spacing around the ellipse, starting at the bottom and going clockwise
    const steps = 720, cum: number[] = [0];
    const pt = (t: number) => ({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
    for (let i = 1; i <= steps; i++) {
      const a = pt(Math.PI / 2 + ((i - 1) / steps) * Math.PI * 2), b = pt(Math.PI / 2 + (i / steps) * Math.PI * 2);
      cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    const total = cum[steps];
    const seat: XY[] = [], bet: XY[] = [], dealer: XY[] = [];
    for (let k = 0; k < n; k++) {
      const target = (k / n) * total;
      let i = 0;
      while (i < steps && cum[i + 1] < target) i++;
      const t = Math.PI / 2 + (i / steps) * Math.PI * 2;
      const p = pt(t);
      seat.push(p);
      const inward = k === 0 ? 0.6 : 0.64;
      bet.push({ x: cx + (p.x - cx) * inward, y: cy + (p.y - cy) * inward });
      const dx = p.x - cx, dy = p.y - cy, len = Math.hypot(dx, dy) || 1;
      dealer.push({ x: cx + dx * 0.86 + (-dy / len) * 54, y: cy + dy * 0.86 + (dx / len) * 54 });
    }
    this.pos = { seat, bet, dealer, center: { x: cx, y: cy }, pot: { x: cx, y: cy - cardW * 0.7 - 24 }, w, h: hgt };
    this.centerEl.style.left = cx + 'px';
    this.centerEl.style.top = cy + 'px';
    this.seatSig = [];
  }

  private visual(seat: number, v: View) {
    const n = v.settings.maxSeats, anchor = v.mySeat >= 0 ? v.mySeat : 0;
    return (seat - anchor + n) % n;
  }

  // ---------------- render ----------------
  private render(force: boolean) {
    const v = this.s.view;
    this.renderNet();
    if (!v) return;
    if (!this.pos || this.pos.seat.length !== v.settings.maxSeats) this.layout();
    if (!this.pos) return;
    const prev = force ? this.prev : this.prev;
    this.renderTitle(v);
    if (!force) this.effects(v, prev);
    this.renderSeats(v);
    this.renderCenter(v);
    this.renderDock(v);
    this.renderVerify();
    this.prev = v;
    this.sideCtl.classList.remove('hidden');
    this.emoteBtn.classList.toggle('hidden', v.mySeat < 0);
    if (v.mySeat < 0) this.closeTray();
    if (!this.scene && !this.loading3d && pref3d() && !this.tried3d) { this.tried3d = true; this.set3D(true); }
    if (this.scene) this.viewMeBtn.classList.toggle('hidden', v.mySeat < 0);
    this.scene?.update(v, this.peekId === v.hand?.id);
  }

  private tried3d = false;
  /** Switch between the 2D table and the three.js view. The 3D module (and three.js) loads on first use. */
  private async set3D(on: boolean, keepPref = false) {
    if (on === !!this.scene || this.loading3d) return;
    this.closeTray();
    if (!on) {
      this.recenterBtn.classList.add('hidden');
      this.view1pBtn.classList.add('hidden');
      this.viewMeBtn.classList.add('hidden'); this.onMeView(false);
      this.scene?.dispose(); this.scene = null;
      this.sceneEl?.remove(); this.sceneEl = null;
      this.root.classList.remove('mode3d');
      this.view3dBtn.textContent = '3D'; this.view3dBtn.setAttribute('aria-pressed', 'false'); this.view3dBtn.setAttribute('aria-label', 'Switch to 3D view');
      if (!keepPref) setPref3d(false);
      this.seatSig = []; this.boardSig = '';
      this.layout(); this.render(true);
      return;
    }
    this.loading3d = true; this.view3dBtn.classList.add('busy');
    try {
      const { mount } = await import('./scene3d/index');
      const el = h('div', { class: 'scene3d' });
      this.stage.prepend(el);
      const seatOf = (i: number) => this.s.view?.seats[i] || null;
      const opts: Scene3DOptions = {
        theme: THEME.characters ? 'boysclub' : 'felt',
        avatarSvg: (i, mood) => { const sv = seatOf(i); return THEME.characters && sv ? avatarSvg(sv.char, mood) : null; },
        avatar: (i) => { const sv = seatOf(i); return THEME.characters && sv?.char ? sv.char : null; },
        firstPerson: pref1p(),
        avatarColor: (i) => { const sv = seatOf(i); return sv ? (THEME.characters ? charColor(sv.char) : avatarColor(sv.pid)) : '#6b4f3a'; },
        initials, fmt, short,
        onPeek: () => { const v = this.s.view, hd = v?.hand, me = v && v.mySeat >= 0 ? v.seats[v.mySeat] : null; if (!hd || !me?.cards || me.shown) return; this.peekId = this.peekId === hd.id ? -1 : hd.id; this.dockSig = ''; this.render(true); },
        clock: () => Date.now() + this.s.skew,
        onSeatTap: (i) => { const v = this.s.view; if (!v) return; const sv = v.seats[i]; if (!sv) { if (this.emptyAction(v, i)) this.tapEmpty(i); } else if (v.isHost && i !== v.mySeat) openHostPanel(this.s, i); },
        emptyAction: (i) => { const v = this.s.view; return v ? this.emptyAction(v, i) : null; },
        onOrbit: (away) => this.recenterBtn.classList.toggle('hidden', !away),
        onMeView: (on) => this.onMeView(on),
        onLost: () => { toast('3D view stopped (graphics reset). Back to 2D.'); this.set3D(false, true); },
      };
      const scene = mount(el, opts);
      this.scene = scene; this.sceneEl = el;
      this.root.classList.add('mode3d');
      this.view3dBtn.textContent = '2D'; this.view3dBtn.setAttribute('aria-pressed', 'true'); this.view3dBtn.setAttribute('aria-label', 'Switch to 2D view');
      this.view1pBtn.classList.remove('hidden'); this.view1pBtn.setAttribute('aria-pressed', String(pref1p()));
      this.viewMeBtn.classList.toggle('hidden', !this.s.view || this.s.view.mySeat < 0); this.onMeView(false);
      setPref3d(true);
      if (this.s.view) scene.update(this.s.view, this.peekId === this.s.view.hand?.id);
    } catch (e) {
      console.warn('3D view unavailable', e);
      this.sceneEl?.remove(); this.sceneEl = null;
      setPref3d(false);
      toast("3D isn't available on this device, staying in 2D.");
    } finally {
      this.loading3d = false; this.view3dBtn.classList.remove('busy');
    }
  }

  /** The 3D scene entered / left the view-yourself camera (from the Me button, a tap on the scene, or a view switch). */
  private onMeView(on: boolean) {
    this.viewMeBtn.setAttribute('aria-pressed', String(on));
    this.viewMeBtn.setAttribute('aria-label', on ? 'Back to the table view' : 'Look at your character');
    this.recenterBtn.classList.add('hidden');
  }

  /** First person (camera at my character's eyes) vs the overhead 3D view. Remembered across visits. */
  private setFirstPerson(on: boolean) {
    setPref1p(on);
    this.view1pBtn.setAttribute('aria-pressed', String(on));
    this.view1pBtn.setAttribute('aria-label', on ? 'Overhead 3D view' : 'First-person view');
    this.recenterBtn.classList.add('hidden');
    this.scene?.setFirstPerson(on);
  }

  private renderTitle(v: View) {
    const lvl = v.level;
    let sub = `Blinds ${short(lvl.sb)}/${short(lvl.bb)}`;
    if (v.level.next && v.level.nextIn) sub += `, up in ${v.level.nextIn}`;
    if (v.status === 'paused') sub = 'Paused';
    this.titleEl.replaceChildren(h('b', {}, v.settings.name), h('small', {}, sub));
  }

  private renderNet() {
    const s = this.s;
    const msg: Record<string, string> = { connecting: s.host ? 'Opening the table…' : 'Finding the table…', reconnecting: 'Reconnecting…' };
    const pill = s.net === 'reconnecting' || (s.net === 'connecting' && !!s.view);
    if (s.net === 'reconnecting') this.reconnSince ||= Date.now(); else this.reconnSince = 0;
    this.netPill.textContent = msg[s.net] || '';
    this.netPill.classList.toggle('hidden', !pill);
    const ok = s.net === 'online', warn = s.net === 'connecting' || s.net === 'reconnecting';
    this.netDot.className = 'net-dot' + (ok ? '' : warn ? ' warn' : ' bad');
    const label = ok ? `Connected${s.host ? ' (you are dealing)' : ''}${relayAvailable ? ', relay ready' : ''}` : warn ? 'Reconnecting' : 'Disconnected';
    this.netDot.setAttribute('aria-label', label); this.netDot.title = label;
    const gateText: Record<string, [string, string]> = {
      notfound: ["Can't reach the host", `Their screen may be asleep. Ask them to open ${THEME.brand} (table ${s.code}). We'll keep trying in the background.`],
      kicked: ['You were removed', 'The dealer removed you from this table.'],
      replaced: ['Opened somewhere else', 'This table is open in another tab or window on this device.'],
      closed: ['Table closed', s.lastError || 'The dealer closed this table.'],
    };
    const g = gateText[s.net] || (s.net === 'connecting' && !s.view ? [msg.connecting, s.host ? 'Registering your table code.' : `Connecting to table ${s.code}. Keep this tab open.`] as [string, string] : null);
    if (g) {
      if (!this.gate) { this.gate = h('div', { class: 'gate' }); this.root.append(this.gate); }
      const waiting = s.net === 'connecting' || s.net === 'notfound';
      this.gate.replaceChildren(h('div', { class: 'panel' }, h('h2', {}, g[0]), h('p', {}, g[1]),
        h('div', { class: 'dock-row' },
          s.net === 'notfound' ? h('button', { class: 'btn btn-ivory', id: 'retry-join', onclick: () => s.guest?.retry() }, 'Retry') : null,
          !waiting || s.net === 'notfound' || !s.host ? h('button', { class: 'btn btn-ghost', onclick: () => this.onLeave() }, 'Back to lobby') : null)));
    } else if (this.gate) { this.gate.remove(); this.gate = null; }
  }

  private seatViewSig(sv: SeatView | null, v: View, i: number) {
    const hand = v.hand;
    return JSON.stringify([sv, hand?.id, hand?.toAct === i, hand?.deadline, hand?.result ? Object.keys(hand.result.payouts) : 0, v.mySeat, v.isHost, hand?.result?.best?.[i], this.bubbles.has(i)]);
  }

  private renderSeats(v: View) {
    const n = v.settings.maxSeats, P = this.pos!;
    while (this.seatEls.length < n) {
      const el = h('div', { class: 'seat' });
      const b = h('div', { class: 'bet hidden num' });
      this.stage.append(el, b);
      this.seatEls.push(el); this.betEls.push(b);
    }
    const r = v.hand?.result;
    const winners = new Set<number>(r ? Object.entries(r.payouts).filter(([s, a]) => a > 0 && r.pots.some((p) => p.winners.includes(+s) && (p.eligible > 1 || r.uncontested))).map(([s]) => +s) : []);
    const anyFree = v.seats.some((x) => !x);
    for (let i = 0; i < n; i++) {
      const el = this.seatEls[i], sv = v.seats[i], vis = this.visual(i, v);
      const p = P.seat[vis];
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
      // bets
      const bEl = this.betEls[i], bp = P.bet[vis];
      bEl.style.left = bp.x + 'px'; bEl.style.top = bp.y + 'px';
      if (sv && sv.bet > 0) {
        const txt = short(sv.bet);
        if (bEl.dataset.v !== txt) { bEl.replaceChildren(chipEl(sv.bet), txt); bEl.dataset.v = txt; bEl.classList.remove('hidden'); bEl.style.animation = 'none'; void bEl.offsetWidth; bEl.style.animation = ''; }
      } else if (!bEl.classList.contains('hidden')) { bEl.classList.add('hidden'); bEl.dataset.v = ''; }

      const sig = this.seatViewSig(sv, v, i);
      if (this.seatSig[i] === sig) continue;
      this.seatSig[i] = sig;
      el.className = 'seat';
      el.replaceChildren();
      if (!sv) {
        el.classList.add('empty');
        const canSit = v.mySeat < 0 && anyFree;
        const hostAdd = v.isHost && v.mySeat >= 0;
        if (!canSit && !hostAdd) { el.classList.add('dead'); el.append(h('div', { class: 'ava' }, '')); continue; }
        el.append(h('button', { 'aria-label': canSit ? `Sit in seat ${i + 1}` : `Seat a bot in seat ${i + 1}`, onclick: () => this.tapEmpty(i) },
          h('div', { class: 'ava' }, canSit ? 'Sit' : '+ Bot')));
        continue;
      }
      const hand = v.hand;
      const acting = !!hand && hand.street !== 'done' && hand.toAct === i;
      if (i === v.mySeat) el.classList.add('me');
      if (sv.folded && hand?.street !== 'done') el.classList.add('folded');
      if (sv.sittingOut || sv.busted) el.classList.add('out');
      if (acting) el.classList.add('acting');
      if (winners.has(i)) el.classList.add('winner');
      const ava = THEME.characters
        ? h('div', { class: 'ava char', style: { '--ava': charColor(sv.char) } as any }, h('span', { class: 'face', html: avatarSvg(sv.char, winners.has(i) ? 'happy' : sv.busted ? 'sad' : 'normal') }))
        : h('div', { class: 'ava', style: { '--ava': avatarColor(sv.pid) } as any }, initials(sv.name));
      const look = this.looks.get(i);
      if (look && look.pid === sv.pid) { if (look.hood) ava.classList.add('hood'); if (look.shades) ava.append(h('span', { class: 'shades', html: SHADES_SVG })); }
      if (sv.bot) ava.append(h('span', { class: 'bot-tag' }, 'BOT'));
      if (sv.isHost) ava.append(h('span', { class: 'host-tag', title: 'Dealer', html: ICON.crown }));
      if (acting && hand!.deadline) {
        const total = hand!.turnMs || 1, left = Math.max(0, hand!.deadline - (Date.now() + this.s.skew));
        const C = 2 * Math.PI * 30;
        const ring = h('div', { html: `<svg class="ring" viewBox="0 0 66 66"><circle class="track" cx="33" cy="33" r="30"/><circle cx="33" cy="33" r="30" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg>` }).firstElementChild as SVGElement;
        const c = ring.querySelectorAll('circle')[1] as SVGCircleElement;
        c.animate([{ strokeDashoffset: String(C * (1 - left / total)), stroke: left / total < 0.3 ? '#e2553f' : '#ecd29a' }, { strokeDashoffset: String(C), stroke: '#e2553f' }], { duration: left, fill: 'forwards' });
        ava.append(ring);
      }
      // cards: face-down for others in the hand, face-up when shown
      if (sv.hasCards || (sv.cards && i !== v.mySeat)) {
        const shown = sv.cards && i !== v.mySeat;
        const best = r?.best[i] || [];
        const hole = h('div', { class: 'hole' + (shown ? ' up' : '') });
        if (shown) for (const c of sv.cards!) hole.append(cardEl(c, (best.includes(c) && winners.has(i) ? 'lift ' : '') + 'flip'));
        else if (i !== v.mySeat) hole.append(cardEl(null), cardEl(null));
        if (hole.childElementCount) el.append(hole);
      }
      el.append(ava);
      const plate = h('div', { class: 'plate' }, h('div', { class: 'name' }, sv.name), h('div', { class: 'stack num' }, sv.busted ? THEME.bustLabel : short(sv.stack)));
      el.append(plate);
      const label = sv.sittingOut && !sv.busted ? 'Sitting out' : sv.allIn ? 'All-in' : hand?.street !== 'done' ? sv.last : '';
      if (winners.has(i) && r) el.append(h('div', { class: 'tag raise' }, '+' + short(r.payouts[i])));
      else if (label && label !== 'Small blind' && label !== 'Big blind') {
        const cls = label === 'Fold' ? 'fold' : label === 'All-in' ? 'allin' : label === 'Raise' || label === 'Bet' ? 'raise' : '';
        el.append(h('div', { class: 'tag ' + cls }, label));
      }
      if (sv.away) el.append(h('div', { class: 'away' }, 'Offline'));
      if (v.isHost && i !== v.mySeat) {
        ava.style.cursor = 'pointer';
        ava.addEventListener('click', () => openHostPanel(this.s, i));
      }
      if (this.bubbles.has(i)) {
        const line = [...this.s.chat].reverse().find((l) => l.kind === 'chat' && l.seat === i);
        if (line) el.append(h('div', { class: 'bubble' }, line.text));
      }
    }
    // dealer button
    const hand = v.hand;
    if (hand && hand.button >= 0 && v.seats[hand.button]) {
      const d = P.dealer[this.visual(hand.button, v)];
      this.dealerEl.classList.remove('hidden');
      this.dealerEl.style.left = d.x + 'px'; this.dealerEl.style.top = d.y + 'px';
    } else this.dealerEl.classList.add('hidden');
  }

  private renderCenter(v: View) {
    const hand = v.hand, r = hand?.result;
    const live = !!hand && hand.street !== 'done';
    const potNow = live ? hand!.pot : 0;
    this.potEl.classList.toggle('empty', !potNow);
    if (potNow) this.potEl.replaceChildren(chipEl(potNow), 'Pot ' + fmt(potNow));
    // board
    const board = hand?.board || [];
    const best = new Set<Card>();
    const showdown = r && !r.uncontested;
    if (showdown) for (const p of r!.pots.filter((p) => p.eligible > 1).slice(0, 1)) for (const w of p.winners) (r!.best[w] || []).forEach((c) => best.add(c));
    const sig = JSON.stringify([hand?.id, board, showdown ? [...best] : 0]);
    if (sig !== this.boardSig) {
      const ph = this.prev?.hand;
      const prevLen = ph && hand && ph.id === hand.id ? ph.board.length : 0;
      this.boardSig = sig;
      const kids: HTMLElement[] = [];
      for (let k = 0; k < 5; k++) {
        if (k < board.length) {
          const c = board[k];
          const cls = (showdown ? (best.has(c) ? 'lift ' : 'dim ') : '') + (k >= prevLen ? 'flip' : '');
          const el = cardEl(c, cls);
          if (k >= prevLen) el.style.animationDelay = (k - prevLen) * 110 + 'ms';
          kids.push(el);
        } else kids.push(h('div', { class: 'slot' }));
      }
      this.boardEl.replaceChildren(...kids);
    }
    this.boardEl.classList.toggle('hidden', !hand);
    // result banner
    if (r) {
      const key = 'r' + hand!.id;
      if (this.bannerEl.dataset.k !== key) {
        this.bannerEl.dataset.k = key;
        const name = (s: number) => (s === v.mySeat ? 'You' : v.seats[s]?.name || 'Seat ' + (s + 1));
        const pots = r.pots.filter((p) => p.eligible > 1 || r.uncontested);
        const main = pots[0];
        const who = main.winners.map(name).join(' & ');
        const verb = main.winners.length > 1 ? 'split' : who === 'You' ? 'win' : 'wins';
        const extra = pots.slice(1).map((p) => `side pot ${fmt(p.amount)} to ${p.winners.map(name).join(' & ')}`).join(', ');
        const quip = THEME.quip(main.winners.length > 1 ? 'split' : who === 'You' ? 'me' : 'other');
        this.bannerEl.replaceChildren(h('b', {}, `${who} ${verb} ${fmt(main.amount)}`), h('small', {}, [quip, main.hand, extra].filter(Boolean).join('. ')));
        this.bannerEl.classList.remove('show'); void this.bannerEl.offsetWidth; this.bannerEl.classList.add('show');
      }
    } else { this.bannerEl.replaceChildren(); this.bannerEl.dataset.k = ''; }
    // idle message
    this.msgEl.replaceChildren();
    if (!live && !r) {
      const seated = v.seats.filter((x) => x && !x.sittingOut && x.stack > 0).length;
      if (v.status === 'paused') this.msgEl.append('Paused by the dealer.');
      else if (v.isHost) {
        if (seated >= 2) this.msgEl.append(v.status === 'playing' ? 'Shuffling…' : 'Everyone ready?', v.status === 'playing' ? '' : h('div', {}, h('button', { class: 'btn btn-brass', onclick: () => this.s.host!.deal() }, 'Deal the first hand')));
        else this.msgEl.append('Waiting for players. Send the link, or fill a seat with a bot.', h('div', { class: 'dock-row', style: { marginTop: '10px' } },
          h('button', { class: 'btn btn-ivory btn-sm', onclick: () => openShare(this.s.code) }, 'Invite friends'),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => this.s.host!.addBot() }, 'Add a bot')));
      } else this.msgEl.append(seated >= 2 && v.status === 'playing' ? 'Shuffling…' : `Waiting for ${v.hostName} to deal.`);
    }
  }

  private renderVerify() {
    const v = this.s.view;
    const hand = v?.hand;
    if (!hand) { this.verifyEl.replaceChildren(); return; }
    const c = this.s.verifiedFor(hand.id);
    if (!c) { this.verifyEl.replaceChildren(); return; }
    const ok = c.board === false || c.mine === false ? false : true;
    const text = c.board === true ? 'Deck checked' : 'Deck sealed';
    this.verifyEl.replaceChildren(h('span', { html: ICON.shield, style: { width: '13px', height: '13px', display: 'inline-flex' } }), ok ? text : 'Deck check failed');
    this.verifyEl.style.color = ok ? '' : '#f29b8f';
    this.verifyEl.onclick = () => this.openFair();
  }

  // ---------------- dock ----------------
  private renderDock(v: View) {
    const me = v.mySeat >= 0 ? v.seats[v.mySeat] : null;
    const hand = v.hand;
    const L = v.legal;
    const sig = JSON.stringify([this.peekId, me, hand?.id, hand?.street, hand?.board, hand?.toAct, L, this.raiseOpen, this.raiseTo, this.preFold, this.eqVal, v.status, v.settings.allowRebuy, v.seats.filter(Boolean).length, hand?.result ? 1 : 0]);
    if (sig === this.dockSig) return;
    this.dockSig = sig;
    const d = this.dock;
    d.replaceChildren();
    d.append(h('div', { class: 'timebar' + (L ? '' : ' hidden') }, h('i', {})));
    if (!me) {
      const free = v.seats.some((x) => !x);
      d.append(h('div', { class: 'dock-note' }, free ? "You're watching. Take any open seat." : "You're watching. The table is full."));
      if (free) d.append(h('div', { class: 'dock-row' }, h('button', { class: 'btn btn-brass', style: { minWidth: '200px' }, onclick: () => this.s.send({ t: 'sit' }) }, 'Take a seat')));
      return;
    }
    // my hand
    const myCards = me.cards;
    const inHand = me.inHand && !!myCards;
    const cardsEl = h('div', { class: 'mycards' + (me.folded ? ' folded' : '') });
    const r = hand?.result;
    const best = r?.best[v.mySeat] || [];
    // hole cards stay face-down until you tap them (per hand); once the table has seen them they stay up
    const faceUp = inHand && (this.peekId === hand!.id || me.shown);
    if (inHand && faceUp) {
      const isNew = this.lastFaceUp !== hand!.id;
      this.lastFaceUp = hand!.id;
      for (const c of myCards!) { const ce = cardEl(c, (best.includes(c) && r && (r.payouts[v.mySeat] || 0) > 0 ? 'lift ' : '') + (isNew ? 'flip' : '')); cardsEl.append(ce); }
    } else if (inHand) {
      if (this.lastFaceUp === hand!.id) this.lastFaceUp = -1;
      cardsEl.append(cardEl(null), cardEl(null));
    } else cardsEl.append(h('div', { class: 'slot' }), h('div', { class: 'slot', style: { marginLeft: '-12px' } }));
    const hint = h('div', { class: 'hint' });
    if (inHand && !faceUp) {
      hint.append(h('b', {}, me.folded ? 'Folded' : 'Your cards'), h('small', {}, 'Tap to peek'));
    } else if (inHand && !me.folded) {
      const board = hand!.board;
      const name = board.length >= 3 ? evaluate([...myCards!, ...board]).name : startingHandName(myCards!);
      hint.append(h('b', {}, name));
      const live = hand!.street !== 'done';
      const opp = v.seats.filter((x, i) => x && i !== v.mySeat && x.inHand && !x.folded).length;
      if (live && opp > 0) {
        this.computeEquity(myCards!, board, opp);
        if (this.eqVal != null) {
          hint.append(h('small', {}, `${Math.round(this.eqVal * 100)}% to win against ${opp}`), h('div', { class: 'meter' }, h('i', { style: { width: Math.round(this.eqVal * 100) + '%' } })));
        }
      }
    } else if (me.folded && inHand) hint.append(h('b', {}, 'Folded'), h('small', {}, 'Next hand soon.'));
    else if (me.sittingOut || me.busted) hint.append(h('b', {}, me.busted ? 'Out of chips' : 'Sitting out'));
    else hint.append(h('b', {}, hand && hand.street !== 'done' ? 'Dealt in next hand' : 'Ready'), h('small', {}, v.status === 'paused' ? 'The dealer paused the game.' : ''));
    const stack = h('div', { class: 'mystack' }, h('b', { class: 'num' }, short(me.stack)), h('small', {}, THEME.stackLabel));
    const raising = !!(L && this.raiseOpen && L.canRaise);
    // while the raise panel is open it takes this row's place, so the table above doesn't lose space to it
    const peek = h('button', { type: 'button', class: 'peek' + (faceUp ? ' up' : ''), 'aria-label': faceUp ? 'Hide my cards' : 'Peek at my cards', disabled: !inHand || me.shown,
      onclick: () => { this.peekId = this.peekId === hand!.id ? -1 : hand!.id; this.dockSig = ''; this.renderDock(v); } }, cardsEl, hint);
    if (!raising) d.append(h('div', { class: 'myhand' }, peek, stack));
    else this.raiseCards = cardsEl;

    // controls
    if (L) {
      if (this.preFold && this.preHand === hand!.id) {
        this.preFold = false;
        setTimeout(() => this.act(L.check ? 'check' : 'fold'), 150);
        return;
      }
      if (this.raiseOpen && L.canRaise) d.append(this.raisePanel(v));
      const callLabel = L.check ? h('button', { class: 'btn btn-ivory', onclick: () => this.act('check') }, 'Check')
        : h('button', { class: 'btn btn-ivory', onclick: () => this.act('call') }, L.call >= me.stack ? 'All-in' : 'Call', h('small', { class: 'num' }, fmt(L.call)));
      const raiseWord = (hand!.currentBet === 0 || (hand!.street === 'preflop' && false)) ? 'Bet' : 'Raise';
      let raiseBtn: HTMLElement;
      if (!L.canRaise) raiseBtn = h('button', { class: 'btn btn-brass', disabled: true }, raiseWord);
      else if (this.raiseOpen) raiseBtn = h('button', { class: 'btn btn-brass', onclick: () => this.act('raise', this.raiseTo) }, this.raiseTo >= L.maxRaiseTo ? 'All-in' : `${raiseWord} to`, h('small', { class: 'num' }, fmt(this.raiseTo)));
      else raiseBtn = h('button', { class: 'btn btn-brass', onclick: () => { this.raiseOpen = true; this.raiseTo = L.minRaiseTo; this.dockSig = ''; this.renderDock(v); } }, L.minRaiseTo >= L.maxRaiseTo ? 'All-in' : raiseWord, h('small', { class: 'num' }, L.minRaiseTo >= L.maxRaiseTo ? fmt(L.maxRaiseTo) : 'min ' + fmt(L.minRaiseTo)));
      const foldBtn = this.raiseOpen ? h('button', { class: 'btn btn-ghost', onclick: () => { this.raiseOpen = false; this.dockSig = ''; this.renderDock(v); } }, 'Cancel')
        : h('button', { class: 'btn btn-ox', onclick: () => this.act('fold') }, 'Fold');
      d.append(h('div', { class: 'actions' }, foldBtn, callLabel, raiseBtn));
      this.tickClock();
      return;
    }
    this.raiseOpen = false;
    if (me.busted) {
      d.append(h('div', { class: 'dock-row' },
        v.settings.allowRebuy ? h('button', { class: 'btn btn-brass', onclick: () => this.s.send({ t: 'rebuy' }) }, `Rebuy ${fmt(v.settings.buyIn)}`) : null,
        h('button', { class: 'btn btn-ghost', onclick: () => this.s.send({ t: 'stand' }) }, 'Stand up')));
      return;
    }
    if (me.sittingOut) {
      d.append(h('div', { class: 'dock-row' }, h('button', { class: 'btn btn-brass', style: { minWidth: '200px' }, onclick: () => this.s.send({ t: 'sitout', out: false }) }, "I'm back")));
      return;
    }
    if (inHand && !me.folded && !me.allIn && hand!.street !== 'done') {
      const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
      cb.checked = this.preFold && this.preHand === hand!.id;
      cb.addEventListener('change', () => { this.preFold = cb.checked; this.preHand = hand!.id; });
      d.append(h('div', { class: 'pre' }, h('label', {}, cb, 'Check / fold when it’s my turn')));
      return;
    }
    // after the hand: offer to show cards the table hasn't seen
    if (hand?.street === 'done' && inHand && !me.shown) {
      d.append(h('div', { class: 'dock-row' }, h('button', { class: 'btn btn-ghost btn-sm', id: 'show-cards', onclick: () => this.s.send({ t: 'show', hand: hand.id }) }, 'Show my cards')));
      return;
    }
    if (me.allIn && hand?.street !== 'done') { d.append(h('div', { class: 'dock-note' }, "You're all-in. Good luck.")); return; }
    if (!hand || hand.street === 'done') {
      const others = v.seats.filter((x, i) => x && i !== v.mySeat).length;
      if (!others) d.append(h('div', { class: 'dock-row' }, h('button', { class: 'btn btn-ivory', onclick: () => openShare(this.s.code) }, 'Invite friends')));
    }
  }

  private raiseCards: HTMLElement | null = null;
  /** Hand id whose hole cards I've flipped up; -1 = hidden. */
  private peekId = -1;
  private lastFaceUp = -1;

  private raisePanel(v: View) {
    const L = v.legal!, hand = v.hand!;
    const me = v.seats[v.mySeat]!;
    const bets = v.seats.reduce((a, x) => a + (x?.bet || 0), 0);
    const potAfterCall = hand.pot + bets + L.call;
    const clamp = (x: number) => Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, Math.round(x)));
    const presets: { label: string; to: number }[] = [
      { label: 'Min', to: L.minRaiseTo },
      { label: '½ pot', to: clamp(hand.currentBet + potAfterCall / 2) },
      { label: '¾ pot', to: clamp(hand.currentBet + potAfterCall * 0.75) },
      { label: 'Pot', to: clamp(hand.currentBet + potAfterCall) },
      { label: 'All-in', to: L.maxRaiseTo },
    ];
    if (hand.street === 'preflop' && hand.currentBet <= v.level.bb) {
      presets[1] = { label: '2.5×', to: clamp(v.level.bb * 2.5) };
      presets[2] = { label: '3×', to: clamp(v.level.bb * 3) };
    }
    const step = Math.max(1, v.level.sb);
    const amt = h('div', { class: 'raise-amt num' });
    const slider = h('input', { type: 'range', class: 'bet-slider', min: L.minRaiseTo, max: L.maxRaiseTo, step: 1, 'aria-label': 'Raise amount' }) as HTMLInputElement;
    const set = (x: number, fromSlider = false) => {
      x = clamp(x);
      // snap to the small blind unless all-in
      if (x < L.maxRaiseTo) x = clamp(Math.round(x / step) * step);
      this.raiseTo = x;
      amt.replaceChildren(fmt(x), h('small', {}, x >= L.maxRaiseTo ? 'all-in' : `${Math.round((x - hand.currentBet) / Math.max(1, potAfterCall) * 100)}% of the pot`));
      if (!fromSlider) slider.value = String(x);
      const p = L.maxRaiseTo > L.minRaiseTo ? ((x - L.minRaiseTo) / (L.maxRaiseTo - L.minRaiseTo)) * 100 : 100;
      slider.style.setProperty('--p', p + '%');
      presetRow.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(presets[i].to === x)));
      const rb = this.dock.querySelector('.actions .btn-brass');
      if (rb) rb.replaceChildren(x >= L.maxRaiseTo ? 'All-in' : `${hand.currentBet === 0 ? 'Bet' : 'Raise'} to`, h('small', { class: 'num' }, fmt(x)));
    };
    slider.addEventListener('input', () => set(Number(slider.value), true));
    const presetRow = h('div', { class: 'presets' }, ...presets.map((p) => h('button', { type: 'button', onclick: () => set(p.to) }, p.label)));
    const panel = h('div', { class: 'raise-panel' },
      h('div', { class: 'raise-top' }, amt, this.raiseCards ? h('div', { class: 'raise-cards' }, this.raiseCards) : null),
      presetRow,
      h('div', { class: 'slider-row' },
        h('button', { type: 'button', 'aria-label': 'Less', onclick: () => set(this.raiseTo - Math.max(step, v.level.bb)) }, '−'),
        slider,
        h('button', { type: 'button', 'aria-label': 'More', onclick: () => set(this.raiseTo + Math.max(step, v.level.bb)) }, '+')));
    queueMicrotask(() => set(this.raiseTo || L.minRaiseTo));
    return panel;
  }

  private act(type: 'fold' | 'check' | 'call' | 'raise' | 'allin', to?: number) {
    const v = this.s.view;
    if (!v?.hand || !v.legal) return;
    this.raiseOpen = false;
    this.s.send({ t: 'act', type, to, hand: v.hand.id });
    // optimistic: hide controls until the host confirms
    this.dock.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
  }

  private tickClock() {
    if (this.reconnSince && !this.s.host && Date.now() - this.reconnSince > 10000) this.netPill.textContent = "Can't reach the host. Their screen may be asleep.";
    const v = this.s.view, bar = this.dock.querySelector('.timebar') as HTMLElement | null;
    if (!v?.hand || !bar) return;
    const hand = v.hand;
    if (!v.legal || !hand.deadline) { bar.classList.add('hidden'); return; }
    const left = Math.max(0, hand.deadline - (Date.now() + this.s.skew));
    const f = Math.min(1, left / (hand.turnMs || 1));
    bar.classList.remove('hidden');
    bar.classList.toggle('low', f < 0.3);
    (bar.firstElementChild as HTMLElement).style.width = f * 100 + '%';
  }

  private computeEquity(hole: Card[], board: Card[], opp: number) {
    const key = hole.join() + '|' + board.join() + '|' + opp;
    if (key === this.eqKey) return;
    this.eqKey = key; this.eqVal = null;
    setTimeout(() => {
      if (this.eqKey !== key) return;
      this.eqVal = equity(hole, board, opp, board.length >= 3 ? 700 : 500);
      this.dockSig = '';
      if (this.s.view) this.renderDock(this.s.view);
    }, 30);
  }

  // ---------------- effects (sound + motion) ----------------
  private effects(v: View, prev: View | null) {
    const P = this.pos!;
    const hand = v.hand, ph = prev?.hand;
    if (!hand) return;
    const sameHand = ph && ph.id === hand.id;
    const seatXY = (s: number) => P.seat[this.visual(s, v)];
    if (!sameHand) {
      // deal: card backs fly from the middle to each seat
      this.seatSig = [];
      const order = v.seats.map((x, i) => (x?.inHand ? i : -1)).filter((i) => i >= 0);
      sfx.deal(Math.min(order.length * 2, 8));
      requestAnimationFrame(() => {
        order.forEach((s, k) => {
          const el = this.seatEls[s];
          const p = seatXY(s);
          el.querySelectorAll('.hole .card').forEach((c, j) => {
            (c as HTMLElement).animate([{ transform: `translate(${P.center.x - p.x}px, ${P.center.y - p.y}px) scale(0.6)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, {}], { duration: 420, delay: (j * order.length + k) * 70, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
          });
        });
      });
      return;
    }
    // bets moving into the pot at the end of a street or hand
    const prevBets = ph!.street !== hand.street || (!ph!.result && hand.result);
    if (prevBets && prev) {
      let any = false;
      prev.seats.forEach((x, i) => {
        if (x && x.bet > 0) { any = true; this.fly(P.bet[this.visual(i, v)], P.pot, x.bet, 0); }
      });
      if (any) sfx.chips();
    }
    if (hand.board.length > ph!.board.length) setTimeout(() => sfx.flip(), 150);
    // action sounds
    v.seats.forEach((x, i) => {
      const px = prev?.seats[i];
      if (!x || !px || x.pid !== px.pid) return;
      if (x.bet > px.bet && hand.street === ph!.street) sfx.chips();
      if (x.last !== px.last && hand.street === ph!.street) { if (x.last === 'Check') sfx.check(); else if (x.last === 'Fold') sfx.fold(); }
    });
    // pot to the winners
    if (hand.result && !ph!.result) {
      const r = hand.result;
      setTimeout(() => {
        for (const [s, a] of Object.entries(r.payouts)) if (a > 0 && v.seats[+s]) this.fly(P.pot, seatXY(+s), a, 0);
        if ((r.payouts[v.mySeat] || 0) > 0) sfx.win(); else sfx.chips();
      }, prevBets ? 420 : 0);
    }
    if (v.legal && !prev?.legal) { sfx.turn(); navigator.vibrate?.(30); }
  }

  private fly(from: XY, to: XY, amount: number, delay: number) {
    const el = h('div', { class: 'fly' }, chipEl(amount));
    el.style.left = '0px'; el.style.top = '0px';
    this.stage.append(el);
    const a = el.animate([{ transform: `translate(${from.x - 10}px, ${from.y - 10}px)`, opacity: 1 }, { transform: `translate(${to.x - 10}px, ${to.y - 10}px)`, opacity: 0.9 }], { duration: 480, delay, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'both' });
    a.onfinish = () => el.remove();
  }

  private bubble(seat: number, _text: string) {
    clearTimeout(this.bubbles.get(seat));
    this.bubbles.set(seat, window.setTimeout(() => { this.bubbles.delete(seat); this.seatSig[seat] = ''; if (this.s.view) this.renderSeats(this.s.view); }, 4500));
    this.seatSig[seat] = '';
    if (this.s.view) this.renderSeats(this.s.view);
  }

  /** What tapping an empty seat does for this user, as a short label (mirrors the 2D seat buttons). */
  private emptyAction(v: View, i: number) {
    if (v.seats[i]) return null;
    const anyFree = v.seats.some((x) => !x);
    if (v.mySeat < 0 && anyFree) return 'Sit';
    if (v.isHost && v.mySeat >= 0) return '+ Bot';
    return null;
  }

  // ---------------- table actions (cosmetic "tells") ----------------
  private closeTray() { this.tray?.remove(); this.tray = null; this.emoteBtn?.classList.remove('on'); }

  private toggleTray() {
    if (this.tray) { this.closeTray(); return; }
    const v = this.s.view;
    if (!v || v.mySeat < 0) return;
    const tray = h('div', { class: 'emote-tray', role: 'dialog', 'aria-label': 'Table actions' });
    tray.addEventListener('pointerdown', (e) => e.stopPropagation());
    const send = (em: Emote, extra: { target?: number; coin?: 'btc' | 'doge' } = {}) => {
      if (Date.now() - this.lastEmoteAt < 1500) { toast('Easy there. One move at a time.'); return; }
      this.lastEmoteAt = Date.now();
      this.s.send({ t: 'emote', e: em.id, ...extra });
      this.closeTray();
    };
    const btn = (em: Emote) => h('button', { class: 'emote-chip', 'data-e': em.id, onclick: () => {
      if (em.target) return this.pickTarget(tray, em, send);
      if (em.id === 'tip') return this.pickCoin(tray, em, send);
      send(em);
    } }, h('span', { class: 'ei' }, em.icon), em.label);
    const sugg = this.suggestions(v).map((id) => emoteById(id)!).filter(Boolean);
    const groups: [string, Emote['group'][]][] = [['Chips', ['chips']], ['Cards', ['cards']], ['Table', ['table']], ['Body language', ['body']]];
    if (THEME.characters) groups.push(['Pepe', ['pepe']]);
    if (sugg.length) tray.append(h('div', { class: 'et-h' }, 'Right now'), h('div', { class: 'et-row' }, ...sugg.map(btn)));
    for (const [title, gs] of groups) tray.append(h('div', { class: 'et-h' }, title), h('div', { class: 'et-row' }, ...EMOTES.filter((e) => gs.includes(e.group)).map(btn)));
    tray.append(h('div', { class: 'et-foot' }, 'Just for show: everyone sees it, nothing changes in the hand.'));
    this.stage.append(tray);
    this.tray = tray;
    this.emoteBtn.classList.add('on');
    const away = (e: Event) => { if (!tray.isConnected) { document.removeEventListener('pointerdown', away); return; } if (!(e.target as HTMLElement).closest?.('#emote-btn')) { this.closeTray(); document.removeEventListener('pointerdown', away); } };
    setTimeout(() => document.addEventListener('pointerdown', away), 0);
  }

  private pickTarget(tray: HTMLElement, em: Emote, send: (em: Emote, x?: { target?: number }) => void) {
    const v = this.s.view!;
    const opp = v.seats.map((sv, i) => ({ sv, i })).filter((x) => x.sv && x.i !== v.mySeat);
    tray.replaceChildren(h('div', { class: 'et-h' }, `${em.icon} Stare down who?`), h('div', { class: 'et-row' },
      ...opp.map(({ sv, i }) => h('button', { class: 'emote-chip', 'data-target': String(i), onclick: () => send(em, { target: i }) }, sv!.name)),
      h('button', { class: 'emote-chip ghost', onclick: () => { this.closeTray(); this.toggleTray(); } }, 'Back')));
  }

  private pickCoin(tray: HTMLElement, em: Emote, send: (em: Emote, x?: { coin?: 'btc' | 'doge' }) => void) {
    tray.replaceChildren(h('div', { class: 'et-h' }, 'Tip the dealer in…'), h('div', { class: 'et-row coins' },
      h('button', { class: 'emote-chip coin btc', 'data-coin': 'btc', onclick: () => send(em, { coin: 'btc' }) }, h('span', { class: 'coin-ico btc' }, '₿'), 'BTC'),
      h('button', { class: 'emote-chip coin doge', 'data-coin': 'doge', onclick: () => send(em, { coin: 'doge' }) }, h('span', { class: 'coin-ico doge' }, 'Ð'), 'DOGE'),
      h('button', { class: 'emote-chip ghost', onclick: () => { this.closeTray(); this.toggleTray(); } }, 'Back')),
      h('div', { class: 'et-foot' }, 'Play money: no chips leave your stack, no wallets.'));
  }

  /** Context-aware picks: what a live player might do right now. */
  private suggestions(v: View): string[] {
    const hand = v.hand, me = v.seats[v.mySeat], r = hand?.result;
    const out: string[] = [];
    if (r && me) {
      const won = (r.payouts[v.mySeat] || 0) > 0;
      const big = r.pots.reduce((a, p) => a + p.amount, 0) >= v.level.bb * 20;
      if (won) out.push('restack', 'tip');
      else if (me.hasCards && !me.folded && big) out.push('slam', 'sigh');
      if (!r.uncontested) out.push('clap');
    } else if (hand && hand.street !== 'done' && me) {
      if (hand.toAct === v.mySeat) out.push(v.legal?.check ? 'knock' : 'hover', 'stare', 'recheck');
      else if (me.folded) out.push('sip', 'phone', 'leanback');
      else out.push('riffle', 'protector', 'recheck');
    } else out.push('riffle', 'sip', 'stretch');
    return [...new Set(out)].slice(0, 4);
  }

  private playEmote(m: EmoteMsg) {
    const v = this.s.view, em = emoteById(m.e);
    if (!v || !em) return;
    const sv = v.seats[m.seat];
    if (!sv) return;
    // sunglasses / hoodie are toggles
    let look = this.looks.get(m.seat);
    if (!look || look.pid !== sv.pid) { look = { pid: sv.pid, shades: false, hood: false }; this.looks.set(m.seat, look); }
    let toggled: boolean | undefined;
    let verb = em.verb;
    if (m.e === 'shades') { toggled = look.shades = !look.shades; verb = look.shades ? 'puts on sunglasses' : 'takes off the sunglasses'; }
    if (m.e === 'hoodie') { toggled = look.hood = !look.hood; verb = look.hood ? 'pulls the hoodie up' : 'drops the hood'; }
    if (m.e === 'stare') verb = `stares down ${m.target === v.mySeat ? 'you' : v.seats[m.target ?? -1]?.name || 'the table'}`;
    if (m.e === 'tip') verb = m.coin === 'doge' ? 'tips the dealer 1 DOGE' : 'tips the dealer 1 sat';
    const who = m.seat === v.mySeat ? 'You' : sv.name;
    const text = `${who} ${m.seat === v.mySeat ? selfVerb(verb) : verb}`;
    this.seatSig[m.seat] = '';
    if (this.scene) { this.scene.emote(m.seat, m.e, text, { target: m.target, coin: m.coin, toggled }); this.render(true); return; }
    this.render(true);
    this.emote2d(m, em, text);
  }

  private emote2d(m: EmoteMsg, em: Emote, text: string) {
    const v = this.s.view!, P = this.pos;
    if (!P) return;
    const vis = this.visual(m.seat, v), p = P.seat[vis];
    const el = this.seatEls[m.seat];
    const ava = el?.querySelector('.ava') as HTMLElement | null;
    // caption bubble + icon above the seat
    const fx = h('div', { class: 'emote-fx' }, h('span', { class: 'ei' }, em.id === 'tip' ? (m.coin === 'doge' ? 'Ð' : '₿') : em.icon), h('span', {}, text));
    fx.style.left = p.x + 'px'; fx.style.top = p.y + 'px';
    this.stage.append(fx);
    fx.animate([{ opacity: 0, transform: 'translate(-50%, -40%) scale(0.8)' }, { opacity: 1, transform: 'translate(-50%, -100%) scale(1)', offset: 0.12 }, { opacity: 1, transform: 'translate(-50%, -110%)', offset: 0.85 }, { opacity: 0, transform: 'translate(-50%, -130%)' }], { duration: 2600, easing: 'ease-out' }).onfinish = () => fx.remove();
    const K: Record<string, Keyframe[]> = {
      nod: [{ transform: 'none' }, { transform: 'translateY(4px) rotateX(20deg)' }, { transform: 'none' }, { transform: 'translateY(4px) rotateX(20deg)' }, { transform: 'none' }],
      headshake: [{ transform: 'none' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(10deg)' }, { transform: 'rotate(-8deg)' }, { transform: 'none' }],
      shrug: [{ transform: 'none' }, { transform: 'translateY(-7px) rotate(-4deg)' }, { transform: 'translateY(-7px) rotate(4deg)' }, { transform: 'none' }],
      sigh: [{ transform: 'none' }, { transform: 'scale(1.04, 0.9) translateY(3px)' }, { transform: 'none' }],
      knock: [{ transform: 'none' }, { transform: 'translateY(4px)' }, { transform: 'none' }, { transform: 'translateY(4px)' }, { transform: 'none' }],
      slam: [{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.08)' }, { transform: 'translateY(5px) scale(0.95)' }, { transform: 'none' }],
      clap: [{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }],
      leanback: [{ transform: 'none' }, { transform: 'scale(0.86) translateY(-6px)', offset: 0.3 }, { transform: 'scale(0.86) translateY(-6px)', offset: 0.7 }, { transform: 'none' }],
      leanin: [{ transform: 'none' }, { transform: 'scale(1.14) translateY(5px)', offset: 0.3 }, { transform: 'scale(1.14) translateY(5px)', offset: 0.7 }, { transform: 'none' }],
      stretch: [{ transform: 'none' }, { transform: 'scale(0.94, 1.16) translateY(-5px)' }, { transform: 'none' }],
      drum: [{ transform: 'none' }, { transform: 'rotate(2deg)' }, { transform: 'rotate(-2deg)' }, { transform: 'rotate(2deg)' }, { transform: 'rotate(-2deg)' }, { transform: 'none' }],
      glance: [{ transform: 'none' }, { transform: 'translateY(4px) rotate(6deg)', offset: 0.3 }, { transform: 'translateY(4px) rotate(6deg)', offset: 0.7 }, { transform: 'none' }],
      phone: [{ transform: 'none' }, { transform: 'translateY(5px)', filter: 'brightness(1.3)', offset: 0.2 }, { transform: 'translateY(5px)', filter: 'brightness(1.3)', offset: 0.8 }, { transform: 'none' }],
      cover: [{ transform: 'none' }, { transform: 'rotate(-5deg) scale(0.96)' }, { transform: 'none' }],
      laser: [{ filter: 'none' }, { filter: 'drop-shadow(0 0 10px #ff2a2a) saturate(1.6)' }, { filter: 'none' }, { filter: 'drop-shadow(0 0 10px #ff2a2a) saturate(1.6)' }, { filter: 'none' }],
      hodl: [{ transform: 'none' }, { transform: 'scale(0.9, 0.96)' }, { transform: 'none' }],
      smug: [{ transform: 'none' }, { transform: 'rotate(-6deg)' }, { transform: 'none' }],
      feels: [{ transform: 'none' }, { transform: 'translateY(3px) scale(0.96)' }, { transform: 'none' }],
      stare: [{ transform: 'none' }, { transform: 'scale(1.1)', offset: 0.2 }, { transform: 'scale(1.1)', offset: 0.8 }, { transform: 'none' }],
    };
    const kf = K[m.e];
    if (ava && kf) ava.animate(kf, { duration: m.e === 'leanback' || m.e === 'leanin' || m.e === 'phone' ? 1800 : 900, easing: 'ease-in-out' });
    if ((m.e === 'smug' || m.e === 'feels') && ava) {
      const face = ava.querySelector('.face');
      const sv = v.seats[m.seat];
      if (face && sv) { face.innerHTML = avatarSvg(sv.char, m.e === 'smug' ? 'happy' : 'sad'); setTimeout(() => { this.seatSig[m.seat] = ''; if (this.s.view) this.renderSeats(this.s.view); }, 2400); }
    }
    // chips: a little stack that riffles / restacks / flies
    const chipsFx = ['riffle', 'restack', 'trick', 'splash', 'tip', 'hodl', 'glance'];
    if (chipsFx.includes(m.e)) {
      const amt = v.seats[m.seat]?.stack || 100;
      const pile = h('div', { class: 'emote-chips' });
      const n = m.e === 'trick' || m.e === 'tip' ? 1 : 5;
      for (let k = 0; k < n; k++) { const c = m.e === 'tip' ? h('span', { class: 'coin-ico ' + (m.coin === 'doge' ? 'doge' : 'btc') }, m.coin === 'doge' ? 'Ð' : '₿') : chipEl(amt); c.style.setProperty('--k', String(k)); pile.append(c); }
      const sx = p.x + (P.center.x - p.x) * 0.28, sy = p.y + (P.center.y - p.y) * 0.28;
      pile.style.left = sx + 'px'; pile.style.top = sy + 'px';
      this.stage.append(pile);
      const kids = [...pile.children] as HTMLElement[];
      let a: Animation;
      if (m.e === 'tip' || m.e === 'splash') {
        const tx = m.e === 'tip' ? P.center.x : P.pot.x, ty = m.e === 'tip' ? P.center.y - P.h / 2 + 10 : P.pot.y;
        const dx = tx - sx, dy = ty - sy;
        a = pile.animate(m.e === 'tip'
          ? [{ transform: 'translate(-50%,-50%)' }, { transform: `translate(calc(-50% + ${dx / 2}px), calc(-50% + ${dy / 2 - 40}px)) rotateY(540deg)` }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotateY(1080deg) scale(0.4)`, opacity: 0 }]
          : [{ transform: 'translate(-50%,-50%)' }, { transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${dy * 0.55}px))`, offset: 0.5 }, { transform: 'translate(-50%,-50%)', opacity: 0.4 }], { duration: 1100, easing: 'ease-in-out' });
      } else {
        kids.forEach((c, k) => c.animate(m.e === 'trick'
          ? [{ transform: 'translateY(0) rotateX(0)' }, { transform: 'translateY(-22px) rotateX(720deg)' }, { transform: 'translateY(0) rotateX(1440deg)' }]
          : [{ transform: `translateY(${-k * 3}px)` }, { transform: `translate(${(k % 2 ? 8 : -8)}px, ${-k * 3 - 8}px)` }, { transform: `translateY(${-k * 3}px)` }], { duration: m.e === 'restack' ? 1000 : 600, iterations: m.e === 'riffle' ? 2 : 1, delay: k * 50, fill: 'both' }));
        a = pile.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1600 });
      }
      a.onfinish = () => pile.remove();
    }
    if (['recheck', 'hover', 'cardshuffle', 'protector'].includes(m.e)) {
      const hole = el?.querySelector('.hole') as HTMLElement | null;
      if (hole) hole.animate(m.e === 'cardshuffle' ? [{ transform: 'none' }, { transform: 'translateX(6px) rotate(6deg)' }, { transform: 'translateX(-6px) rotate(-6deg)' }, { transform: 'none' }]
        : m.e === 'protector' ? [{ filter: 'none' }, { filter: 'drop-shadow(0 0 6px var(--brass-hi))' }, { filter: 'none' }]
        : [{ transform: 'none' }, { transform: 'translateY(-6px) rotateX(35deg)' }, { transform: 'none' }], { duration: m.e === 'hover' ? 1800 : 900, iterations: 1 });
      if (m.seat === v.mySeat) { const mc = this.dock.querySelector('.mycards') as HTMLElement | null; mc?.animate([{ transform: 'none' }, { transform: 'translateY(-5px) rotateX(30deg)' }, { transform: 'none' }], { duration: 900 }); }
    }
    if (m.e === 'sip' && ava) { const cup = h('div', { class: 'emote-cup' }, '🥃'); ava.append(cup); cup.animate([{ transform: 'translate(10px,10px) rotate(0)' }, { transform: 'translate(-4px,-6px) rotate(-30deg)', offset: 0.5 }, { transform: 'translate(10px,10px) rotate(0)' }], { duration: 1600 }).onfinish = () => cup.remove(); }
    if (m.e === 'slam') this.stage.animate([{ transform: 'none' }, { transform: 'translate(2px,1px)' }, { transform: 'translate(-2px,-1px)' }, { transform: 'none' }], { duration: 300, delay: 200 });
  }

  // ---------------- interactions ----------------
  private tapEmpty(seat: number) {
    const v = this.s.view!;
    if (v.mySeat < 0) { this.s.send({ t: 'sit', seat }); return; }
    if (v.isHost) this.s.host!.addBot(seat);
  }

  private leave() {
    if (this.s.host) {
      sheet((b, close) => {
        b.append(h('h2', {}, 'Close the table?'), h('p', { class: 'sub' }, 'You are the dealer. Leaving ends the game for everyone at this table.'),
          h('div', { class: 'row2' }, h('button', { class: 'btn btn-ghost', onclick: close }, 'Stay'), h('button', { class: 'btn btn-ox', onclick: () => { close(); this.onLeave(); } }, 'Close table')));
      });
      return;
    }
    this.onLeave();
  }

  private openMenu() {
    const s = this.s, v = s.view;
    const me = v && v.mySeat >= 0 ? v.seats[v.mySeat] : null;
    sheet((b, close) => {
      const item = (icon: string, label: string, fn: () => void, note = '') => h('button', { onclick: () => { close(); fn(); } }, h('span', { html: icon, style: { display: 'contents' } }), label, note ? h('small', {}, note) : null);
      b.append(h('h2', {}, v?.settings.name || 'Table'), h('p', { class: 'sub' }, `Dealer: ${v?.hostName || ''}. ${v?.watchers ? `${v.watchers} watching.` : ''}`));
      const list = h('div', { class: 'menu-list' },
        item(ICON.share, 'Invite friends', () => openShare(s.code), s.code),
        item(ICON.chat, 'Chat and table log', () => this.openChat()),
        item(ICON.history, 'Hand history', () => this.openHistory()),
        me && !me.busted ? item(ICON.coffee, me.sittingOut ? "I'm back" : 'Sit out next hand', () => s.send({ t: 'sitout', out: !me.sittingOut })) : null,
        me && v!.settings.allowRebuy && me.stack < v!.settings.buyIn && !(me.inHand && v!.hand?.street !== 'done') ? item(ICON.plus, 'Rebuy', () => s.send({ t: 'rebuy' }), `to ${fmt(v!.settings.buyIn)}`) : null,
        me ? item(ICON.stand, 'Stand up', () => s.send({ t: 'stand' }), 'keep your chips') : null,
        item(ICON.user, 'Change my name', () => this.rename()),
        THEME.characters ? item(ICON.user, 'Change my look', () => openCustomizer((k) => this.s.send({ t: 'char', char: k }))) : null,
        item(soundOn() ? ICON.sound : ICON.mute, soundOn() ? 'Sound on' : 'Sound off', () => { setSound(!soundOn()); toast(soundOn() ? 'Sound on' : 'Sound off'); }),
        item(ICON.shield, 'Fair play', () => this.openFair()),
        v?.isHost ? item(ICON.sliders, 'Dealer controls', () => openHostPanel(s)) : null,
        item(ICON.back, s.host ? 'Close table' : 'Leave table', () => this.leave()));
      b.append(list);
    });
  }

  private rename() {
    sheet((b, close) => {
      const input = h('input', { class: 'input', maxlength: 16, value: this.s.view?.seats[this.s.view.mySeat]?.name || '', autofocus: true, 'aria-label': 'Your name' }) as HTMLInputElement;
      const save = () => { const n = input.value.trim(); if (n) this.s.send({ t: 'name', name: n }); close(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      b.append(h('h2', {}, 'Your name'), h('div', { class: 'stack' }, input, h('button', { class: 'btn btn-brass', onclick: save }, 'Save name')));
    });
  }

  private openChat() {
    this.unread = 0; this.chatBadge.classList.add('hidden');
    let showLog = false;
    const close = sheet((b) => {
      const log = h('div', { class: 'chat-log', 'aria-live': 'polite' });
      const lineEl = (l: ChatLine) => h('div', { class: 'chat-line ' + l.kind }, l.kind === 'chat' ? h('b', {}, l.name) : null, l.text);
      const fill = () => {
        log.replaceChildren(...this.s.chat.filter((l) => showLog || l.kind !== 'log').map(lineEl));
        log.scrollTop = log.scrollHeight;
      };
      const input = h('input', { class: 'input', placeholder: 'Say something nice', maxlength: 200, 'aria-label': 'Chat message', enterkeyhint: 'send' }) as HTMLInputElement;
      const send = () => { const t = input.value.trim(); if (t) { this.s.send({ t: 'chat', text: t }); input.value = ''; } };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
      const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
      cb.addEventListener('change', () => { showLog = cb.checked; fill(); });
      b.append(h('div', {}, h('h2', {}, 'Chat'), h('label', { class: 'chat-filter' }, cb, 'Show every action')), log, h('div', { class: 'chat-form' }, input, h('button', { class: 'btn btn-brass', onclick: send }, 'Send')));
      fill();
      this.chatOpen = (l) => { if (showLog || l.kind !== 'log') { log.append(lineEl(l)); log.scrollTop = log.scrollHeight; } };
      setTimeout(() => input.focus(), 50);
    }, 'chat-sheet');
    const obs = new MutationObserver(() => { if (!document.querySelector('.chat-sheet')) { this.chatOpen = null; obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
    void close;
  }

  private openHistory() {
    const s = this.s;
    s.send({ t: 'history' });
    const close = sheet((b) => {
      const list = h('div', { class: 'hist' }, h('p', { class: 'sub' }, 'Loading…'));
      b.append(h('h2', {}, 'Hand history'), h('p', { class: 'sub' }, 'The last 30 hands at this table. Folded cards stay private.'), list);
      const fill = () => {
        if (!s.history.length) { list.replaceChildren(h('p', { class: 'sub' }, 'No hands played yet.')); return; }
        list.replaceChildren(...s.history.map((hs) => {
          const c = s.verifiedFor(hs.id);
          const mark = c?.board === true ? h('span', { class: 'tick' }, 'Deck checked') : c?.board === false ? h('span', { class: 'cross' }, 'Deck check failed') : null;
          return h('div', { class: 'hist-item' },
            h('div', { class: 'hist-head' }, h('b', {}, `Hand ${hs.id}`), h('small', { style: { color: 'var(--ivory-dim)' } }, `Blinds ${hs.blinds}`), mark),
            hs.board.length ? h('div', { class: 'hist-board' }, ...hs.board.map((c2) => cardEl(c2))) : null,
            ...hs.players.map((p) => h('div', { class: 'hist-p' }, h('span', {}, p.name, p.hand ? h('small', { style: { color: 'var(--ivory-dim)' } }, ' ' + p.hand) : null),
              h('span', { class: 'mini' }, ...(p.cards || []).map((c2) => cardEl(c2))),
              h('span', { class: 'num ' + (p.net > 0 ? 'pos' : p.net < 0 ? 'neg' : '') }, (p.net > 0 ? '+' : '') + fmt(p.net)))),
            h('details', {}, h('summary', { style: { cursor: 'pointer', color: 'var(--ivory-dim)', fontSize: '13px', marginTop: '6px' } }, 'Play by play'), h('ol', { class: 'hist-lines' }, ...hs.lines.map((l) => h('li', {}, l)))));
        }));
      };
      const un = s.on((c) => { if (c === 'history') fill(); });
      const obs = new MutationObserver(() => { if (!b.isConnected) { un(); obs.disconnect(); } });
      obs.observe(document.body, { childList: true });
      if (s.history.length) fill();
    });
    void close;
  }

  private openFair() {
    const s = this.s, v = s.view;
    const c = v?.hand ? s.verifiedFor(v.hand.id) : undefined;
    sheet((b, close) => {
      b.append(h('h2', {}, 'Fair play'),
        h('p', { class: 'sub' }, `There is no game server. ${v?.hostName || 'The dealer'}'s browser shuffles with a cryptographic random generator and sends each player only their own cards.`),
        h('p', { class: 'sub' }, 'Before anyone acts, the dealer seals the deck: it publishes a fingerprint of every card position. Your own cards are checked against the seal as soon as they arrive, and the board and every shown hand are checked when the hand ends. So the dealer can’t swap cards mid-hand without it showing.'),
        h('p', { class: 'sub' }, 'What the seal can’t do: stop the dealer’s own device from knowing the cards. For a game with real stakes, deal from a device that isn’t playing, like a laptop or a TV, and turn on “I’m only dealing” when you open the table.'),
        c ? h('div', { class: 'panel' },
          h('div', {}, h('b', {}, `Hand ${c.id}`), h('small', { style: { color: 'var(--ivory-dim)', marginLeft: '8px' } }, 'seal ' + c.root.slice(0, 16))),
          h('div', {}, c.mine === null ? 'You were not dealt in.' : c.mine ? h('span', { class: 'tick' }, 'Your cards match the seal') : h('span', { class: 'cross' }, 'Your cards do not match the seal')),
          h('div', {}, c.board === null ? 'Board check runs when the hand ends.' : c.board ? h('span', { class: 'tick' }, 'Board and shown hands match the seal') : h('span', { class: 'cross' }, 'Board or shown cards do not match the seal'))) : '',
        h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn btn-ghost', style: { width: '100%' }, onclick: close }, 'Done')));
    });
  }
}

const ICON_HAND = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11.5v-7a1.5 1.5 0 0 1 3 0V12"/><path d="M14 6.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.4 14.6a1.5 1.5 0 0 1 2.3-1.9L8 14"/></svg>';
const ICON_RECENTER = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';
const SHADES_SVG = '<svg viewBox="0 0 60 20"><rect x="3" y="3" width="23" height="13" rx="6" fill="#0c0c0e"/><rect x="34" y="3" width="23" height="13" rx="6" fill="#0c0c0e"/><rect x="24" y="6" width="12" height="3" fill="#0c0c0e"/><rect x="7" y="5" width="8" height="3" rx="1.5" fill="rgba(255,255,255,.35)"/><rect x="38" y="5" width="8" height="3" rx="1.5" fill="rgba(255,255,255,.35)"/></svg>';

/** "riffles their chips" -> "riffle your chips" (for "You …"). */
function selfVerb(verb: string) {
  const [w, ...rest] = verb.split(' ');
  const base = /(ch|sh|ss|x)es$/.test(w) ? w.slice(0, -2) : /s$/.test(w) ? w.slice(0, -1) : w;
  return [base, ...rest].join(' ').replace(/\btheir\b/g, 'your').replace(/\bthey\b/g, 'you');
}

const PREF_3D = 'felt.view3d';
function pref3d() { try { return localStorage.getItem(PREF_3D) === '1'; } catch { return false; } }
function setPref3d(on: boolean) { try { if (on) localStorage.setItem(PREF_3D, '1'); else localStorage.removeItem(PREF_3D); } catch { /* ignore */ } }
const PREF_1P = 'felt.view1p';
function pref1p() { try { return localStorage.getItem(PREF_1P) === '1'; } catch { return false; } }
function setPref1p(on: boolean) { try { if (on) localStorage.setItem(PREF_1P, '1'); else localStorage.removeItem(PREF_1P); } catch { /* ignore */ } }

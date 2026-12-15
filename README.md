# Felt

Texas Hold'em with friends, in the browser. One person starts a table and sends the link; everyone else opens
it on their phone and sits down. There are no accounts, no downloads and no game server: the browser of the
person who opened the table deals the cards and runs the game, and every other player connects to it directly
over WebRTC. Chips are play money.

Live at **https://felt-holdem.vercel.app**

The same code also ships a second skin, **Pepe Hold'em** (https://pepe-holdem.vercel.app): a Bitcoin and Boy's
Club themed table with sats instead of chips and a customizable avatar for every player. See [Themes](#themes).

## Features

- **Lobby and open tables.** Tables can be listed publicly so anyone can find them and watch or sit in. Listing
  is optional and can be switched off at any time.
- **Invite by link, code or QR.** Every table has a five-character code, a shareable `/t/CODE` link and a QR
  code. The native share sheet is used where the device supports it.
- **Spectate.** Join as a watcher, then take any open seat.
- **Rising blinds.** Blinds can go up every 10 hands, every 15 minutes or every 30 minutes, following a schedule
  that roughly doubles every two levels. Or keep them fixed.
- **Side pots** for any number of all-in players.
- **Sit out, stand up and rebuy.** Players can sit out the next hand, stand up and keep their chips, and buy
  back in when rebuys are enabled.
- **Chat** with speech bubbles at the seats, plus an optional play-by-play log.
- **Dealer controls.** The table creator can start and pause the game, change the clock, stakes, blind schedule
  and buy-in, override any player's chip count, remove players, add or remove bots, and post announcements.
- **Bots** that weigh Monte Carlo equity against pot odds, with a little aggression and the occasional bluff.
- **Turn clock** of 15, 30 or 60 seconds (or none). When time runs out the player checks if they can and folds
  otherwise; two timeouts in a row sit them out automatically.
- **Hand history** of the last 30 hands: board, shown cards, hand names, chip results and a full play-by-play.
  Folded cards stay private.
- **Deck seal.** Every deck is committed to before the first action and checked by each player's browser (see
  [Fairness and trust](#fairness-and-trust)).
- **Hand-strength hint.** Your current hand in plain English ("Ace-queen suited", "Two pair, kings and sevens")
  and an estimated chance of winning against the live opponents, computed by Monte Carlo simulation on your
  own device.
- **Mobile first.** Designed for phones in portrait, with large touch targets, a bottom action dock, raise
  presets (min, 2.5x / 3x preflop, half pot, three-quarter pot, pot, all-in) and a slider. Keeps the screen awake
  while you play where the browser allows it. Works on desktop too.
- **Synthesized sounds.** Card snaps, chip clicks, a turn chime and a win flourish, generated with the Web Audio
  API (no audio files). Can be muted.

- **Private hole cards.** Your two cards are dealt face down on your own screen too; tap them to peek, tap again
  to hide. Handy when someone is looking over your shoulder.
- **Show your cards.** After a hand you can show cards nobody saw (a fold, an uncontested win). They appear at
  your seat and in the hand history, and they are checked against the deck seal like any other shown hand.
- **3D view.** A small "3D" button at the right edge switches to a three.js table seen from your own seat: felt and rail,
  board, pot and bet chips, dealer button, every player as their avatar with name, stack, turn timer and cards, and
  your own cards in front of you (still tap-to-peek). Drag to look around; it is only a renderer, so all controls stay
  the same. three.js is loaded only when you switch, and phones without WebGL stay in 2D. The choice is remembered.
- **3D characters and first person.** In 3D every player is a real 3D character, built procedurally in three.js (no
  model files): in Pepe Hold'em each base character (every Pepe variant, Brett, Andy, Landwolf, Carnivore) and every
  hat, eyewear (including animated laser eyes), outfit, chain, parrot and watch (dials baked from the watch art); in
  Felt a simple toy figure in the player's colour with an initials badge. They breathe, blink, look at whoever is
  acting, think with a hand on the chin, push chips, toss folded cards and celebrate wins. Once 3D is on, the "1P"
  button above it switches to first person: you sit in your chair at your character's eye height, see your own
  hands (and watch) and the others seated around the table; drag to look around. Parts are merged per body part into
  a few shared geometries and one toon material, big tables use simpler models, and idle animation runs at 30 fps.
- **Table actions.** The hand button next to it opens the little things players do at a live table: chip riffles,
  restacks and tricks, a card protector, re-checking cards, knocking the table, a sip, a stare-down, sunglasses,
  a hoodie, "nice hand", slamming the table, tipping the dealer in BTC or DOGE (and a few Pepe extras). They play
  on that player's seat for everyone, in 2D and 3D (where each one is an animation of that player's character, and of
  your own hands in first person). Purely cosmetic: no chips move and no cards are shown. The dealer's
  browser relays them, at most one per player every 1.5 seconds.
- **Resilient connections.** Players who lock their phone, switch apps or reload come back to the same seat; a
  connection whose ICE fails or stalls is renegotiated from scratch. A dot in the top bar shows the connection
  state. A friend joining while the dealer's phone is asleep is told so after about 8 seconds (with a Retry button)
  instead of waiting forever; the dealer's browser re-registers the table code as soon as it is back on screen. TURN relays (Twilio) are used when configured, so phones on carrier-grade NAT can connect.

## Themes

The game logic is identical across themes; a theme (`src/theme/`) only changes names, copy, money formatting,
avatars and styling. The theme is chosen at build time with `VITE_THEME`, by hostname at runtime, or with
`?theme=boysclub` / `?theme=felt` for local testing.

| Theme | Site | Notes |
|---|---|---|
| `felt` | https://felt-holdem.vercel.app | Card-room look: baize felt, leather rail, brass. |
| `boysclub` | https://pepe-holdem.vercel.app | Pepe-green felt with a Bitcoin-orange rail; stacks in sats (1 chip = 100 sats); ₿ chips and card backs; meme-voice copy ("Feels good man", "WAGMI", "Rekt"). Every player builds an avatar: a base character (Classic, Smug, Feels, Comfy, Bitcoin or Rare Pepe, or Brett, Andy, Landwolf) plus hat, eyewear, outfit, watch and extras. Bots get random looks. |

Each theme keeps its own table codes and open-tables list. **Play money only**: sats in Pepe Hold'em are
pretend; there are no wallets and no real cryptocurrency anywhere.

*Unofficial fan tribute. Boy's Club characters © Matt Furie. Not affiliated.* All avatar and watch artwork is
original vector drawing made for this project; no third-party images are used. No watch brand names or logos are
drawn on the watch art.

## How it works

```
                 PeerJS signalling (connection setup only)
                                |
        guest  <--WebRTC-->  DEALER BROWSER  <--WebRTC-->  guest
                              (engine, clock,
        guest  <--WebRTC-->   bots, deck)     <--WebRTC-->  spectator
```

- **Star topology.** The table code maps to a well-known PeerJS peer id. The dealer's browser registers that id
  on the public PeerJS signalling server; guests connect to it and exchange messages over WebRTC data channels.
  Signalling is only used to set up connections; game traffic goes peer to peer (or through a TURN relay when
  one is configured).
- **Host-authoritative.** The dealer's browser owns the game state. Guests send intents (sit, act, chat, rebuy)
  and receive a per-player view that contains only the cards that player is allowed to see. The dealer saves the
  table to `localStorage`, so reloading the dealer's tab resumes the same table.

### Source layout

| Path | What it does |
| --- | --- |
| `src/engine/cards.ts` | Card encoding and a crypto-random shuffle |
| `src/engine/evaluator.ts` | Seven-card hand evaluator and hand names |
| `src/engine/pots.ts` | Main and side pot construction |
| `src/engine/table.ts` | Pure no-limit Hold'em state machine: blinds, turn order, legal actions, streets, showdown, payouts, blind levels |
| `src/engine/odds.ts` | Monte Carlo equity and starting-hand names |
| `src/engine/bot.ts` | Bot decisions |
| `src/game/host.ts` | The dealer: runs the engine, clocks, bots, deck commitments, persistence and per-player views |
| `src/game/session.ts` | One table from this browser's point of view (dealer or guest); verifies deck commitments |
| `src/net/link.ts` | PeerJS / WebRTC transport: host link, guest link with reconnects and a heartbeat watchdog |
| `src/ui/*` | Home screen, table screen, dealer panel, invite sheet, sounds, styles |
| `api/lobby.js` | Open-tables list, stored in Vercel Runtime Cache (no database). Listings expire after 70 seconds without a heartbeat, and only the table's dealer can update or remove its listing |
| `api/ice.js` | Optional TURN relay credentials via Twilio when `TURN_TWILIO_ACCOUNT_SID`, `TURN_TWILIO_KEY_SID` and `TURN_TWILIO_KEY_SECRET` are set; STUN only otherwise |

The engine under `src/engine/` has no I/O or timers and is covered by the unit tests in `test/`.

## Fairness and trust

Felt has no game server, so someone has to deal, and that someone is the browser that opened the table. Be clear
about what that means:

**The dealer's device knows every card.** It shuffles the deck and holds everyone's hole cards in memory. A
player who is also dealing, and who is willing to open the browser's developer tools, could see other players'
cards. This is the basic trade-off of a host-authoritative peer-to-peer design.

**What the deck seal does.** When a hand is dealt, the dealer publishes a commitment for every one of the 52 deck
positions: a full SHA-256 hash of the card plus a random 128-bit per-position salt. Each player's browser works
out the deal order itself (from the button and the seats dealt in), receives the salts for its own two cards and
checks that they open exactly its two positions and match the cards on screen; a missing opening counts as a
failure. When the hand ends, the dealer reveals the salts for the board and for every hand shown at showdown, and
every browser checks that each opening sits at the position the dealing order puts it, matches the card shown on
the table, and that nothing is missing, duplicated or extra. The result appears as "Deck checked" on the
table and in the hand history.

This proves that the deck order was fixed before anyone acted: the dealer cannot swap the turn or river, or
change a shown hand, after seeing how the betting went, without the check failing.

**What it does not prove.** It does not prove the shuffle was random, and it does not stop the dealer's device
from reading hole cards. Folded and unshown hands are never revealed, so they are not checked.

**Identity.** Your browser keeps a random device token that never leaves it; each table only ever sees a
per-table credential derived from it, so a dealer cannot reuse your identity at another table.

**Recommendation.** For games where it matters, deal from a device that is not playing, such as a laptop or a TV.
Turn on **"I'm only dealing"** when you open the table and the dealer's screen runs the game without taking a
seat.

**Future direction.** Moving the dealer to a small server-authoritative realtime backend (for example a
WebSocket server, a Cloudflare Durable Object or PartyKit) would remove the need to trust the dealer's device,
since no player would hold the deck.

## Known limits

- **The dealer's tab must stay open.** If the dealer closes the tab, the table closes for everyone.
- **A sleeping phone pauses the table.** If the dealer's phone locks or the browser is backgrounded, guests see
  the table as reconnecting until the dealer returns. Another good reason to deal from a laptop or TV.
- **Interrupted hands are voided.** If the dealer's page reloads in the middle of a hand, that hand is called off
  and every bet is returned.
- **Relay depends on configuration.** Without a TURN server, connections between phones behind carrier-grade
  NAT can fail. Set the `TURN_TWILIO_*` environment variables (see `api/ice.js`) to enable a relay; append
  `?relay=1` to a URL to force relay-only connections when testing.
- **Public signalling.** Connection setup uses the free public PeerJS server; if it is down, new tables cannot be
  opened or joined.

## Rules implemented

No-limit Texas Hold'em, 2 to 9 players.

- Heads-up: the button posts the small blind and acts first before the flop, and last after it.
- Minimum raise is the size of the last full bet or raise. An all-in that is less than a full raise does not
  reopen the betting for players who have already acted.
- Side pots are built from each player's total commitment; folded chips stay in the pots as dead money.
- Split pots divide evenly; odd chips go to the first winner to the left of the button.
- Uncalled bets are returned to the player who made them.
- Busted players sit out until they rebuy (when rebuys are enabled).

## Develop

Requires Node.js 18 or newer.

```sh
npm install
npm run dev      # Vite dev server at http://localhost:5173
npm test         # Vitest unit tests (engine, evaluator, pots, bots, SHA-256)
npm run build    # type-check and build to dist/
```

The `/api/*` routes are Vercel Functions and do not run under `vite dev`. Locally the open-tables list shows as
unavailable and WebRTC uses STUN only; creating and joining tables by code or link still works.

## Deploy

The project deploys to [Vercel](https://vercel.com) as a Vite app with two Node functions in `api/`.
`vercel.json` rewrites `/t/:code` to the single-page app. Import the repository in Vercel (or run `vercel` from
the project directory) and deploy. `scripts/deploy.sh` deploys Felt; `scripts/deploy-pepe.sh` builds with
`VITE_THEME=boysclub` and deploys the same source to a separate Vercel project. Optionally set the three `TURN_TWILIO_*` environment variables to enable a TURN
relay. The open-tables list uses Vercel Runtime Cache and needs no further setup.

## Credits

Inspired by [Pocket Poker](https://pocketpoker.co) ([github.com/coretechs/pocketpoker](https://github.com/coretechs/pocketpoker)).
Felt is a clean-room implementation; no code was copied.

## License

[MIT](LICENSE)

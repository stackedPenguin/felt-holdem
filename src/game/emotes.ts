// Table "actions": the little things players do at a live poker table (chip riffles, a knock, a sip, a stare).
// Purely cosmetic. A player sends { t: 'emote' }, the host rate-limits it and relays it to everyone; nothing here
// ever touches cards or chips in the game state.

/** How a seat animates. The 2D and 3D renderers each map these to their own motion. */
export type EmoteAnim =
  | 'riffle' | 'restack' | 'trick' | 'protector' | 'recheck' | 'cardshuffle' | 'knock' | 'drum' | 'shades' | 'hoodie'
  | 'sip' | 'glance' | 'stare' | 'hover' | 'splash' | 'sigh' | 'shrug' | 'nod' | 'headshake' | 'cover' | 'leanback'
  | 'leanin' | 'stretch' | 'phone' | 'clap' | 'slam' | 'tip' | 'smug' | 'feels' | 'laser' | 'hodl';

export interface Emote {
  id: EmoteAnim;
  /** Button text in the tray. */
  label: string;
  icon: string;
  /** What everyone else reads, after the player's name: "riffles chips". */
  verb: string;
  group: 'chips' | 'cards' | 'table' | 'body' | 'pepe';
  /** Needs a target seat (stare down). */
  target?: boolean;
}

export const EMOTES: Emote[] = [
  { id: 'riffle', label: 'Chip riffle', icon: '🪙', verb: 'riffles a stack of chips', group: 'chips' },
  { id: 'restack', label: 'Restack', icon: '🧱', verb: 'restacks and counts chips', group: 'chips' },
  { id: 'trick', label: 'Chip trick', icon: '🤹', verb: 'rolls a chip across the knuckles', group: 'chips' },
  { id: 'glance', label: 'Glance at stack', icon: '👀', verb: 'glances at their stack', group: 'chips' },
  { id: 'splash', label: 'Fake splash', icon: '💦', verb: 'reaches for the pot… and stops', group: 'chips' },
  { id: 'tip', label: 'Tip the dealer', icon: '🫴', verb: 'tips the dealer', group: 'chips' },
  { id: 'recheck', label: 'Re-check cards', icon: '🂠', verb: 're-checks their hole cards', group: 'cards' },
  { id: 'protector', label: 'Card protector', icon: '🛡️', verb: 'puts a protector on their cards', group: 'cards' },
  { id: 'cardshuffle', label: 'Shuffle cards', icon: '🔀', verb: 'shuffles their cards face down', group: 'cards' },
  { id: 'hover', label: 'Slow-roll hover', icon: '⏳', verb: 'hovers over their cards…', group: 'cards' },
  { id: 'knock', label: 'Knock table', icon: '✊', verb: 'knocks the table', group: 'table' },
  { id: 'drum', label: 'Drum fingers', icon: '🥁', verb: 'drums their fingers', group: 'table' },
  { id: 'slam', label: 'Slam table', icon: '💥', verb: 'slams the table', group: 'table' },
  { id: 'clap', label: 'Nice hand', icon: '👏', verb: 'says "nice hand"', group: 'table' },
  { id: 'sip', label: 'Sip drink', icon: '🥃', verb: 'takes a sip', group: 'table' },
  { id: 'phone', label: 'Check phone', icon: '📱', verb: 'checks their phone', group: 'table' },
  { id: 'stare', label: 'Stare down', icon: '🎯', verb: 'stares down', group: 'body', target: true },
  { id: 'shades', label: 'Sunglasses', icon: '🕶️', verb: 'adjusts their sunglasses', group: 'body' },
  { id: 'hoodie', label: 'Hoodie', icon: '🧥', verb: 'pulls the hoodie up', group: 'body' },
  { id: 'nod', label: 'Nod', icon: '🙂', verb: 'nods', group: 'body' },
  { id: 'headshake', label: 'Head shake', icon: '🙅', verb: 'shakes their head', group: 'body' },
  { id: 'shrug', label: 'Shrug', icon: '🤷', verb: 'shrugs', group: 'body' },
  { id: 'sigh', label: 'Sigh', icon: '😮‍💨', verb: 'sighs', group: 'body' },
  { id: 'cover', label: 'Hand over mouth', icon: '🤭', verb: 'covers their mouth', group: 'body' },
  { id: 'leanback', label: 'Lean back', icon: '🛋️', verb: 'leans back', group: 'body' },
  { id: 'leanin', label: 'Lean in', icon: '🧐', verb: 'leans in', group: 'body' },
  { id: 'stretch', label: 'Stretch', icon: '🙆', verb: 'stretches', group: 'body' },
  { id: 'smug', label: 'Smug grin', icon: '😏', verb: 'grins smugly', group: 'pepe' },
  { id: 'feels', label: 'Feels bad', icon: '😢', verb: 'feels bad, man', group: 'pepe' },
  { id: 'laser', label: 'Laser eyes', icon: '🔴', verb: 'flashes laser eyes', group: 'pepe' },
  { id: 'hodl', label: 'HODL', icon: '₿', verb: 'hugs their sats. HODL', group: 'pepe' },
];

const BY_ID = new Map(EMOTES.map((e) => [e.id, e] as const));
export function emoteById(id: unknown): Emote | undefined { return typeof id === 'string' ? BY_ID.get(id as EmoteAnim) : undefined; }
export function isEmote(id: unknown): id is EmoteAnim { return emoteById(id) !== undefined; }

/** Minimum gap between two actions from the same player, enforced by the host. */
export const EMOTE_GAP_MS = 1500;

/** Relayed to every client. `n` is a per-table sequence number. */
export interface EmoteMsg { t: 'emote'; n: number; seat: number; e: EmoteAnim; target?: number; coin?: 'btc' | 'doge' }

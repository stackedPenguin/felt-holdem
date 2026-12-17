// Contract between the table screen (2D HTML controls) and the lazily loaded three.js renderer.
// The 3D view is purely a renderer of the same View state; it never sends game intents itself.
import type { View } from '../../game/types';
import type { EmoteAnim } from '../../game/emotes';

export type Mood = 'normal' | 'happy' | 'sad';

export interface Scene3DOptions {
  /** Visual theme: 'felt' = classic green felt + leather rail; 'boysclub' = Pepe-green felt, Bitcoin-orange rail. */
  theme: 'felt' | 'boysclub';
  /** Avatar art for a seat as a standalone SVG string (Pepe theme), or null to draw an initials disc (Felt). */
  avatarSvg(seat: number, mood: Mood): string | null;
  /** Avatar string for a seat ("smug:crown:shades:..."), or null (Pepe theme: the 3D character). */
  avatar(seat: number): string | null;
  /** Start in first-person view. */
  firstPerson?: boolean;
  /** Initials-disc colour for a seat (Felt theme). */
  avatarColor(seat: number): string;
  initials(name: string): string;
  /** Money formatting, e.g. "1,200" or "1,200 sats"; short = "1.2k". */
  fmt(n: number): string;
  short(n: number): string;
  /** User tapped their own hole cards in 3D: toggle peek (the screen owns the state). */
  onPeek(): void;
  /** Host clock in ms (Date.now() + skew), for turn timers. */
  clock(): number;
  /** Tap on a player (host opens the player panel) or an empty seat (sit / add bot). */
  onSeatTap(seat: number): void;
  /** Label for an empty seat the user can act on ("Sit", "+ Bot"), or null. */
  emptyAction(seat: number): string | null;
  /** The user dragged the camera away from (true) or back to (false) the default view. */
  onOrbit(away: boolean): void;
  /** The view-yourself camera turned on or off (also when the scene leaves it by itself, e.g. on a tap). */
  onMeView?(on: boolean): void;
  /** The WebGL context was lost: the caller should fall back to 2D. */
  onLost(): void;
}

export interface Scene3D {
  /** Render this view. `peeked` = my hole cards are face-up for me. Called on every view change and peek toggle. */
  update(v: View, peeked: boolean): void;
  /** Play a table action (cosmetic) at a seat. */
  emote(seat: number, id: EmoteAnim, text: string, extra?: { target?: number; coin?: 'btc' | 'doge'; toggled?: boolean }): void;
  /** Switch between the overhead view and first person (camera at my character's eyes). */
  setFirstPerson(on: boolean): void;
  /** Swing the camera round to face my own character (true), or back to the previous view (false). */
  setMeView(on: boolean): void;
  /** Animate the camera back to the default seat view after the user orbited. */
  recenter(): void;
  /** The container changed size. */
  resize(): void;
  /** Free GPU resources, listeners and the RAF loop; the container is left empty. */
  dispose(): void;
}

/** Implemented in ./index.ts: `export function mount(container: HTMLElement, opts: Scene3DOptions): Scene3D`.
 *  Throws if WebGL is unavailable (the caller falls back to 2D). */
export type Mount = (container: HTMLElement, opts: Scene3DOptions) => Scene3D;

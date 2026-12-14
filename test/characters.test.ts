import { describe, it, expect } from 'vitest';
import { BASES, HATS, GLASSES, OUTFITS, EXTRAS, WATCHES, avatarSvg, avatarKey, parseAvatar, isAvatar, randomAvatar } from '../src/theme/characters';

describe('character roster', () => {
  it('includes the crew, Pepe variants and Carnivore', () => {
    const ids = BASES.map((b) => b.id);
    for (const id of ['pepe', 'smug', 'feels', 'comfy', 'btc', 'rare', 'brett', 'andy', 'landwolf', 'carnivore']) expect(ids).toContain(id);
    expect(BASES.find((b) => b.id === 'carnivore')!.name).toBe('Carnivore');
  });

  it('every base renders with every accessory and mood', () => {
    for (const b of BASES) {
      for (const mood of ['normal', 'happy', 'sad'] as const) expect(avatarSvg(b.id, mood)).toMatch(/^<svg[\s\S]*<\/svg>$/);
      for (const [slot, list] of [['hat', HATS], ['glasses', GLASSES], ['outfit', OUTFITS], ['extra', EXTRAS], ['watch', WATCHES]] as const) {
        for (const o of list) {
          const key = avatarKey({ base: b.id, hat: '', glasses: '', outfit: '', extra: '', watch: '', [slot]: o.id });
          expect(isAvatar(key)).toBe(true);
          const svg = avatarSvg(key);
          expect(svg).not.toMatch(/NaN|undefined/);
        }
      }
    }
  });

  it('rejects unknown parts and round-trips random looks', () => {
    expect(parseAvatar('carnivore:tophat')).toBeNull();
    expect(parseAvatar('<script>')).toBeNull();
    for (let i = 0; i < 50; i++) { const k = avatarKey(randomAvatar()); expect(parseAvatar(k)).not.toBeNull(); }
  });
});

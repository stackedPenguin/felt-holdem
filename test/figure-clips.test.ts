import { describe, it, expect } from 'vitest';
import { EMOTES } from '../src/game/emotes';
import { CLIP_IDS } from '../src/ui/scene3d/figure';

describe('3D character clips', () => {
  it('every table action and game move has a 3D animation', () => {
    for (const e of EMOTES) expect(CLIP_IDS, e.id).toContain(e.id);
    for (const id of ['bet', 'allin', 'fold', 'check', 'win']) expect(CLIP_IDS).toContain(id);
  });
});

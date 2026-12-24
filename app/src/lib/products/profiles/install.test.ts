import { describe, expect, it } from 'vitest';

import { SOURCE } from '@/test/product-source';
import { SHORTS_DOCUMENT } from '@/test/releases';

import { buildRelease } from './build';
import { openArtifact } from './install';
import { readPackage } from './package';

/** The one door to a package: the bytes are the release's own, and somebody vouches for them. */

async function built(signer: unknown) {
  const answer = await buildRelease(SOURCE, { ...SHORTS_DOCUMENT, signer });
  if (!answer.ok) throw new Error(answer.why);
  return answer;
}

describe('opening an artifact to install it', () => {
  it('opens an unsigned one in a test, and nowhere else', async () => {
    const { release, artifacts } = await built('unsigned');
    const asked = { release, profile: 'portable', bytes: artifacts.portable } as const;
    expect(await openArtifact({ ...asked, ground: 'test' })).toEqual({
      ok: true,
      artifact: { release, profile: 'portable', pack: readPackage(artifacts.portable) },
    });
    expect(await openArtifact({ ...asked, ground: 'customer' })).toEqual({ ok: false, why: 'unsigned' });
  });

  it('opens none that names a key, on any ground, while no signature is checked here', async () => {
    const { release, artifacts } = await built('1f'.repeat(32));
    for (const ground of ['test', 'customer'] as const) {
      expect(await openArtifact({ release, profile: 'portable', bytes: artifacts.portable, ground }), ground).toEqual({ ok: false, why: 'signature-unchecked' });
    }
  });

  it('refuses bytes that are not the build it is told they are', async () => {
    const { release, artifacts } = await built('unsigned');
    const changed = artifacts.portable.with(-2, 0x20);
    for (const bytes of [artifacts.managed, changed, new Uint8Array()]) {
      expect(await openArtifact({ release, profile: 'portable', bytes, ground: 'test' })).toEqual({ ok: false, why: 'artifact' });
    }
  });
});

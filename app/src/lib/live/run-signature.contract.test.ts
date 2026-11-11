import { describe, expect, it } from 'vitest'

import { signRunEvent, verifyRunSignature } from './run-signature'

/**
 * The signature as both sides compute it (ADR-098). The media service signs
 * its run events in Python (`addons/media/uwu_media/reporting.py`); the same
 * three values and the same answer are asserted in its own test
 * (`addons/media/tests/test_reporting.py`), so neither side can drift alone.
 */

const SECRET = 'a-shared-secret-for-the-contract-test'
const TIMESTAMP = 1762887600
const BODY = '{"runId":"7","status":"running"}'
const SIGNATURE = 'v1=54d626ec1485401fbd703b36f8d3d467cc06441647593d0183b525c97bd77d0d'

describe('the run-event signature shared with the media service', () => {
  it('is the same answer on both sides', async () => {
    await expect(signRunEvent(SECRET, TIMESTAMP, BODY)).resolves.toBe(SIGNATURE)
  })

  it('is taken as valid inside the window, and not over another body', async () => {
    const now = TIMESTAMP * 1000 + 2_000
    await expect(verifyRunSignature(SECRET, String(TIMESTAMP), SIGNATURE, BODY, now)).resolves.toBe('valid')
    await expect(verifyRunSignature(SECRET, String(TIMESTAMP), SIGNATURE, `${BODY} `, now)).resolves.toBe('invalid')
  })
})

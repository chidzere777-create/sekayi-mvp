import { describe, expect, it, vi } from 'vitest'
// The pure boundary checks must never open an actual database connection.
vi.mock('@workspace/db', () => ({
  db: {}, riders: { id: {}, name: {}, whatsapp: {}, location: {}, vehicle: {} },
}))
import { normalizeRiderDetails } from '../src/routes/riders'
import { CreateRiderBody, CreateRiderResponse } from '@workspace/api-zod'

const input = {
  name: ' Test Rider ', whatsapp: '077 123 4567', location: ' Test Area ',
  vehicle: ' Motorcycle ', managementToken: 'test-only-credential-12345678901234567890',
}
describe('rider validation and privacy contracts', () => {
  it('canonicalizes national and international variants to the same duplicate key', () => {
    const a = normalizeRiderDetails(input)
    const b = normalizeRiderDetails({ ...input, whatsapp: '+263 77 123 4567' })
    expect(a).toEqual(b)
    expect(a.name).toBe('Test Rider')
    expect(a.whatsapp).toBe('263771234567')
  })
  it.each(['abcdefghij', '000', '+000123456789', '12345678901234567890'])('rejects invalid contacts: %s', (whatsapp) => {
    expect(() => normalizeRiderDetails({ ...input, whatsapp })).toThrow()
  })
  it('rejects whitespace-only fields and oversized requests', () => {
    expect(() => normalizeRiderDetails({ ...input, name: '   ' })).toThrow()
    expect(CreateRiderBody.safeParse({ ...input, vehicle: 'x'.repeat(81) }).success).toBe(false)
    expect(CreateRiderBody.safeParse({ ...input, managementToken: 'short' }).success).toBe(false)
  })
  it('never exposes management credentials or extra database fields', () => {
    const publicRider = CreateRiderResponse.parse({
      ...input, id: 10, managementTokenHash: 'private', createdAt: new Date(),
    })
    expect(Object.keys(publicRider).sort()).toEqual(['id', 'location', 'name', 'vehicle', 'whatsapp'])
  })
})

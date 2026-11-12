import { describe, expect, it } from 'vitest'
import { buildOrderHandoffs, normalizeWhatsapp } from '../src/orderHandoff.js'

describe('order WhatsApp handoffs', () => {
  it.each([
    ['0771234567', '263771234567'],
    ['263771234567', '263771234567'],
    ['+263771234567', '263771234567'],
    ['00263771234567', '263771234567'],
    ['771234567', '263771234567'],
  ])('normalizes Zimbabwe mobile number %s for WhatsApp', (input, expected) => {
    expect(normalizeWhatsapp(input)).toBe(expected)
  })

  it.each(['', '077123', '00263001234567', '263771234567890123', 'abc'])(
    'rejects invalid or missing WhatsApp number %s',
    (input) => {
      expect(normalizeWhatsapp(input)).toBe('')
    },
  )

  it('groups an order by seller and builds reviewable enquiry messages', () => {
    const handoffs = buildOrderHandoffs({
      id: 41,
      items: [
        { sellerId: 3, sellerName: 'Harare Market', sellerWhatsapp: '0771234567', productName: 'Apples', quantity: 2 },
        { sellerId: 3, sellerName: 'Harare Market', sellerWhatsapp: '0771234567', productName: 'Bread', quantity: 1 },
        { sellerId: 8, sellerName: 'Second Shop', sellerWhatsapp: '00263 77 987 6543', productName: 'Mug', quantity: 3 },
      ],
    }, { name: 'Tariro Buyer' })

    expect(handoffs).toHaveLength(2)
    expect(handoffs[0]).toMatchObject({
      sellerId: 3,
      sellerName: 'Harare Market',
      productCount: 2,
      whatsapp: '263771234567',
    })
    expect(handoffs[0].message).toContain('Buyer: Tariro Buyer')
    expect(handoffs[0].message).toContain('Sekayi customer enquiry #41')
    expect(handoffs[0].message).toContain('Apples × 2')
    expect(handoffs[0].message).toContain('Bread × 1')
    expect(handoffs[0].message).toContain('not a confirmed or completed sale')
    expect(new URL(handoffs[0].url).searchParams.get('text')).toBe(handoffs[0].message)
    expect(handoffs[1].whatsapp).toBe('263779876543')
    expect(handoffs[1].message).toContain('Mug × 3')
  })

  it('keeps a saved enquiry handoff when the seller has no valid phone number', () => {
    const [handoff] = buildOrderHandoffs({
      id: 42,
      items: [
        { sellerId: 9, sellerName: 'No Contact Shop', sellerWhatsapp: '', productName: 'Basket', quantity: 1 },
      ],
    }, null)

    expect(handoff).toMatchObject({
      sellerName: 'No Contact Shop',
      whatsapp: '',
      url: '',
    })
    expect(handoff.message).toContain('Sekayi customer enquiry #42')
  })
})

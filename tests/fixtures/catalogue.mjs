// Entirely synthetic records, shared by the DOM and route tests. Never written to a database.
export const photos = ['Zmlyc3Q=', 'c2Vjb25k', 'dGhpcmQ='].map((base64) => `data:image/png;base64,${base64}`)
export const seller = { id: 1, name: 'Fixture Shop', whatsapp: '000', location: 'Fixture Town', product: 'Test goods' }

export function makeProducts() {
  return Array.from({ length: 87 }, (_, i) => ({
    id: i + 1,
    name: `${i < 67 ? 'Camera' : 'Basket'} fixture ${i + 1}`,
    details: 'Fixture Town',
    price: '25.00',
    category: i < 67 ? 'Electronics' : 'Groceries',
    description: 'Synthetic regression fixture',
    location: 'Fixture Town',
    sellerId: 1,
    image: photos[0],
    images: [...photos],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  }))
}

export function lightweight(product) {
  return { ...product, image: '', images: [], imageUrl: `/products/${product.id}/image?v=1`, seller }
}

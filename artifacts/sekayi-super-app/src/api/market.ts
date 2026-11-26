import type { Product } from './demo-types';

export const demoProducts: Product[] = [
  { id: '1', name: 'Handwoven market basket', category: 'Home & living', description: 'A sturdy, locally made basket woven by hand in Mbare. Each piece has its own character.', price: 18, seller: 'Tariro Crafts', art: 'basket' },
  { id: '2', name: 'Everyday cotton shirt', category: 'Fashion', description: 'Soft, breathable cotton shirt made for warm Harare afternoons.', price: 24, seller: 'Moyo Studio', art: 'shirt' },
  { id: '3', name: 'Garden tomato seedlings', category: 'Garden', description: 'Healthy, ready-to-plant seedlings from a small Chitungwiza nursery.', price: 4.5, seller: 'Green Patch Nursery', art: 'seedling' },
  { id: '4', name: 'Ceramic tea set', category: 'Home & living', description: 'A simple two-piece ceramic set, finished in a warm cream glaze.', price: 32, seller: 'Clay & Kin', art: 'ceramic' },
];

export const marketDemo = {
  listProducts: () => demoProducts,
  getProduct: (id: string) => demoProducts.find(product => product.id === id) ?? demoProducts[0],
};

import type { Worker } from './demo-types';

export const workerCategories = ['Electrical', 'Plumbing', 'Building & Construction', 'Carpentry', 'Cleaning', 'Mechanics', 'Gardening', 'Beauty & Personal Care'];
export const demoWorkers: Worker[] = [
  { id: 'tendai-m', name: 'Tendai M.', category: 'Electrical', location: 'Avondale, Harare', skills: ['Wiring', 'Fault finding', 'Lighting'], available: true, initials: 'TM', rate: 'From $15 / visit' },
  { id: 'ruvimbo-p', name: 'Ruvimbo P.', category: 'Plumbing', location: 'Glen Norah, Harare', skills: ['Leaks', 'Pipes', 'Tap fitting'], available: true, initials: 'RP', rate: 'From $12 / visit' },
  { id: 'farai-c', name: 'Farai C.', category: 'Carpentry', location: 'Waterfalls, Harare', skills: ['Furniture repair', 'Cabinetry'], available: false, initials: 'FC', rate: 'Quotes on request' },
  { id: 'nyasha-d', name: 'Nyasha D.', category: 'Cleaning', location: 'Borrowdale, Harare', skills: ['Home cleaning', 'Move-out'], available: true, initials: 'ND', rate: 'From $10 / hour' },
  { id: 'simba-k', name: 'Simba K.', category: 'Mechanics', location: 'Mbare, Harare', skills: ['Servicing', 'Diagnostics'], available: true, initials: 'SK', rate: 'From $20 / job' },
  { id: 'chipo-t', name: 'Chipo T.', category: 'Gardening', location: 'Chitungwiza', skills: ['Lawn care', 'Pruning'], available: true, initials: 'CT', rate: 'From $12 / visit' },
  { id: 'kuda-b', name: 'Kuda B.', category: 'Building & Construction', location: 'Kuwadzana, Harare', skills: ['Tiling', 'Painting', 'Repairs'], available: true, initials: 'KB', rate: 'Quotes on request' },
  { id: 'melissa-n', name: 'Melissa N.', category: 'Beauty & Personal Care', location: 'Eastlea, Harare', skills: ['Braids', 'Natural hair'], available: true, initials: 'MN', rate: 'From $18 / style' },
];

export const sampleQuotes = [
  { id: 'tendai', name: 'Tendai M.', initials: 'TM', service: 'Electrical · Avondale', amount: 25 },
  { id: 'kuda', name: 'Kuda B.', initials: 'KB', service: 'Repairs · Kuwadzana', amount: 30 },
];

export const workersDemo = {
  listWorkers: () => demoWorkers,
  getWorker: (id: string) => demoWorkers.find(worker => worker.id === id) ?? demoWorkers[0],
};

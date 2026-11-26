import type { Job } from './demo-types';

export const demoJobs: Job[] = [
  { id: 'j1', title: 'Customer care assistant', category: 'Customer service', location: 'Harare', employer: 'Mbare Fresh Market (demo)', salary: '$350–$450 / month', type: 'Full time' },
  { id: 'j2', title: 'Junior electrical technician', category: 'Skilled trades', location: 'Bulawayo', employer: 'Brightline Works (demo)', salary: 'Negotiable', type: 'Full time' },
  { id: 'j3', title: 'Shop floor associate', category: 'Retail', location: 'Mutare', employer: 'Eastern Goods (demo)', salary: '$280 / month', type: 'Full time' },
  { id: 'j4', title: 'Delivery rider', category: 'Logistics', location: 'Chitungwiza', employer: 'Kurumidza Local (demo)', salary: '$220–$300 / month', type: 'Contract' },
  { id: 'j5', title: 'Bookkeeping assistant', category: 'Administration', location: 'Gweru', employer: 'Mupfumi Services (demo)', salary: 'Negotiable', type: 'Part time' },
];

export const employmentDemo = {
  listJobs: () => demoJobs,
  getJob: (id: string) => demoJobs.find(job => job.id === id),
};

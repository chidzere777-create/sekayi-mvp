import { ArrowUpRight, MapPin } from 'lucide-react';
import { Link } from 'wouter';
import type { Worker } from '../../api/demo-types';

export function WorkerProfileCard({ worker, index }: { worker: Worker; index: number }) {
  return <Link href={`/workers/services/${worker.id}`} className="worker-card" data-testid={`worker-card-${worker.id}`}><div className={`worker-avatar worker-card-visual avatar-${index % 4}`} aria-hidden="true">{worker.initials}</div><div className="worker-card-main"><div className="worker-card-top"><span className="demo-tag orange-tag">DEMO PROFILE</span><span className={worker.available ? 'availability available' : 'availability'}><i/>{worker.available ? 'Available' : 'Away'}</span></div><h3>{worker.name}</h3><p className="worker-category">{worker.category}</p><span className="worker-location"><MapPin size={14}/>{worker.location}</span><div className="skill-row">{worker.skills.slice(0, 3).map(skill => <span key={skill}>{skill}</span>)}</div><div className="worker-card-foot"><span>{worker.rate}</span><span className="circle-arrow"><ArrowUpRight size={16}/></span></div></div></Link>;
}

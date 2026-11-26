import { useLocation, Link } from 'wouter';
import { ArrowLeft, ShieldCheck, UserRound } from 'lucide-react';
import { workersDemo } from '../../api/workers';
import type { DemoStore } from '../../api/demo-types';
import { ButtonLink, Eyebrow } from '../app-primitives';

const workers = workersDemo.listWorkers();

export function WorkerProfileDetailPage({ store }: { store: DemoStore }) {
  const [location] = useLocation();
  const worker = workersDemo.getWorker(location.split('/').pop() || '');
  const index = workers.indexOf(worker);
  return <><Link href="/workers/services" className="back-link" data-testid="link-worker-directory"><ArrowLeft size={15}/>All services</Link><section className="worker-detail"><div className="worker-detail-main"><div className="worker-profile-heading"><div className={`worker-avatar big-avatar avatar-${index % 4}`}>{worker.initials}</div><div><span className="demo-tag orange-tag">FICTIONAL DEMO PROFILE</span><h1>{worker.name}</h1><p>{worker.category} <span>·</span> {worker.location}</p></div></div><p className="detail-description">{worker.name.split(' ')[0]} offers {worker.category.toLowerCase()} support around {worker.location.split(',')[0]}. Their sample profile gives you a feel for how local skills can be found through SekayiWorkers.</p><h3>Skills & services</h3><div className="skill-row detail-skills">{worker.skills.map(skill => <span key={skill}>{skill}</span>)}</div><div className="provider-facts"><div><span>Availability</span><strong className={worker.available ? 'green' : ''}><i className="availability-dot"/> {worker.available ? 'Available for requests' : 'Currently away'}</strong></div><div><span>Location</span><strong>{worker.location}</strong></div><div><span>Typical rate</span><strong>{worker.rate}</strong></div></div><div className="verification-note"><ShieldCheck size={19}/><span><strong>Demo profile</strong><small>This fictional profile is not identity-verified. No real provider or endorsement is implied.</small></span></div></div><aside className="request-aside"><Eyebrow>TAKE THE NEXT STEP</Eyebrow><h2>Need a hand with something?</h2><p>Send a sample request and explore how a local service journey could work.</p><ButtonLink href="/workers/request">Request this service</ButtonLink><div className="aside-rate"><span>Indicative pricing</span><strong>{worker.rate}</strong><small>Sample only · agree a price directly in a real service.</small></div><button type="button" className="save-wide" data-testid="button-worker-contact" onClick={() => store.notify('Contact is simulated in this demo. No message was sent.')}><UserRound size={16}/>Show contact options</button></aside></section></>;
}

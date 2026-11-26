import { useMemo, useState } from 'react';
import { ArrowUpRight, BriefcaseBusiness, CheckCircle2, MapPin, UsersRound, Wrench } from 'lucide-react';
import { Link } from 'wouter';
import { workersDemo } from '../../api/workers';
import { ButtonLink, Empty, Eyebrow } from '../app-primitives';
import { WorkerCategoryRow } from './WorkerCategoryRow';
import { WorkerProfileCard } from './WorkerProfileCard';
import { WorkerSearchFilters } from './WorkerSearchFilters';

const workers = workersDemo.listWorkers();

export function WorkerDirectoryPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All services');
  const [location, setLocation] = useState('All Harare');
  const filtered = useMemo(() => workers.filter(worker =>
    (category === 'All services' || category === worker.category) &&
    (location === 'All Harare' || worker.location.toLowerCase().includes(location.toLowerCase())) &&
    `${worker.name} ${worker.category} ${worker.location} ${worker.skills.join(' ')}`.toLowerCase().includes(search.toLowerCase())
  ), [category, location, search]);
  const reset = () => { setSearch(''); setCategory('All services'); setLocation('All Harare'); };

  return <>
    <div className="workers-hero"><div className="workers-hero-copy"><Eyebrow color="orange-intro">SEKAYIWORKERS · SERVICES</Eyebrow><h1>Find skilled people.<br/><em>Get work done.</em></h1><p>Good work starts with the right person. Meet local service providers around Harare.</p><div className="workers-hero-actions"><ButtonLink href="/workers/request">Request a service</ButtonLink><ButtonLink href="/workers/register" secondary>Offer your skills</ButtonLink></div><small>Browse freely · All profiles shown are fictional demos</small></div><div className="workers-hero-art"><div className="worker-halo"/><div className="hero-portrait"><div className="portrait-head"/><div className="portrait-body"/><span className="portrait-tool"><Wrench size={26}/></span></div><div className="hero-note note-top"><CheckCircle2 size={16}/>Local skills, nearby</div><div className="hero-note note-bottom"><MapPin size={15}/>Harare & beyond</div></div></div>
    <div className="worker-switch"><div><Eyebrow>ONE WORKERS MODULE</Eyebrow><h2>What brings you here?</h2></div><Link href="/employment" className="employment-switch" data-testid="link-worker-employment"><span className="switch-icon"><BriefcaseBusiness size={20}/></span><span><small>LOOKING FOR A ROLE?</small><strong>Explore employment</strong></span><ArrowUpRight size={17}/></Link></div>
    <section className="service-categories"><div className="section-heading tight"><div><Eyebrow>START WITH A SKILL</Eyebrow><h2>Services around you</h2></div><span className="section-aside">Eight local trades & services</span></div><WorkerCategoryRow selected={category} onSelect={value => { setCategory(value); document.getElementById('worker-results')?.scrollIntoView({ behavior: 'smooth' }); }}/></section>
    <section className="worker-results" id="worker-results"><div className="catalog-heading"><div><Eyebrow>DEMO PROVIDERS · HARARE</Eyebrow><h2>{category === 'All services' ? 'People ready to help' : category} <span>({filtered.length})</span></h2></div><Link href="/workers/dashboard" className="text-link" data-testid="link-worker-dashboard">Provider dashboard <ArrowUpRight size={15}/></Link></div><WorkerSearchFilters search={search} location={location} onSearchChange={setSearch} onLocationChange={setLocation} onReset={reset}/>{filtered.length ? <div className="worker-grid">{filtered.map((worker, index) => <WorkerProfileCard key={worker.id} worker={worker} index={index}/>)}</div> : <Empty title="No providers found" copy="Try a different search, location or service category." onReset={reset}/>}</section>
    <section className="join-workers"><span className="join-icon"><UsersRound size={22}/></span><div><Eyebrow>YOUR SKILL HAS A PLACE HERE</Eyebrow><h2>Ready to get discovered?</h2><p>Create a demonstration provider profile and see how your work could show up on Sekayi.</p></div><ButtonLink href="/workers/register">Create a provider profile</ButtonLink></section>
  </>;
}

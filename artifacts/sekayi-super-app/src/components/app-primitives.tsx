import type { FormEvent, ReactNode } from 'react';
import { Link } from 'wouter';
import { ArrowRight, CheckCircle2, Search } from 'lucide-react';

export function Eyebrow({ children, color = '' }: { children: ReactNode; color?: string }) {
  return <span className={`eyebrow ${color}`}>{children}</span>;
}

export function ButtonLink({ href, children, secondary = false, className = '' }: { href: string; children: ReactNode; secondary?: boolean; className?: string }) {
  return <Link href={href} className={`button ${secondary ? 'button-quiet' : ''} ${className}`}>{children}<ArrowRight size={16}/></Link>;
}

export function PageIntro({ kicker, title, detail, color = '' }: { kicker: string; title: ReactNode; detail: string; color?: string }) {
  return <div className={`page-intro ${color}`}><Eyebrow>{kicker}</Eyebrow><h1>{title}</h1><p>{detail}</p></div>;
}

export function Field({ label, placeholder, type = 'text', name, id, required = false, minLength }: { label: string; placeholder: string; type?: string; name?: string; id?: string; required?: boolean; minLength?: number }) {
  return <label className="form-field"><span>{label}</span><input id={id} name={name} type={type} placeholder={placeholder} required={required} minLength={minLength}/></label>;
}

export function FormPanel({ title, intro, children, submit, onSubmit }: { title: string; intro: string; children: ReactNode; submit: string; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  return <form className="form-panel" onSubmit={onSubmit}><div className="form-panel-heading"><div><Eyebrow>DEMONSTRATION FORM</Eyebrow><h2>{title}</h2><p>{intro}</p></div><span className="form-panel-icon"><CheckCircle2 size={21}/></span></div>{children}<button className="button form-submit">{submit}<ArrowRight size={16}/></button></form>;
}

export function Empty({ title, copy, onReset }: { title: string; copy: string; onReset: () => void }) {
  return <div className="empty-state"><span><Search size={21}/></span><h3>{title}</h3><p>{copy}</p><button type="button" onClick={onReset} data-testid="button-empty-reset">Show everything <ArrowRight size={15}/></button></div>;
}

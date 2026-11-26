import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowUpRight, BriefcaseBusiness, CheckCircle2, Home, ShoppingBag, UserRound, Wrench } from 'lucide-react';
import type { DemoUser } from '../api/demo-types';

export type SekayiStoreShell = {
  user: DemoUser | null;
  notice: string;
};

export function SekayiBrand({ compact = false }: { compact?: boolean }) {
  return <Link href="/" className={`brand${compact ? ' compact' : ''}`} data-testid="link-home"><img className="brand-logo" src={`${import.meta.env.BASE_URL}sekayi-logo.png`} alt="Sekayi"/>{!compact && <small className="brand-tagline">Simple • Local • Trusted</small>}</Link>;
}

export function SekayiHeader({ store }: { store: SekayiStoreShell }) {
  const [loc] = useLocation();
  return <header className={`topbar${loc === '/' ? ' home-header' : ''}`}><div className="nav-inner"><span className="header-balance" aria-hidden="true"/><SekayiBrand/><nav className="main-nav" aria-label="Main navigation"><Link data-testid="header-home" className={loc === '/' ? 'active market-link' : 'market-link'} href="/">Home</Link><Link data-testid="header-market" className={loc.startsWith('/market') ? 'active market-link' : 'market-link'} href="/market">Market</Link><Link data-testid="header-workers" className={loc.startsWith('/workers') ? 'active worker-link' : 'worker-link'} href="/workers/services">Workers</Link><Link data-testid="header-employment" className={loc.startsWith('/employment') ? 'active worker-link' : 'worker-link'} href="/employment">Employment</Link></nav><div className="nav-actions"><Link data-testid="header-account" className="account-link" aria-label={store.user ? `Open ${store.user.name}'s account` : 'Sign in to Sekayi'} href={store.user ? '/account' : '/login'}><UserRound size={17}/><span>{store.user ? store.user.name.split(' ')[0] : 'My account'}</span></Link><Link data-testid="header-join" className="join-button" href={store.user ? '/account' : '/register'}>{store.user ? 'Account' : 'Join Sekayi'}<ArrowUpRight size={15}/></Link></div></div></header>;
}

export function SekayiLayout({ store, children }: { store: SekayiStoreShell; children: ReactNode }) {
  const [loc] = useLocation();
  return <><SekayiHeader store={store}/><main className={`main-shell${loc === '/' ? ' home-shell' : ''}`}>{children}</main><footer className="footer"><div className="footer-inner"><SekayiBrand compact/><span>One platform. One account. More ways to move forward.</span><small>Independent demonstration · Not a live marketplace</small></div></footer><nav className="mobile-dock" aria-label="Quick navigation"><Link className={loc === '/' ? 'active' : ''} href="/" data-testid="nav-home"><Home/><span>Home</span></Link><Link className={loc.startsWith('/market') ? 'active market-active' : ''} href="/market" data-testid="nav-market"><ShoppingBag/><span>Market</span></Link><Link className={loc.startsWith('/workers') ? 'active worker-active' : ''} href="/workers/services" data-testid="nav-workers"><Wrench/><span>Workers</span></Link><Link className={loc.startsWith('/employment') ? 'active worker-active' : ''} href="/employment" data-testid="nav-employment"><BriefcaseBusiness/><span>Work</span></Link><Link className={loc === '/account' ? 'active' : ''} href={store.user ? '/account' : '/login'} data-testid="nav-account"><UserRound/><span>Account</span></Link></nav>{store.notice && <div className="toast-message" role="status"><CheckCircle2 size={18}/>{store.notice}</div>}</>;
}

'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {ChevronRight, FlaskConical, History, LayoutGrid, LifeBuoy, Map, Plus, ShieldCheck, UserRound} from 'lucide-react';
import {DISCLAIMER} from '../types/domain';
import {useWorkspace} from './workspace-provider';
import {Brand} from './brand';
import {humanise, initials} from './domain-format';
import {Button} from './ui/button';
import './workspace.css';

export type WorkspaceView = 'dashboard' | 'intake' | 'map' | 'history' | 'trust' | 'profile';

const navigation = [
  {view: 'dashboard', label: 'Incident feed', short: 'Feed', Icon: LayoutGrid},
  {view: 'map', label: 'Verified map', short: 'Map', Icon: Map},
  {view: 'history', label: 'Resolved history', short: 'History', Icon: History},
  {view: 'trust', label: 'Trust & transparency', short: 'Trust', Icon: ShieldCheck},
  {view: 'profile', label: 'Profile & access', short: 'Profile', Icon: UserRound},
] as const;

export function WorkspaceShell({children, demoView, onDemoNavigate}: {
  children: React.ReactNode;
  demoView?: WorkspaceView;
  onDemoNavigate?: (view: WorkspaceView) => void;
}) {
  const {profile, demo} = useWorkspace();
  const pathname = usePathname();
  const active = demoView ?? (pathname.split('/')[1] || 'dashboard');
  const currentLabel = navigation.find(item => item.view === active)?.label ?? humanise(active);

  function navItem(item: typeof navigation[number], mobile = false) {
    const {view, label, short, Icon} = item;
    const attrs = {
      className: [mobile ? '' : 'side-link', active === view ? 'active' : ''].join(' ').trim(),
      'aria-label': label,
      'aria-current': active === view ? 'page' as const : undefined,
      title: label,
    };
    const content = <><Icon aria-hidden="true"/><span>{mobile ? short : label}</span></>;
    return demo ? <button key={view} type="button" {...attrs} onClick={() => onDemoNavigate?.(view)}>{content}</button> :
      <Link key={view} {...attrs} href={'/' + view}>{content}</Link>;
  }

  function createButton(mobile = false) {
    const attrs = {className: mobile ? 'new-report' : 'nav-create', 'aria-label': 'Submit a report'};
    const content = <><Plus aria-hidden="true"/>{!mobile && <span>Submit a report</span>}</>;
    return demo ? <Button {...attrs} onClick={() => onDemoNavigate?.('intake')}>{content}</Button> :
      <Button {...attrs} asChild><Link href="/intake">{content}</Link></Button>;
  }

  return <>
    <a className="skip-link" href="#workspace-content">Skip to workspace</a>
    <div className="app-shell">
      <aside className="side-nav">
        {demo ? <button className="brand-home" aria-label="Sahay home" onClick={() => onDemoNavigate?.('dashboard')}><Brand/></button> :
          <Link href="/dashboard" aria-label="Sahay home"><Brand/></Link>}
        <nav aria-label="Workspace navigation">{navigation.slice(0, 4).map(item => navItem(item))}</nav>
        {createButton()}
        <div className="nav-bottom">
          {navItem(navigation[4])}
          <div className="side-session"><div className="avatar">{initials(profile.displayName)}</div>
            <div><strong>{profile.displayName}</strong><small>{humanise(profile.role)}</small></div>
          </div>
        </div>
      </aside>
      <div className="app-stage">
        <header className="utility-bar">
          <div className="breadcrumb"><LifeBuoy aria-hidden="true"/><span>Control room</span><ChevronRight aria-hidden="true"/><strong>{currentLabel}</strong></div>
          <div className="mobile-brand"><Brand/></div>
          <div className="utility-actions">
            {demo ? <span className="demo-pill"><FlaskConical aria-hidden="true"/>Synthetic demo</span> : <span className="connection-pill">Private workspace</span>}
            <Button asChild variant="ghost" size="sm"><Link href={demo ? '/setup' : '/trust'}>{demo ? 'Connect workspace' : 'About this prototype'}<ChevronRight aria-hidden="true"/></Link></Button>
          </div>
        </header>
        <div className="safety-banner"><ShieldCheck aria-hidden="true"/>
          <span>Decision-support prototype · No emergency service or dispatch{demo && ' · Synthetic reports only'}</span>
        </div>
        <main className="workspace-main" id="workspace-content" tabIndex={-1}>{children}<p className="disclaimer">{DISCLAIMER}</p></main>
      </div>
    </div>
    <nav className="mobile-bottom" aria-label="Mobile workspace navigation">
      {navItem(navigation[0], true)}{navItem(navigation[1], true)}{createButton(true)}
      {navigation.slice(2).map(item => navItem(item, true))}
    </nav>
  </>;
}

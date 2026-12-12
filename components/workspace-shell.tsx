'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {FlaskConical, History, LayoutGrid, Map, Plus, ShieldCheck, UserRound} from 'lucide-react';
import {DISCLAIMER} from '../types/domain';
import {useWorkspace} from './workspace-provider';
import {Brand} from './brand';
import {initials} from './domain-format';
import {Button} from './ui/button';
import './workspace.css';

export type WorkspaceView = 'dashboard' | 'intake' | 'map' | 'history' | 'trust' | 'profile' | 'system';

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
    <div className="app-shell dispatch-shell" data-feed={active === 'dashboard'}>
      <header className="field-nav"><div className="field-nav-inner">
        {demo ? <button className="brand-home" aria-label="Sahay home" onClick={() => onDemoNavigate?.('dashboard')}><Brand/></button> :
          <Link href="/dashboard" aria-label="Sahay home"><Brand/></Link>}
        <nav aria-label="Workspace navigation">{navigation.slice(0, 4).map(item => navItem(item))}</nav>
        <div className="field-account">
          <Link className="audience-link" href={demo?'/demo?view=rescue':'/rescue'}>Rescue tasks</Link>
          <Link className="audience-link" href={demo?'/demo?view=citizen':'/citizen'}>Citizen dashboard</Link>
          {demo ? <Link href="/setup" className="workspace-mode"><FlaskConical aria-hidden="true"/>Synthetic demo</Link> :
            <Link href="/trust" className="workspace-mode"><ShieldCheck aria-hidden="true"/>Private workspace</Link>}
          {demo ? <button type="button" className="profile-disc" aria-label="Profile & access" onClick={() => onDemoNavigate?.('profile')}>{initials(profile.displayName)}</button> :
            <Link className="profile-disc" href="/profile" aria-label="Profile & access">{initials(profile.displayName)}</Link>}
          {active !== 'dashboard' && createButton()}
        </div>
      </div></header>
      <div className="field-safety"><ShieldCheck aria-hidden="true"/>Decision-support prototype · No emergency service or dispatch</div>
      <main className="workspace-main" id="workspace-content" tabIndex={-1}>{children}<p className="disclaimer">{DISCLAIMER}</p></main>
    </div>
    <nav className="mobile-bottom" aria-label="Mobile workspace navigation">
      {navItem(navigation[0], true)}{navItem(navigation[1], true)}{createButton(true)}
      {navigation.slice(2).map(item => navItem(item, true))}
    </nav>
  </>;
}

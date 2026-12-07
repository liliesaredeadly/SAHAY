'use client';

import {useState} from 'react';
import type {Incident, Profile} from '../types/domain';
import {WorkspaceProvider} from './workspace-provider';
import {WorkspaceShell, type WorkspaceView} from './workspace-shell';
import {Dashboard} from './dashboard';
import {Intake} from './intake';
import {ResolvedHistory} from './history';
import {MapPage} from './map-page';
import {TrustPage} from './trust-page';
import {ProfilePage} from './profile-page';

export function DemoWorkspace({profile, incidents}: {profile: Profile; incidents: Incident[]}) {
  const [view, setView] = useState<WorkspaceView>('dashboard');
  const [intakeMode, setIntakeMode] = useState<'text' | 'media'>('text');

  function navigate(next: WorkspaceView, mode: 'text' | 'media' = 'text') {
    setIntakeMode(mode);
    setView(next);
    window.scrollTo(0, 0);
  }

  return <WorkspaceProvider profile={profile} demo initialIncidents={incidents}>
    <WorkspaceShell demoView={view} onDemoNavigate={navigate}>
      {view === 'dashboard' && <Dashboard onIntake={mode => navigate('intake', mode)}/>}
      {view === 'intake' && <Intake key={intakeMode} initialMode={intakeMode} onComplete={() => navigate('dashboard')}/>}
      {view === 'history' && <ResolvedHistory/>}
      {view === 'map' && <MapPage/>}
      {view === 'trust' && <TrustPage/>}
      {view === 'profile' && <ProfilePage/>}
    </WorkspaceShell>
  </WorkspaceProvider>;
}

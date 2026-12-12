'use client';

import {useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import type {Incident, Profile, ReportReceipt} from '../types/domain';
import {WorkspaceProvider, useWorkspace} from './workspace-provider';
import {CitizenDashboard, CitizenShell} from './citizen-workspace';
import {WorkspaceShell, type WorkspaceView} from './workspace-shell';
import {Dashboard} from './dashboard';
import {Intake} from './intake';
import {ResolvedHistory} from './history';
import {MapPage} from './map-page';
import {TrustPage} from './trust-page';
import {ProfilePage} from './profile-page';
import {SystemStatus} from './system-status';
import {RescueTasks} from './rescue-tracking';
import {seedDemoRescueTracking} from './rescue-tracking-data';

export function DemoWorkspace({profile, incidents}: {profile: Profile; incidents: Incident[]}) {
  return <WorkspaceProvider profile={profile} demo initialIncidents={incidents}><DemoViews/></WorkspaceProvider>;
}

function DemoViews() {
  const params = useSearchParams();
  const router = useRouter();
  const {incidents} = useWorkspace();
  const [ownReports, setOwnReports] = useState<Set<string>>(() => new Set());
  const [view, setView] = useState<WorkspaceView>('dashboard');
  const [intakeMode, setIntakeMode] = useState<'text' | 'media'>('text');

  function navigate(next: WorkspaceView, mode: 'text' | 'media' = 'text') {
    if (params.get('view') === 'system') router.replace('/demo',{scroll:false});
    setIntakeMode(mode);
    setView(next);
    window.scrollTo(0, 0);
  }

  if (params.get('view') === 'rescue' || params.get('view') === 'tracking') return <DemoRescueTracking/>;

  if (params.get('view') === 'citizen') {
    const mode = params.get('mode');
    if (mode === 'text' || mode === 'media') {
      return <CitizenShell reporting><Intake key={mode} citizen initialMode={mode}
        onDemoSubmitted={ids => setOwnReports(previous => new Set([...previous, ...ids]))}/></CitizenShell>;
    }
    const receipts: ReportReceipt[] = incidents.flatMap(incident => incident.reports
      .filter(report => ownReports.has(report.id))
      .map(report => ({
        id: report.id, submitted_at: report.createdAt, message: report.originalText.slice(0,280),
        place: report.reportedLocation, attachment_count: report.media.filter(media => media.status !== 'rejected').length,
        review_status: incident.status === 'resolved' ? 'resolved' as const :
          incident.verificationStatus === 'confirmed' ? 'reviewed' as const :
          incident.verificationStatus === 'rejected' ? 'rejected' as const : 'received' as const,
      }))).sort((a,b) => b.submitted_at.localeCompare(a.submitted_at));
    return <CitizenShell><CitizenDashboard receipts={receipts}/></CitizenShell>;
  }
  if (params.get('view') === 'system') return <WorkspaceShell demoView="system" onDemoNavigate={navigate}><SystemStatus/></WorkspaceShell>;
  return <WorkspaceShell demoView={view} onDemoNavigate={navigate}>
      {view === 'dashboard' && <Dashboard onIntake={mode => navigate('intake', mode)}/>}
      {view === 'intake' && <Intake key={intakeMode} initialMode={intakeMode} onComplete={() => navigate('dashboard')}/>}
      {view === 'history' && <ResolvedHistory/>}
      {view === 'map' && <MapPage/>}
      {view === 'trust' && <TrustPage/>}
      {view === 'profile' && <ProfilePage/>}
    </WorkspaceShell>;
}

function DemoRescueTracking() {
  useState(()=>seedDemoRescueTracking('demo-rescue-training',{
    responderId:'demo-responder',teamName:'Training River Team',title:'Synthetic rescue at the school',
    destination:{label:'Training school, Kolkata',latitude:22.594,longitude:88.365},
  }));
  return <CitizenShell>
    <section className="citizen-intro"><h1>Live rescue tracking demo</h1>
      <p>Tracking buttons use fictional positions. Try both sides below.</p>
    </section>
    <section aria-label="Victim demo">
      <CitizenDashboard receipts={[{id:'demo-rescue-training',submitted_at:'2026-12-11T08:00:00Z',
        message:'Synthetic rescue at the school',place:'Training school, Kolkata',attachment_count:0,review_status:'reviewed'}]}/>
    </section>
    <section aria-label="Responder demo"><RescueTasks ownerId="demo-responder" demo/></section>
  </CitizenShell>;
}

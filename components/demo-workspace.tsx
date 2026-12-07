'use client';
import{useState}from'react';
import type{Incident,Profile}from'../types/domain';
import{WorkspaceProvider}from'./workspace-provider';
import{WorkspaceShell,type WorkspaceView}from'./workspace-shell';
import{Dashboard}from'./dashboard';
import{Intake}from'./intake';
import{ResolvedHistory}from'./history';
import{MapPage}from'./map-page';
import{TrustPage}from'./trust-page';
import{ProfilePage}from'./profile-page';
export function DemoWorkspace({profile,incidents}:{profile:Profile;incidents:Incident[]}){const[view,setView]=useState<WorkspaceView>('dashboard');return <WorkspaceProvider profile={profile} demo initialIncidents={incidents}><WorkspaceShell demoView={view} onDemoNavigate={setView}>{view==='dashboard'?<Dashboard onIntake={()=>setView('intake')}/>:view==='intake'?<Intake onComplete={()=>setView('dashboard')}/>:view==='history'?<ResolvedHistory/>:view==='map'?<MapPage/>:view==='trust'?<TrustPage/>:<ProfilePage/>}</WorkspaceShell></WorkspaceProvider>;}

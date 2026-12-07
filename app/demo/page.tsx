import{demoIncidents,demoProfile}from'../../lib/demo';
import{DemoWorkspace}from'../../components/demo-workspace';
export const metadata={title:'Synthetic workflow demo'};
export const dynamic='force-dynamic';
export default function Page(){return <DemoWorkspace profile={demoProfile} incidents={demoIncidents}/>;}

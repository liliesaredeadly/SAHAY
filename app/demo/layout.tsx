import {DemoWorkspace} from '../../components/demo-workspace';
import {demoIncidents, demoProfile} from '../../lib/demo';

export const dynamic = 'force-dynamic';

// Both demo views share one tab's synthetic reports, review state and media URLs.
export default function DemoLayout({children}: {children: React.ReactNode}) {
  return <><DemoWorkspace profile={demoProfile} incidents={demoIncidents}/>{children}</>;
}

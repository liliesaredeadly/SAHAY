import {CitizenShell} from '../../../components/citizen-workspace';
import {Intake} from '../../../components/intake';

export const metadata = {title: 'Report an incident'};

export default async function Page({searchParams}: {searchParams: Promise<{mode?: string}>}) {
  const mode = (await searchParams).mode === 'media' ? 'media' : 'text';
  return <CitizenShell reporting><Intake citizen initialMode={mode} key={mode}/></CitizenShell>;
}

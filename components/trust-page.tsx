'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ShieldCheck} from 'lucide-react';
import {canReview} from '../types/domain';
import type {EvaluationRecord,MetricKey} from '../domains/intelligence/evaluation';
import {useWorkspace} from './workspace-provider';
import {request,errorMessage} from '../hooks/api';
import {Card} from './ui/card';
import {Button} from './ui/button';

const measures: Record<MetricKey,[string,string]> = {
  priorityAgreement:['Priority agreement','Matches on the four feed tiers, using the most urgent incident or open need. S0, S1, U0 and U1 count as Critical.'],
  falseEscalationRate:['False escalation rate','Share of labelled High, Medium or Low cases placed in the Critical tier.'],
  criticalMissRate:['Critical miss rate','Share of labelled Critical cases placed in a lower tier or left unassessed.'],
  immediateDangerMissRate:['Immediate-priority miss rate','Share of labelled S0 or U0 cases downgraded below immediate priority or left unassessed. An S0 to S1 downgrade counts as a miss here.'],
  extractionAccuracy:['Extraction field agreement','Exact label agreement for location, headcount and injury wording, including matches where both are Unknown. This is not a validated real-world accuracy measure.'],
  nonNullFactRecall:['Reported-fact recall','Share of labelled location, headcount and injury facts extracted correctly. Unknown label matches do not increase this measure.'],
  classificationAccuracy:['Classification accuracy','Cases matching both the labelled disaster and the full set of need domains.'],
  urgencyAccuracy:['Urgency accuracy','Cases matching overall severity and every labelled per-need urgency.'],
  verificationRate:['Manual review flag rate','Cases flagged by the pipeline for human verification.'],
  duplicatePrecision:['Duplicate precision','Proposed links that match labelled pairs.'],
  duplicateRecall:['Duplicate recall','Labelled links suggested for review.'],
  unsupportedClaimRate:['Unsupported claim rate','Asserted location, headcount and injury values that disagree with the development labels.'],
  processingP50Ms:['Median analysis time','Median elapsed time per case, including the model request and local assessment.'],
  processingP95Ms:['95th percentile analysis time','Time covering 95% of evaluated cases. The timer starts when analysis begins.'],
};

export function TrustPage() {
  const {demo,profile} = useWorkspace(), [data,setData] = useState<EvaluationRecord|null>(null), [error,setError] = useState<string|null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void request<EvaluationRecord>('/api/trust',{signal:controller.signal}).then(setData).catch(cause=>{if(!controller.signal.aborted)setError(errorMessage(cause));});
    return () => controller.abort();
  },[]);
  const title = error || data?.status === 'unavailable' ? 'Evaluation unavailable' : data?.status === 'evaluated' ? 'Recorded evaluation' : data ? 'Not evaluated yet.' : 'Loading evaluation…';
  return <>
    <div className="page-heading"><div><h1>Trust and evaluation</h1><p>Model and triage-policy performance against labelled source reports.</p></div>
      {canReview(profile.role) && <Button asChild variant="outline" size="sm"><Link href={demo ? '/demo?view=system' : '/system'}>System status</Link></Button>}
    </div>
    <Card className="trust-intro"><ShieldCheck aria-hidden="true"/><div><h2>{title}</h2><p>{data?.note}</p>
      {demo && data?.status === 'evaluated' && <p>This benchmark was run separately from the simulated reports in this browser session.</p>}
      {data?.dataset && <><p>{data.dataset.name} · Version {data.dataset.version} · {data.dataset.samples} labelled cases</p><p>{data.dataset.provenance}</p>
        <p>{[data.provider,data.model,data.runAt].filter(Boolean).join(' · ')}</p>
        {data.measurementVersion && <p>Measurement method · {data.measurementVersion}</p>}
        {data.versions && <details><summary>Assessment versions</summary><ul>{Object.values(data.versions).map(version=><li key={version}>{version}</li>)}</ul></details>}</>}
    </div></Card>
    {error && <p className="error-notice" role="alert">{error}</p>}
    <div className="trust-grid">{(Object.keys(measures) as MetricKey[]).map(key=>{
      const [heading,description]=measures[key], value=data?.metrics[key], count=data?.denominators?.[key];
      const duration = key === 'processingP50Ms' || key === 'processingP95Ms';
      const formatted = value == null ? 'Not measured' : duration ? `${Math.round(value).toLocaleString()} ms` : `${(value*100).toFixed(1)}%`;
      return <Card className="trust-metric" key={key}><strong>{formatted}</strong><h3>{heading}</h3><p>{description}</p>{count != null && <small>Denominator · {count}</small>}</Card>;
    })}</div>
  </>;
}

'use client';
import {Activity,ChartNoAxesCombined,CheckCheck,ChevronDown,Files,Flame,HandHeart,ShieldQuestion} from 'lucide-react';
import {DISASTERS,NEED_DOMAINS,type Incident} from '../types/domain';
import {deriveDemoStats,type OperationalStats} from '../hooks/operational-stats';
import {humanise,needNames,severityNames} from './domain-format';
import styles from './operational-overview.module.css';

const numberFormat=new Intl.NumberFormat('en-US');
const validCount=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const countText=(value:unknown)=>validCount(value)?numberFormat.format(value):'—';

function Distribution({title,description,listName,unit,categories,data,loading,colour}:{title:string;description:string;listName:string;unit:string;categories:Array<{key:string;label:string}>;data:Record<string,number>|undefined;loading:boolean;colour:string}){
 const max=data?Math.max(1,...Object.values(data).filter(validCount)):1;
 return <section className={`${styles.chart} ${colour}`} aria-label={title}>
  <h3>{title}</h3><p className={styles.chartCaption}>{description}</p>
  {data?<ul className={styles.rows} aria-label={listName}>{categories.map(category=>{
   // The RPC omits categories with zero records; a missing RPC is handled above.
   const raw=data[category.key],value=raw===undefined?0:validCount(raw)?raw:undefined;
   return <li className={`${styles.row} ${category.key==='unknown'?styles.unknown:''}`} key={category.key}>
    <span className={styles.rowLabel}>{category.label}</span><strong className={styles.rowCount}>{countText(value)}<span className="sr-only"> {unit}</span></strong>
    <div className={styles.track} aria-hidden="true">{value!==undefined&&<span className={styles.fill} style={{width:`${Math.min(100,value/max*100)}%`}}/>}</div>
   </li>;
  })}</ul>:<p className={styles.unavailable}>{loading?'Loading global statistics…':'Statistics unavailable'}</p>}
 </section>;
}

export function OperationalOverview({stats,incidents,demo,loading}:{stats:OperationalStats|null;incidents:Incident[];demo:boolean;loading:boolean}){
 const data=loading?null:demo?deriveDemoStats(incidents):stats;
 const metrics=[
  {label:'Reports received',value:data?.totalReported,Icon:Files,colour:''},
  {label:'Active incidents',value:data?.active,Icon:Activity,colour:''},
  {label:'Critical incidents',value:data?.critical,Icon:Flame,colour:'red'},
  {label:'Need verification',value:data?.awaitingVerification,Icon:ShieldQuestion,colour:'amber'},
  {label:'Awaiting assistance',value:data?.openNeeds,Icon:HandHeart,colour:'amber'},
  {label:'Resolved incidents',value:data?.resolved,Icon:CheckCheck,colour:'green'},
 ];
 return <>
  <section className={`stats-row ${styles.metricGrid}`} aria-label="Dashboard metrics" aria-busy={loading}>
   {metrics.map(metric=><div role="group" aria-label={metric.label} className={`stat-card ${styles.metric}`} key={metric.label}>
    <div className={`stat-icon ${metric.colour}`}><metric.Icon aria-hidden="true"/></div><div><strong>{countText(metric.value)}</strong><span>{metric.label}</span></div>
   </div>)}
  </section>
  <details className={styles.overview}>
   <summary className={styles.summary}><ChartNoAxesCombined aria-hidden="true"/><span>Operational overview</span><span className={styles.summaryHint}>Priority, disaster and humanitarian need distributions</span><ChevronDown className={styles.chevron} aria-hidden="true"/></summary>
   <div className={styles.content}>
    <p className={styles.scope}><strong>{demo?'Synthetic · All browser-session scenarios':'Global database statistics · All records you can access'}</strong><span>Reports count preserved sources. Awaiting assistance counts unresolved needs in active incidents.</span></p>
    <p className={styles.explanation}>{demo?'These distributions are derived from every synthetic scenario in this browser session. They do not describe real incidents.':'These distributions use access-scoped database totals, including records beyond the loaded feed page.'} Each bar shows a count, scaled within its own distribution. Unknown severity stays unassessed.</p>
    <div className={styles.distributions}>
     <Distribution title="Incident priority" description="Overall severity S0–S4. Per-need urgency remains independent." listName="Incident priority distribution" unit="incidents" categories={[...Object.entries(severityNames).map(([key,label])=>({key,label:`${key} · ${label}`})),{key:'unknown',label:'Unassessed'}]} data={data?.severity} loading={loading} colour={styles.severity}/>
     <Distribution title="Disaster domain" description="All canonical incidents, including resolved history." listName="Disaster domain distribution" unit="incidents" categories={[...DISASTERS.map(key=>({key,label:humanise(key)})),{key:'unknown',label:'Unknown domain'}]} data={data?.disasters} loading={loading} colour={styles.disaster}/>
     <Distribution title="Humanitarian need domains" description="All recorded needs, including needs already resolved." listName="Humanitarian need distribution" unit="needs" categories={NEED_DOMAINS.map(key=>({key,label:needNames[key]}))} data={data?.needs} loading={loading} colour={styles.needs}/>
    </div>
   </div>
  </details>
 </>;
}

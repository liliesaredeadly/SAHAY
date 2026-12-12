// Bounded process-local aggregates. No path, message, identity or payload is accepted.
export function createRequestMetrics(clock=()=>new Date()) {
  const since=clock().toISOString();
  const bounds=[25,50,100,250,500,1000,2500,5000,10000,30000,60000];
  const histogram=bounds.map(()=>0);
  let requests=0,failures=0,serverFailures=0,authenticationFailures=0,maxMillis=0;
  return {
    record(status:number,millis:number) {
      if(!Number.isInteger(status)||status<100||status>599||!Number.isFinite(millis)||millis<0)return;
      maxMillis=Math.max(maxMillis,Math.ceil(millis));
      requests++;if(status>=400)failures++;if(status>=500)serverFailures++;if(status===401)authenticationFailures++;
      const index=bounds.findIndex(bound=>millis<=bound);histogram[index<0?histogram.length-1:index]++;
    },
    snapshot() {
      let observed=0,p95Millis:number|null=null;
      for(let i=0;i<bounds.length;i++){observed+=histogram[i];if(requests&&observed>=Math.ceil(requests*.95)){p95Millis=i===bounds.length-1?Math.max(bounds[i],maxMillis):bounds[i];break;}}
      return {since,observedAt:clock().toISOString(),requests,failures,serverFailures,authenticationFailures,
        errorRate:requests?failures/requests:null,p95Millis,scope:'Instrumented API handlers in this web process; excludes direct Supabase Auth and uninstrumented routes.'};
    },
  };
}
const processState=globalThis as typeof globalThis&{sahayRequestMetrics?:ReturnType<typeof createRequestMetrics>};
export const requestMetrics=processState.sahayRequestMetrics??=createRequestMetrics();

import {expect,it} from 'vitest';
import {createRequestMetrics} from '../lib/operations/metrics';
it('keeps bounded aggregate failure/latency telemetry without requests or identities',()=>{
  const metrics=createRequestMetrics(()=>new Date('2026-12-12T01:00:00Z'));
  metrics.record(200,10);metrics.record(401,25);metrics.record(503,3000);metrics.record(400,50);
  const value=metrics.snapshot();
  expect(value).toMatchObject({requests:4,failures:3,serverFailures:1,authenticationFailures:1,errorRate:.75,p95Millis:5000});
  expect(JSON.stringify(value)).not.toMatch(/url|user|token|source|body|location/i);
});

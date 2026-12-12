import {z} from 'zod';
import {DISASTERS,NEED_DOMAINS} from '../../types/domain';
import type {LabelledFixture} from './evaluation';

const labelText=z.string().refine(value=>value.trim().length>0,'Labels must not be blank.');
const fixtureSchema=z.object({
  id:labelText,text:labelText,location:labelText.nullable(),duplicates:z.array(labelText),
  expected:z.object({
    location:labelText.nullable(),people:z.number().int().nonnegative().nullable(),injuries:labelText.nullable(),
    disaster:z.enum(DISASTERS).nullable(),needs:z.array(z.enum(NEED_DOMAINS)),
    urgencies:z.partialRecord(z.enum(NEED_DOMAINS),z.enum(['U0','U1','U2','U3','U4']).nullable()).optional(),
    severity:z.enum(['S0','S1','S2','S3','S4']).nullable(),
  }).strict().refine(expected=>Object.keys(expected.urgencies??{}).every(domain=>
    expected.needs.some(need=>need===domain)),{message:'Urgency labels must refer to a labelled need.',path:['urgencies']}),
}).strict();
const fixturesSchema=z.array(fixtureSchema).min(1,'Every labelled case needs a recorded output.');
const datasetSchema=z.object({
  name:labelText,version:labelText,provenance:labelText,fixtures:fixturesSchema,
}).strict();

/** Reject incomplete labels before diagnostics or metered provider attempts. */
export function parseLabelledFixtures(input:unknown):LabelledFixture[] {
  return fixturesSchema.parse(input);
}

export function parseLabelledDataset(input:unknown) {
  return datasetSchema.parse(input);
}

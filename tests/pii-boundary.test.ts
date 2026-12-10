import {it,expect} from 'vitest';
import {maskStrings} from '../lib/security/pii';
it('keeps small Indic counts while masking phone and identifier digits before local persistence',()=>{
  expect(maskStrings('३ लोग; फोन ९८७६५ ४३२१०; आधार १२३४ ५६७८ ९०१२; ৪ জন; ফোন ৯৮৭৬৫ ৪৩২১০')).toBe(
    '३ लोग; फोन [PHONE]; आधार [ID]; ৪ জন; ফোন [PHONE]');
});
it('masks nested operator contact text while retaining valid need identity UUIDs',()=>{const id='12345678-1234-4234-8234-123456789012';const output=maskStrings({needs:[{id,title:'Contact 9876543210',explanation:'Email asha@example.test; 3 people need water'}]});expect(output.needs[0].id).toBe(id);expect(JSON.stringify(output)).not.toMatch(/9876543210|asha@example/);expect(output.needs[0].explanation).toContain('3 people');});

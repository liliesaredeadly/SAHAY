import {expect,it} from 'vitest';
import {reportInput} from '../domains/reporting/requests';
import {mediaInput} from '../domains/media/requests';
import {fields} from '../domains/delivery/packet';
it('accepts exact multilingual/emoji whitespace but rejects unrepresentable database text before writes',()=>{
 const exact='  বাংলা मदद 💧\r\n原文  ';
 expect(reportInput.parse({text:exact}).text).toBe(exact);
 for(const text of ['help\0now','help\ud800now','help\udc00now']){
  expect(reportInput.safeParse({text}).success).toBe(false);
  expect(fields.safeParse([text,null,null,null]).success).toBe(false);
 }
 expect(mediaInput.safeParse({reportId:'90000000-0000-4000-8000-000000000001',kind:'image',filename:'bad\0name.jpg',mime:'image/jpeg',bytes:5}).success).toBe(false);
});

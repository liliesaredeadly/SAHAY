/** Pattern masking is intentionally limited; submit synthetic data only. */
export function maskPii(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[ID]')
    .replace(/((?:passport|voter\s*id|national\s*id|identifier|id\s*number)\s*[:#-]?\s*)[A-Z0-9-]{6,20}\b/gi, '$1[ID]')
    .replace(/(?<!\d)(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/g, '[PHONE]')
    .replace(/(?<!\d)(?:\+\d{1,3}[ -]?)?(?:\(?\d{3}\)?[ -])\d{3}[ -]\d{4}(?!\d)/g, '[PHONE]')
    .replace(/((?:\bphone|\bmobile|\btel|\bcontact|\bcall|फोन|मोबाइल|ফোন)\s*[:#-]?\s*)\+?(?:\d[ -]?){6,14}\d(?!\d)/gi, '$1[PHONE]')
    .replace(/(?<!\d)\d{10,11}(?!\d)/g, '[PHONE]')
    .replace(/((?:\bname|नाम|নাম)\s*:\s*)[^;\n,.]+/gi, '$1[NAME]');
}

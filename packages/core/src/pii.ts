/** Pattern masking is intentionally limited; submit synthetic data only. */
export function maskPii(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/(?<!\p{Nd})\p{Nd}{4}[ -]?\p{Nd}{4}[ -]?\p{Nd}{4}(?!\p{Nd})/gu, '[ID]')
    .replace(/\b[A-Z]{5}\p{Nd}{4}[A-Z]\b/giu, '[ID]')
    .replace(/((?:passport|voter\s*id|national\s*id|identifier|id\s*number|aadhaar|aadhar|आधार|पहचान|পাসপোর্ট|পরিচয়)\s*[:#-]?\s*)[A-Z\p{Nd}-]{6,20}(?![A-Z\p{Nd}-])/giu, '$1[ID]')
    .replace(/(?<!\p{Nd})(?:\+?[9९৯][1१১][ -]?)?[6-9६-९৬-৯]\p{Nd}{4}[ -]?\p{Nd}{5}(?!\p{Nd})/gu, '[PHONE]')
    .replace(/(?<!\p{Nd})(?:\+\p{Nd}{1,3}[ -]?)?(?:\(?\p{Nd}{3}\)?[ .-])\p{Nd}{3}[ .-]\p{Nd}{4}(?!\p{Nd})/gu, '[PHONE]')
    .replace(/((?:\bphone|\bmobile|\btel|\bcontact|\bcall|फोन|मोबाइल|ফোন)\s*[:#-]?\s*)\+?\p{Nd}(?:[ ().-]*\p{Nd}){6,14}(?!\p{Nd})/giu, '$1[PHONE]')
    .replace(/(?<!\p{Nd})\p{Nd}{10,11}(?!\p{Nd})/gu, '[PHONE]')
    .replace(/((?:\bname|नाम|নাম)\s*:\s*)[^;\n,.]+/gi, '$1[NAME]');
}

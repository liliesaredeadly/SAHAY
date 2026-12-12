/** Missing or invalid configuration never increases the approved lifetime reservation ceiling. */
export function effectiveAiLimit(env:Record<string,string|undefined>=process.env):number|null{
 const value=env.AI_MAX_CALLS?.trim();
 if(!value||!/^\d+$/.test(value))return null;
 const limit=Number(value);
 return Number.isSafeInteger(limit)&&limit>=1&&limit<=25?limit:null;
}

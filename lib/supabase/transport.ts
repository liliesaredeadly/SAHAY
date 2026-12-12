/** Bound SDK network reads/writes, preserving caller and Request cancellation. */
export const boundedSupabaseFetch:typeof fetch=(input,init)=>{
  const caller=init?.signal??(input instanceof Request?input.signal:null);
  const deadline=AbortSignal.timeout(15_000);
  return fetch(input,{...init,signal:caller?AbortSignal.any([caller,deadline]):deadline});
};

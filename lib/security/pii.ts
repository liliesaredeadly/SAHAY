import {maskPii} from '../../packages/core/src/pipeline';
export {maskPii};
/** Request schemas bound the depth and field count before this function runs. */
export function maskStrings<T>(value:T):T{if(typeof value==='string')return maskPii(value) as T;if(Array.isArray(value))return value.map(maskStrings) as T;if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='id'&&typeof item==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item)?item:maskStrings(item)])) as T;return value;}

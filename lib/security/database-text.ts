/** PostgreSQL UTF-8 text cannot represent NUL or unpaired UTF-16 surrogates. */
export function isDatabaseText(value:string) {
  for(const point of value){const code=point.charCodeAt(0);if(code===0||(point.length===1&&code>=0xd800&&code<=0xdfff))return false;}
  return true;
}

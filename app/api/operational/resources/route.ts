import {z} from 'zod';
import {authenticated, checkOrigin, jsonBody, operator, result, route} from '../../../../lib/security/http';
import {checkOperation} from '../../../../domains/review/operation-errors';
import {recordCapacity} from '../../../../domains/review/resources';

export function GET(request: Request) {
  return route(async () => {
    const {db, profile} = await authenticated();
    operator(profile);
    const params = new URL(request.url).searchParams;
    if(params.has('id')){const id=z.uuid().parse(params.get('id'));const {data,error}=await db.from('response_resources').select('id,kind,name,need_domain,base,unit,capacity,reserved,available,version,checked_at').eq('id',id).single();checkOperation(error);return result({resource:data});}
    if (params.has('incident')) {
      const id = z.uuid().parse(params.get('incident'));
      const {data, error} = await db.rpc('incident_resource_page', {p_incident_id:id,p_page:z.coerce.number().int().min(0).max(100000).parse(params.get('page')??0)});
      checkOperation(error);
      return result(data);
    }
    const page = z.coerce.number().int().min(0).max(100000).parse(params.get('page') ?? 0);
    const {data,error} = await db.from('response_resources')
      .select('id,kind,name,need_domain,base,unit,capacity,reserved,available,version,checked_at')
      .order('name').order('id').range(page*50,page*50+50);
    checkOperation(error);
    return result({resources:(data??[]).slice(0,50), hasMore:(data??[]).length>50});
  });
}

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    operator(profile);
    const value = await jsonBody(request, recordCapacity);
    const creating = value.mode==='create';
    const {data,error} = await db.rpc('record_resource_capacity',{
      p_id: creating ? null : value.id, p_version: creating ? null : value.version,
      p_details: creating ? {name:value.name,kind:value.kind,needDomain:value.needDomain,base:value.base,unit:value.unit} : null,
      p_capacity:value.capacity, p_notes:value.notes,
    });
    checkOperation(error);
    return result({resource:data},creating?201:200);
  });
}

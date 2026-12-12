import {z} from 'zod';
import {admit,equalSecret,relayConfig,verifyPacket} from '../../../../domains/delivery/server';
import {fields} from '../../../../domains/delivery/packet';
import {HttpError,jsonBody,result,route} from '../../../../lib/security/http';

const envelope=z.union([
  z.object({packet:z.string().max(90_000),receivedAt:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict(),
  z.object({id:z.uuid(),fields}).strict(),
]);
export function POST(request:Request) {
  return route(async()=>{
    const config=relayConfig();
    if (!config) throw new HttpError(503,'Hotspot intake is unavailable.');
    if (!equalSecret(request.headers.get('authorization') ?? '','Bearer '+config.token)) throw new HttpError(403,'Unverified hotspot.');
    const input=await jsonBody(request,envelope);
    if ('packet' in input && input.receivedAt>Date.now()+60_000) throw new HttpError(400,'Invalid hotspot receipt time.');
    const row='packet' in input ? verifyPacket(input.packet,input.receivedAt) : {owner:config.owner,...input};
    return result(await admit('packet' in input ? 'hotspot' : 'walkup',row.owner,row.id,row.fields),201);
  });
}

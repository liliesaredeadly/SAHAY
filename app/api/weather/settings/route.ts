import {notificationConfig} from '../../../../domains/notifications/config';
import {authenticated,result,route} from '../../../../lib/security/http';

export function GET() {
  return route(async()=>{
    await authenticated();
    return result(notificationConfig());
  });
}

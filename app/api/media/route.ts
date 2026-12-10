import {authenticated, checkOrigin, jsonBody, result, route} from '../../../lib/security/http';
import {registerMedia} from '../../../domains/media/assets';
import {mediaInput} from '../../../domains/media/requests';
import {checkSubmissionOwner} from '../../../lib/security/submission-owner';

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    checkSubmissionOwner(request, profile.id);
    const input = await jsonBody(request, mediaInput);
    const data = await registerMedia(db, input);
    return result(data, 201);
  });
}

import {HttpError} from './http';

// The browser's session cookie can change between loading a draft and replaying it.
export function checkSubmissionOwner(request: Request, userId: string) {
  const expected = request.headers.get('X-Submission-Owner');
  if (expected !== null && expected !== userId) {
    throw new HttpError(403, 'Sign in with the account that saved this report to sync it.');
  }
}

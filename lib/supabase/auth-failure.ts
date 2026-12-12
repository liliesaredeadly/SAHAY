export class AuthenticationRequiredError extends Error {
  constructor() {super('Sign in again to access this private workspace.');}
}

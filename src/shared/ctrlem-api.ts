export const ctrlemOrigin = 'https://ctrlem.com';
export const ctrlemSignInMessage = 'Sign in to CtrlEm in a regular browser window.';

const failureMessages = {
  signIn: ctrlemSignInMessage,
  accessDenied: 'CtrlEm denied access.',
  notFound: 'Couldn’t find that on CtrlEm.',
  rateLimit: 'CtrlEm asked you to wait.',
  rejected: 'CtrlEm rejected the request.',
  unavailable: 'CtrlEm is unavailable.',
  network: 'Couldn’t reach CtrlEm.',
  timeout: 'CtrlEm didn’t respond in time.',
  redirect: 'CtrlEm redirected the request.',
  'invalid-response': 'CtrlEm returned an unexpected response.',
} as const;
export type CtrlemApiErrorCode = keyof typeof failureMessages;

export function isCtrlemApiErrorCode(value: unknown): value is CtrlemApiErrorCode {
  return typeof value === 'string' && Object.hasOwn(failureMessages, value);
}

export class CtrlemApiError extends Error {
  constructor(readonly code: CtrlemApiErrorCode, readonly status?: number) {
    super(failureMessages[code]);
  }
}

export function ctrlemDiagnosticCode(error: CtrlemApiError): 'network' | 'timeout' | 'redirect' | 'invalid-response' | 'http' {
  switch (error.code) {
    case 'network':
    case 'timeout':
    case 'redirect':
    case 'invalid-response': return error.code;
    default: return 'http';
  }
}

export function ctrlemHttpCode(status: number) {
  switch (status) {
    case 401: return 'signIn';
    case 403: return 'accessDenied';
    case 404: return 'notFound';
    case 429: return 'rateLimit';
    default: return status >= 500 ? 'unavailable' : 'rejected';
  }
}

type CtrlemRequestInit = RequestInit & { signal: AbortSignal };

export async function requestCtrlem(request: typeof fetch, path: `/api/${string}` | `/u/${string}`, init: CtrlemRequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await request(`${ctrlemOrigin}${path}`, {
      credentials: 'include', cache: 'no-store', redirect: 'manual', ...init,
    });
  } catch {
    throw new CtrlemApiError(init.signal.aborted ? 'timeout' : 'network');
  }
  if (response.type === 'opaqueredirect' || response.redirected || (response.status >= 300 && response.status < 400)) {
    throw new CtrlemApiError('redirect', response.status || undefined);
  }
  return response;
}

export async function readCtrlemJson(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.ok) throw new CtrlemApiError(ctrlemHttpCode(response.status), response.status);
  if (response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    throw new CtrlemApiError('invalid-response', response.status);
  }
  try {
    return await response.json();
  } catch (error) {
    const code = signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'invalid-response' : 'network';
    throw new CtrlemApiError(code, response.status);
  }
}

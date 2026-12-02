import { recipientProfileLimits, profilePath } from '../domain/recipient-profile';
import { CtrlemApiError, ctrlemHttpCode, ctrlemOrigin, requestCtrlem } from '../../shared/ctrlem-api';

export async function fetchProfileHtml(code: string, request: typeof fetch, recordStatus?: (status: number) => void): Promise<string> {
  const signal = AbortSignal.timeout(recipientProfileLimits.timeoutMs);
  const path = profilePath(code);
  const response = await requestCtrlem(request, path, { signal });
  recordStatus?.(response.status);
  if (response.status === 404) return '';
  if (!response.ok) throw new CtrlemApiError(ctrlemHttpCode(response.status), response.status);
  const url = new URL(response.url);
  if (response.status !== 200 || url.origin !== ctrlemOrigin || url.pathname.toLowerCase() !== path.toLowerCase() ||
    !response.headers.get('content-type')?.includes('text/html')) {
    throw new CtrlemApiError('invalid-response', response.status);
  }
  try {
    return await readBoundedText(response, recipientProfileLimits.maxBytes);
  } catch (error) {
    if (error instanceof CtrlemApiError) throw error;
    throw new CtrlemApiError(signal.aborted ? 'timeout' : 'network', response.status);
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const body = response.body;
  if (!body) throw new CtrlemApiError('invalid-response', response.status);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new CtrlemApiError('invalid-response', response.status); }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

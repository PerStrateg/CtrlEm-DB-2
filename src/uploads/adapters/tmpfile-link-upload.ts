import { UploadError } from '../../shared/upload-errors';
import type { HostedImageUpload } from '../ports/hosted-image-upload-port';

export const tmpfileLinkUpload = {
  endpoint: 'https://tmpfile.link/api/upload', host: 'd.tmpfile.link', maxUploadBytes: 100 * 1024 * 1024,
};

/** Anonymous tmpfile.link POST /api/upload. JSON downloadLinkEncoded or downloadLink on d.tmpfile.link. */
export class TmpfileLinkUploadAdapter implements HostedImageUpload {
  readonly maxUploadBytes = tmpfileLinkUpload.maxUploadBytes;
  constructor(private readonly request: typeof fetch = globalThis.fetch.bind(globalThis)) {}
  async uploadImage(blob: Blob, name: string, signal: AbortSignal): Promise<string> {
    const body = new FormData();
    body.set('file', blob, name);
    let response: Response;
    try { response = await this.request(tmpfileLinkUpload.endpoint, { method: 'POST', body, signal, credentials: 'omit', redirect: 'error' }); }
    catch { throw new UploadError({ stage: 'upload', code: 'network' }); }
    if (!response.ok) throw new UploadError({ stage: 'upload', code: 'http', status: response.status });
    try {
      const result = await response.json();
      const value = typeof result.downloadLinkEncoded === 'string' ? result.downloadLinkEncoded : result.downloadLink;
      if (typeof value !== 'string') throw new Error('Upload failed.');
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.hostname !== tmpfileLinkUpload.host || url.username || url.password) {
        throw new Error('Provider did not return a direct link.');
      }
      return url.href;
    } catch (error) {
      if (error instanceof UploadError) throw error;
      throw new UploadError({ stage: 'response', code: 'invalid-response' });
    }
  }
}

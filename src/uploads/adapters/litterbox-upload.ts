import { UploadError } from '../../shared/upload-errors';
import type { HostedImageUpload } from '../ports/hosted-image-upload-port';

export const litterboxUpload = {
  endpoint: 'https://litterbox.catbox.moe/resources/internals/api.php',
  host: 'litter.catbox.moe',
  maxUploadBytes: 1024 * 1024 * 1024,
  time: '24h',
};

/** Anonymous Litterbox POST. Verified against litterbox.catbox.moe/tools.php: reqtype + time + fileToUpload → HTTPS URL. */
export class LitterboxUploadAdapter implements HostedImageUpload {
  readonly maxUploadBytes = litterboxUpload.maxUploadBytes;
  constructor(private readonly request: typeof fetch = globalThis.fetch.bind(globalThis)) {}
  async uploadImage(blob: Blob, name: string, signal: AbortSignal): Promise<string> {
    const body = new FormData();
    body.set('reqtype', 'fileupload');
    body.set('time', litterboxUpload.time);
    body.set('fileToUpload', blob, name);
    let response: Response;
    try { response = await this.request(litterboxUpload.endpoint, { method: 'POST', body, signal, credentials: 'omit', redirect: 'error' }); }
    catch { throw new UploadError({ stage: 'upload', code: 'network' }); }
    if (!response.ok) throw new UploadError({ stage: 'upload', code: 'http', status: response.status });
    try {
      const value = (await response.text()).trim();
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.hostname !== litterboxUpload.host || url.username || url.password) {
        throw new Error('Provider did not return a direct link.');
      }
      return url.href;
    } catch (error) {
      if (error instanceof UploadError) throw error;
      throw new UploadError({ stage: 'response', code: 'invalid-response' });
    }
  }
}

import { UploadError } from '../../shared/upload-errors';
import type { HostedImageUpload } from '../ports/hosted-image-upload-port';

export const imglinkUpload = {
  endpoint: 'https://imglink.io/api/upload', host: 'imglink.io', maxUploadBytes: 64 * 1024 * 1024,
  deleteAfterSeconds: 86400,
};

/** Anonymous imglink.io POST /api/upload with delete_after. JSON image_url on imglink.io. */
export class ImglinkUploadAdapter implements HostedImageUpload {
  readonly maxUploadBytes = imglinkUpload.maxUploadBytes;
  constructor(private readonly request: typeof fetch = globalThis.fetch.bind(globalThis)) {}
  async uploadImage(blob: Blob, name: string, signal: AbortSignal): Promise<string> {
    const body = new FormData();
    body.set('file', blob, name);
    body.set('delete_after', String(imglinkUpload.deleteAfterSeconds));
    let response: Response;
    try { response = await this.request(imglinkUpload.endpoint, { method: 'POST', body, signal, credentials: 'omit', redirect: 'error' }); }
    catch { throw new UploadError({ stage: 'upload', code: 'network' }); }
    if (!response.ok) throw new UploadError({ stage: 'upload', code: 'http', status: response.status });
    try {
      const result = await response.json();
      if (result.success !== true || typeof result.image_url !== 'string') throw new Error('Upload failed.');
      const url = new URL(result.image_url);
      if (url.protocol !== 'https:' || url.hostname !== imglinkUpload.host || url.username || url.password) {
        throw new Error('Provider did not return a direct link.');
      }
      return url.href;
    } catch (error) {
      if (error instanceof UploadError) throw error;
      throw new UploadError({ stage: 'response', code: 'invalid-response' });
    }
  }
}

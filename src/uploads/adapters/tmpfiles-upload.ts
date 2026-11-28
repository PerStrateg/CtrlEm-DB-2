import { UploadError } from '../../shared/upload-errors';
import type { HostedImageUpload } from '../ports/hosted-image-upload-port';

export const tmpfilesUpload = {
  endpoint: 'https://tmpfiles.org/api/v1/upload', host: 'tmpfiles.org', maxUploadBytes: 100 * 1024 * 1024,
  expireSeconds: 172800,
};

/** Anonymous tmpfiles.org POST /api/v1/upload. JSON data.url; direct bytes live under /dl/. */
export class TmpfilesUploadAdapter implements HostedImageUpload {
  readonly maxUploadBytes = tmpfilesUpload.maxUploadBytes;
  constructor(private readonly request: typeof fetch = globalThis.fetch.bind(globalThis)) {}
  async uploadImage(blob: Blob, name: string, signal: AbortSignal): Promise<string> {
    const body = new FormData();
    body.set('file', blob, name);
    body.set('expire', String(tmpfilesUpload.expireSeconds));
    let response: Response;
    try { response = await this.request(tmpfilesUpload.endpoint, { method: 'POST', body, signal, credentials: 'omit', redirect: 'error' }); }
    catch { throw new UploadError({ stage: 'upload', code: 'network' }); }
    if (!response.ok) throw new UploadError({ stage: 'upload', code: 'http', status: response.status });
    try {
      const result = await response.json();
      if (result.status !== 'success' || typeof result.data?.url !== 'string') throw new Error('Upload failed.');
      const pageUrl = new URL(result.data.url);
      if (pageUrl.protocol !== 'https:' || pageUrl.hostname !== tmpfilesUpload.host || pageUrl.username || pageUrl.password) {
        throw new Error('Provider did not return a direct link.');
      }
      let page: Response;
      try { page = await this.request(pageUrl.href, { method: 'GET', signal, credentials: 'omit', redirect: 'error' }); }
      catch { throw new UploadError({ stage: 'response', code: 'network' }); }
      if (!page.ok) throw new UploadError({ stage: 'response', code: 'http', status: page.status });
      const preview = /id="img_preview"\s+src="(https:\/\/tmpfiles\.org\/dl\/[^"]+)"/.exec(await page.text())?.[1];
      if (!preview) throw new Error('Provider did not return a direct link.');
      const url = new URL(preview);
      if (url.protocol !== 'https:' || url.hostname !== tmpfilesUpload.host || url.username || url.password || !url.pathname.startsWith('/dl/')) {
        throw new Error('Provider did not return a direct link.');
      }
      return url.href;
    } catch (error) {
      if (error instanceof UploadError) throw error;
      throw new UploadError({ stage: 'response', code: 'invalid-response' });
    }
  }
}

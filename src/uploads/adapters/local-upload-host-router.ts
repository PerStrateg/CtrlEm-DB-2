import type { LocalUploadHostId } from '../../model/files';
import { defaultLocalUploadHost, isLocalUploadHostId } from '../../model/files';
import type { HostedImageUpload } from '../ports/hosted-image-upload-port';
import { ImglinkUploadAdapter } from './imglink-upload';
import { LitterboxUploadAdapter } from './litterbox-upload';
import { TmperUploadAdapter } from './tmper-upload';
import { TmpfileLinkUploadAdapter } from './tmpfile-link-upload';
import { TmpfilesUploadAdapter } from './tmpfiles-upload';

export type LocalUploadAdapters = Record<LocalUploadHostId, HostedImageUpload>;

export function localUploadAdapters(request: typeof fetch = globalThis.fetch.bind(globalThis)): LocalUploadAdapters {
  return {
    litterbox: new LitterboxUploadAdapter(request),
    tmper: new TmperUploadAdapter(request),
    tmpfilelink: new TmpfileLinkUploadAdapter(request),
    tmpfiles: new TmpfilesUploadAdapter(request),
    imglink: new ImglinkUploadAdapter(request),
  };
}

/** Routes Local Upload to the host stored on the collection. No automatic fallback. */
export class LocalUploadHostRouter implements HostedImageUpload {
  readonly maxUploadBytes: number;
  constructor(private readonly hosts: LocalUploadAdapters, private readonly currentHost: () => Promise<LocalUploadHostId>) {
    this.maxUploadBytes = Math.max(...Object.values(hosts).map(host => host.maxUploadBytes));
  }
  async uploadImage(blob: Blob, name: string, signal: AbortSignal): Promise<string> {
    const selected = await this.currentHost();
    const hostId = isLocalUploadHostId(selected) ? selected : defaultLocalUploadHost;
    const host = this.hosts[hostId];
    if (blob.size > host.maxUploadBytes) throw new Error('This image could not fit the upload limit.');
    return host.uploadImage(blob, name, signal);
  }
}

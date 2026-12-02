import type { MediaSendIntent } from '../domain/media-resource';
import type { MediaRecipient } from '../domain/media-settings';
import type { MediaSendResult } from '../../shared/media-send-protocol';

export interface MediaSendPort {
  send(intent: MediaSendIntent, recipients: MediaRecipient[]): Promise<MediaSendResult>;
}

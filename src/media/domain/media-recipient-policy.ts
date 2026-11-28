import type { MediaRecipient } from './media-settings';
import type { MediaAction } from './media-resource';

/** People always receive; groups do when the directory did not mark overlay off. */
export function videoOverlayEligible(recipient: MediaRecipient): boolean {
  if (recipient.kind === 'user') return true;
  return recipient.videoOverlayEnabled !== false;
}

export function videoOverlaySendRecipients(recipients: readonly MediaRecipient[]): MediaRecipient[] {
  return recipients.filter(videoOverlayEligible);
}

export function mediaActionBlockedReason(action: MediaAction, recipients: readonly MediaRecipient[]): string | undefined {
  if (!recipients.length) return undefined;
  if (action === 'video-overlay' && !videoOverlaySendRecipients(recipients).length) {
    return 'Video overlay is off for every selected group and there is no person to send to.';
  }
  return undefined;
}

import type { MediaAction, MediaResource } from './media-resource';
import type { MediaRecipient } from './media-settings';
import type { MediaSendResult } from '../../shared/media-send-protocol';
import { ctrlemSignInMessage } from '../../shared/ctrlem-api';

export const mediaSendFeedbackMs = 2_000;
export interface MediaSendFeedback { status: 'sending' | 'sent' | 'failed' | 'empty'; message: string }

export function mediaSendIdentity(resource: MediaResource, action: MediaAction, recipients: MediaRecipient[]): string {
  return JSON.stringify([resource.kind, resource.url, action, recipients.map(({ receiver }) => receiver).sort()]);
}

export function mediaSendFeedback(result: MediaSendResult, targets: MediaRecipient[]): MediaSendFeedback {
  const labels = new Map(targets.map(target => [target.receiver, target.label]));
  const groupRecipients = result.groupRecipients ?? [];
  const details = groupRecipients.map(({ receiver, count }) => {
    const members = `${count} online ${count === 1 ? 'member' : 'members'}`;
    return `${labels.get(receiver) ?? 'Group'} · ${count ? `Sent to ${members}` : members}`;
  });
  if (result.failed) details.unshift(`Sent ${result.sent}, failed ${result.failed}`);
  else if (result.sent > details.length) details.unshift(`Sent to ${result.sent} destinations`);
  if (result.skippedGroups?.length) {
    const names = result.skippedGroups.map(receiver => labels.get(receiver) ?? 'Group');
    details.push(`Command unavailable in ${names.join(', ')}`);
  }
  if (result.signInRequired) details.push(ctrlemSignInMessage);
  const empty = result.sent === groupRecipients.length && groupRecipients.every(({ count }) => count === 0);
  const status = result.failed || result.skippedGroups?.length ? 'failed' : empty ? 'empty' : 'sent';
  return { status, message: details.join('\n') || '0 online members' };
}

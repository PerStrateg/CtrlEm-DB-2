import type { AutoSendService } from './auto-send-service';
import { mediaSendRequestSchema, type MediaSendResult } from '../shared/media-send-protocol';
import { mediaCommandByAction } from '../media/domain/media-command';
import { commands } from '../model/commands';
import type { MediaSettingsRepository } from '../storage/media-settings-store';
import { mediaEnabledOn, type MediaRecipient, type MediaSettings } from '../media/domain/media-settings';
import { allowsGroupCommand, groupCommandPolicySchema } from '../media/domain/media-recipient-policy';
import type { SendCommand } from '../model/send-command';
import type { MediaDeliveryService } from '../media/media-delivery-service';
import { CtrlemApiError, readCtrlemJson, requestCtrlem } from '../shared/ctrlem-api';

const groupPolicyTimeoutMs = 5_000;
const groupPrefix = 'group:';

async function groupAllowsSend(receiver: string, command: string, request: typeof fetch): Promise<boolean> {
  if (!receiver.startsWith(groupPrefix)) return true;
  const id = receiver.slice(groupPrefix.length);
  const signal = AbortSignal.timeout(groupPolicyTimeoutMs);
  try {
    const response = await requestCtrlem(request, `/api/groups/${encodeURIComponent(id)}`, { signal });
    const policy = groupCommandPolicySchema.safeParse(await readCtrlemJson(response, signal));
    if (policy.success && policy.data.id === id) return allowsGroupCommand(policy.data, command);
    console.debug('[CtrlEm DB][media-send] Unexpected group permissions.', { command, status: response.status });
  } catch (error) {
    const status = error instanceof CtrlemApiError ? error.status : undefined;
    console.debug('[CtrlEm DB][media-send] Group permissions unavailable.', { command, status });
  }
  return true;
}

export async function enqueueMediaRecipients(scheduler: Pick<AutoSendService, 'enqueueBatch'>, configuration: MediaSettings,
  recipients: MediaRecipient[],
  parameters: SendCommand, sourceUrl: string, now = Date.now, id = () => crypto.randomUUID()): Promise<MediaSendResult> {
  if (!mediaEnabledOn(configuration, sourceUrl)) throw new Error('CtrlEm is off for this site.');
  if (!recipients.length) throw new Error('Choose a CtrlEm recipient.');
  const requests = recipients.map(recipient => ({ receiver: recipient.receiver,
    request: { type: 'auto:enqueue' as const, id: id(), createdAt: now(), parameters } }));
  return scheduler.enqueueBatch(requests);
}

export function registerMediaSend(scheduler: Pick<AutoSendService, 'enqueueBatch'>, settings: Pick<MediaSettingsRepository, 'read'>,
  delivery: Pick<MediaDeliveryService, 'send'>, request: typeof fetch = fetch): void {
  chrome.runtime.onMessage.addListener((input: unknown, sender, respond) => {
    if ((input as { type?: string })?.type !== 'media-send:enqueue') return false;
    const parsed = mediaSendRequestSchema.safeParse(input);
    const source = sender.url && URL.canParse(sender.url) ? new URL(sender.url) : undefined;
    if (sender.id !== chrome.runtime.id || sender.tab?.id === undefined || !source ||
      !['http:', 'https:'].includes(source.protocol) || !parsed.success) {
      respond({ ok: false, error: 'Request not allowed.' }); return false;
    }
    const key = mediaCommandByAction[parsed.data.action];
    void settings.read().then(async configuration => {
      if (!mediaEnabledOn(configuration, source.href)) throw new Error('CtrlEm is off for this site.');
      const targets = parsed.data.recipients;
      const allowed = await Promise.all(targets.map(({ receiver }) => groupAllowsSend(receiver, key, request)));
      const recipients = targets.filter((_, index) => allowed[index]);
      const skippedGroups = targets.filter((_, index) => !allowed[index]).map(({ receiver }) => receiver);
      if (skippedGroups.length) console.debug('[CtrlEm DB][media-send] Groups skipped.', { command: key, count: skippedGroups.length });
      if (!recipients.length) return { sent: 0, failed: 0, skippedGroups };
      const result = await delivery.send(parsed.data.resource, url => enqueueMediaRecipients(scheduler, configuration, recipients,
        { key, label: commands[key].label, fields: [{ id: commands[key].fieldId, value: url }] }, source.href));
      return skippedGroups.length ? { ...result, skippedGroups } : result;
    }).then(result => respond({ ok: true, value: result }), error => respond({ ok: false,
      error: error instanceof Error ? error.message : 'Couldn’t send to CtrlEm.' }));
    return true;
  });
}

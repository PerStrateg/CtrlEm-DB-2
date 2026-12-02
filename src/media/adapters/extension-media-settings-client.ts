import { mediaProfileHtmlSchema, mediaRecipientsSchema, mediaSettingsChangedSchema, mediaComposerChangedSchema } from '../../shared/media-settings-protocol';
import { mediaRecipientSchema, mediaSettingsSchema, type MediaRecipient, type MediaSettings } from '../domain/media-settings';
import { mediaComposerPreferencesSchema, type MediaComposerPreferences } from '../domain/media-composer';
import { controlCodeFromQuery } from '../domain/recipient-profile';
import { profileDisplayName } from './profile-document';
import type { MediaSettingsPort } from '../ports/media-settings-port';
import { CtrlemApiError, isCtrlemApiErrorCode } from '../../shared/ctrlem-api';

interface Reply { ok?: boolean; value?: unknown; error?: string; code?: unknown; status?: number }

export class ExtensionMediaSettingsClient implements MediaSettingsPort {
  async load(): Promise<MediaSettings> { return mediaSettingsSchema.parse(await this.request({ type: 'media-settings:get' })); }
  async save(settings: MediaSettings): Promise<MediaSettings> {
    return mediaSettingsSchema.parse(await this.request({ type: 'media-settings:save', settings }));
  }
  async loadComposer(): Promise<MediaComposerPreferences> {
    return mediaComposerPreferencesSchema.parse(await this.request({ type: 'media-settings:composer-get' }));
  }
  async saveComposer(preferences: MediaComposerPreferences): Promise<MediaComposerPreferences> {
    return mediaComposerPreferencesSchema.parse(await this.request({ type: 'media-settings:composer-save', preferences }));
  }
  async recipients(kind: MediaRecipient['kind'], query: string): Promise<MediaRecipient[]> {
    const code = kind === 'user' ? controlCodeFromQuery(query) : null;
    let directoryError: unknown;
    try {
      const value = await this.request({ type: 'media-settings:recipients', search: { kind, query } });
      const found = mediaRecipientsSchema.safeParse(value);
      if (!found.success) throw new CtrlemApiError('invalid-response');
      if (found.data.length || !code) return found.data;
    } catch (error) {
      if (!code) throw error;
      directoryError = error;
    }

    try {
      const html = await this.profileHtml(code);
      if (html) {
        const recipient = mediaRecipientSchema.safeParse({
          receiver: code.toLowerCase(), kind: 'user', label: profileDisplayName(html),
        });
        if (!recipient.success) throw new CtrlemApiError('invalid-response');
        return [recipient.data];
      }
    } catch (error) {
      throw directoryError ?? (error instanceof CtrlemApiError ? error : new CtrlemApiError('invalid-response'));
    }
    if (directoryError) throw directoryError;
    return [];
  }
  async profileHtml(code: string): Promise<string> {
    return mediaProfileHtmlSchema.parse(await this.request({ type: 'media-settings:profile-html', code }));
  }
  subscribeComposer(listener: (preferences: MediaComposerPreferences) => void): () => void {
    const receive = (input: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.id !== chrome.runtime.id || sender.tab) return;
      const parsed = mediaComposerChangedSchema.safeParse(input);
      if (parsed.success) listener(parsed.data.preferences);
    };
    chrome.runtime.onMessage.addListener(receive);
    return () => chrome.runtime.onMessage.removeListener(receive);
  }
  subscribe(listener: (settings: MediaSettings) => void): () => void {
    const receive = (input: unknown) => {
      const parsed = mediaSettingsChangedSchema.safeParse(input);
      if (parsed.success) listener(parsed.data.settings);
    };
    chrome.runtime.onMessage.addListener(receive);
    return () => chrome.runtime.onMessage.removeListener(receive);
  }
  private async request(message: unknown): Promise<unknown> {
    const reply = await chrome.runtime.sendMessage(message) as Reply;
    if (!reply?.ok) {
      if (isCtrlemApiErrorCode(reply?.code)) throw new CtrlemApiError(reply.code, reply.status);
      throw new Error(reply?.error ?? 'CtrlEm is unavailable.');
    }
    return reply.value;
  }
}

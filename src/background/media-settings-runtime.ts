import { CtrlemRecipientDirectoryAdapter } from '../media/adapters/ctrlem-recipient-directory';
import { fetchProfileHtml } from '../media/adapters/ctrlem-profile-recipient-lookup';
import { mediaSettingsSchema } from '../media/domain/media-settings';
import { mediaComposerPreferencesSchema } from '../media/domain/media-composer';
import { mediaSettingsRequestSchema, mediaProfileHtmlSchema } from '../shared/media-settings-protocol';
import { MediaSettingsRepository } from '../storage/media-settings-store';
import { MediaComposerRepository } from '../storage/media-composer-store';
import { WriteQueue } from '../storage/library-store';
import { websiteAccess } from '../shared/website-access';
import { CtrlemApiError } from '../shared/ctrlem-api';
import { reportCtrlemDiagnostic } from '../diagnostics/relay';
import { trackRecipientRequest, type RecipientApiReporter } from '../media/adapters/recipient-api-diagnostics';

export function registerMediaSettings(): { settings: MediaSettingsRepository; composer: MediaComposerRepository } {
  const repository = new MediaSettingsRepository(chrome.storage.local);
  const composer = new MediaComposerRepository(chrome.storage.local);
  const writes = new WriteQueue();
  const request = fetch.bind(globalThis);
  const report: RecipientApiReporter = diagnostic => {
    const method = diagnostic.outcome === 'failed' ? 'warn' : 'info';
    console[method]('[CtrlEm DB][recipient-api]', diagnostic);
    reportCtrlemDiagnostic('recipient.api', diagnostic);
  };
  const directory = new CtrlemRecipientDirectoryAdapter(request, report);
  const lookupProfile = (code: string) => trackRecipientRequest('profile', report, async recordStatus =>
    mediaProfileHtmlSchema.parse(await fetchProfileHtml(code, request, recordStatus)));
  const popupUrl = chrome.runtime.getURL('popup.html');
  const settingsUrl = chrome.runtime.getURL('settings.html');

  chrome.runtime.onMessage.addListener((input: unknown, sender, respond) => {
    if (!(input as { type?: string })?.type?.startsWith('media-settings:')) return false;
    const parsed = mediaSettingsRequestSchema.safeParse(input);
    const extensionPage = sender.id === chrome.runtime.id && (sender.url === popupUrl || sender.url === settingsUrl);
    const webPage = sender.id === chrome.runtime.id && sender.tab?.id !== undefined && isWeb(sender.url);
    if (!parsed.success || (!extensionPage && !webPage)) {
      if ((input as { type?: string }).type === 'media-settings:recipients') {
        console.warn('[CtrlEm DB][recipients]', { event: 'request-blocked', validRequest: parsed.success });
      }
      respond({ ok: false, error: 'Request not allowed.' }); return false;
    }
    const operation = parsed.data.type === 'media-settings:access-get' ? chrome.permissions.contains(websiteAccess)
      : parsed.data.type === 'media-settings:open-options' ? chrome.runtime.openOptionsPage()
      : parsed.data.type === 'media-settings:get' ? repository.read()
      : parsed.data.type === 'media-settings:composer-get' ? composer.read()
      : parsed.data.type === 'media-settings:profile-html' ? lookupProfile(parsed.data.code)
      : parsed.data.type === 'media-settings:recipients' ? directory.search(parsed.data.search.kind, parsed.data.search.query)
      : parsed.data.type === 'media-settings:composer-save' ? saveComposer(parsed.data.preferences)
      : save(parsed.data.settings);
    void operation.then(value => respond({ ok: true, value }), error => {
      respond(error instanceof CtrlemApiError
        ? { ok: false, code: error.code, status: error.status }
        : { ok: false, error: 'Couldn’t load CtrlEm. Retry.' });
    });
    return true;
  });
  const accessChanged = () => void chrome.permissions.contains(websiteAccess).then(granted =>
    broadcast({ type: 'media-settings:access-changed', granted }));
  chrome.permissions.onAdded.addListener(accessChanged);
  chrome.permissions.onRemoved.addListener(accessChanged);
  const save = (input: unknown) => writes.run(async () => {
    const settings = mediaSettingsSchema.parse(input);
    await repository.save(settings); await broadcast({ type: 'media-settings:changed', settings }); return settings;
  });
  const saveComposer = (input: unknown) => writes.run(async () => {
    const preferences = mediaComposerPreferencesSchema.parse(input);
    await composer.save(preferences);
    await broadcast({ type: 'media-settings:composer-changed', preferences }); return preferences;
  });
  return { settings: repository, composer };
}

function isWeb(value?: string): boolean {
  try { return Boolean(value && ['http:', 'https:'].includes(new URL(value).protocol)); } catch { return false; }
}

async function broadcast(message: unknown): Promise<void> {
  await chrome.runtime.sendMessage(message).catch(() => undefined);
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  await Promise.all(tabs.map(tab => tab.id === undefined ? undefined :
    chrome.tabs.sendMessage(tab.id, message).catch(() => undefined)));
}

import { AutoSendError, AutoSendService } from './auto-send-service';
import { AutoSendRepository } from '../storage/auto-send-store';
import { LibraryRepository } from '../storage/library-store';
import { autoSendLimits, defaultAutoSendMode } from '../model/auto-send';
import { autoModeRequestSchema, autoRequestSchema, autoSendModeSchema } from '../shared/auto-send-protocol';
import { authorizedSettings } from '../shared/credentials-protocol';
import type { AutoPageState, AutoSnapshot } from '../shared/auto-send-protocol';
import { receiverFromUrl, receiverUrl } from '../model/send-command';
import { authorizedTab } from './library-service';
import { WriteQueue } from '../storage/library-store';
import type { FilesSource } from './files-service';
import { CtrlemCommandApiAdapter, reportCommandApi } from '../commands/adapters/ctrlem-command-api';
import { CtrlemUploadsAdapter } from '../uploads/adapters/ctrlem-uploads';

const alarmName = 'ctrlem.auto-send.wake';
const modeKey = 'ctrlem.auto-send.mode';
const recipient = receiverFromUrl;
async function readMode() {
  const mode = (await chrome.storage.local.get(modeKey))[modeKey];
  return autoSendModeSchema.safeParse(mode).data ?? defaultAutoSendMode;
}

export function registerAutoSend(queue: WriteQueue, files?: FilesSource): AutoSendService {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alarmAt: number | undefined;
  const tabs = () => chrome.tabs.query({ url: ['https://ctrlem.com/u/*', 'https://ctrlem.com/groups/*'] });
  const probe = async (tabId: number): Promise<AutoPageState | undefined> => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        chrome.tabs.sendMessage(tabId, { type: 'auto:probe' }, { frameId: 0 }) as Promise<AutoPageState>,
        new Promise<undefined>(resolve => { timeout = setTimeout(() => resolve(undefined), autoSendLimits.probeTimeoutMs); }),
      ]);
    } catch { return undefined; }
    finally { clearTimeout(timeout); }
  };
  const broadcast = (snapshot: AutoSnapshot | undefined) => {
    void tabs().then(tabs => Promise.all(tabs.map(tab => tab.id === undefined ? undefined :
      chrome.tabs.sendMessage(tab.id, { type: 'auto:changed', snapshot }, { frameId: 0 }).catch(() => undefined))))
      .catch(() => console.warn('[CtrlEm DB] Could not publish task state.'));
  };
  const failed = () => { clearTimeout(timer); broadcast(undefined); };
  const commandApi = new CtrlemCommandApiAdapter(fetch, reportCommandApi);
  const uploads = new CtrlemUploadsAdapter();
  const scheduler = new AutoSendService(new AutoSendRepository(chrome.storage.session), new LibraryRepository(chrome.storage.local), {
    probe,
    pages: async () => (await Promise.all((await tabs()).map(async tab => {
      if (tab.id === undefined) return [];
      const page = await probe(tab.id);
      return page?.receiver && tab.url && page.receiver === recipient(tab.url) ? [{ tabId: tab.id, page }] : [];
    }))).flat(),
    execute: execution => commandApi.execute(execution),
    open: async receiver => {
      const existing = (await tabs()).find(tab => tab.url && recipient(tab.url) === receiver);
      if (existing?.id !== undefined) {
        await chrome.tabs.update(existing.id, { active: true });
        await chrome.windows.update(existing.windowId, { focused: true });
      } else await chrome.tabs.create({ url: receiverUrl(receiver) });
    },
    changed: broadcast,
    wakeAt: time => {
      clearTimeout(timer);
      if (time !== undefined) timer = setTimeout(() => { void scheduler.tick().catch(failed); }, Math.max(0, time - Date.now()));
      if (time === alarmAt) return;
      alarmAt = time;
      // Alarms recover sleeping workers; the live timer handles sub-30-second intervals.
      void (time === undefined ? chrome.alarms.clear(alarmName) : chrome.alarms.create(alarmName, { when: time })).catch(failed);
    },
  }, Date.now, queue, files, { items: async () => (await uploads.listUploads()).map(upload => ({
    id: upload.id, value: new URL(upload.url, 'https://ctrlem.com').href, label: upload.originalName,
  })) });
  chrome.runtime.onMessage.addListener((input: unknown, sender, respond) => {
    if (!(input as { type?: string })?.type?.startsWith('auto:')) return false;
    const setting = autoModeRequestSchema.safeParse(input);
    if (setting.success) {
      if (!authorizedSettings(sender, chrome.runtime.id, chrome.runtime.getURL('settings.html'))) {
        respond({ ok: false, error: 'Request not allowed.' }); return false;
      }
      const request = setting.data;
      const value = request.type === 'auto:mode-get' ? readMode()
        : chrome.storage.local.set({ [modeKey]: request.mode }).then(() => request.mode);
      void value.then(mode => respond({ ok: true, value: mode }),
        () => respond({ ok: false, error: 'Couldn’t update auto-send settings.' }));
      return true;
    }
    const tabId = authorizedTab(sender, chrome.runtime.id), parsed = autoRequestSchema.safeParse(input);
    if (tabId === undefined || !parsed.success) { respond({ ok: false, error: 'Request not allowed.' }); return false; }
    const request = parsed.data;
    const receiver = recipient(sender.url!);
    const operation = request.type === 'auto:start'
      ? readMode().then(mode => scheduler.handle(tabId, receiver, { ...request, mode }))
      : scheduler.handle(tabId, receiver, request);
    void operation.then(
      value => respond({ ok: true, value }),
      error => respond({ ok: false, error: error instanceof AutoSendError ? error.message : 'Couldn’t update auto-send. Retry the connection.' }),
    );
    return true;
  });
  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === alarmName) void scheduler.tick().catch(failed); });
  // Session storage is cleared on extension reload/browser restart, not on worker sleep.
  void scheduler.tick().catch(failed);
  return scheduler;
}

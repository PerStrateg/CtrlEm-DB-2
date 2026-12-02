import { ConfirmButton } from './confirm-button';
import { defaultLocalUploadHost, filesAccept, isLocalUploadHostId, localUploadHostIds, localUploadHostOptionLabel, localUploadHosts } from '../model/files';
import type { FilesSnapshot, LocalUploadHostId } from '../model/files';
import { FilesGrid } from './files-grid';
import type { AutoSendMode, AutoTask } from '../model/auto-send';
import { autoSendModeSelect } from './auto-send';
import { droppedFiles, pickedFiles, type ImportFile } from '../files/import-files';
import localUploadIllustration from '../../assets/illustrations/ctrlem-grey.svg';

export interface FilesActions {
  toggle(): void; close(): void; add(files: ImportFile[]): Promise<void>; clear(): void; select(id: string): void; remove(id: string): void;
  previews(value: boolean): void; interval(value: number): void; host(value: LocalUploadHostId): void; send(): void; auto(): void;
}
export class FilesPanel {
  readonly launcher: HTMLSpanElement;
  readonly button: HTMLButtonElement;
  readonly element: HTMLElement;
  readonly grid: FilesGrid;
  private readonly count: HTMLElement;
  private readonly status: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly dropzone: HTMLElement;
  private readonly send: HTMLButtonElement;
  private readonly auto: HTMLButtonElement;
  private readonly previews: HTMLInputElement;
  private readonly interval: HTMLInputElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly host: HTMLSelectElement;
  private readonly confirmation: ConfirmButton;
  private readonly importButtons: HTMLButtonElement[] = [];
  private readingDrop = false;
  private importing = false;
  private dropGeneration = 0;
  constructor(doc: Document, actions: FilesActions) {
    const button = (label: string, action: () => void) => {
      const b = doc.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', action); return b;
    };
    this.launcher = doc.createElement('span'); this.launcher.className = 'ctrlem-db-ui';
    this.button = button('LU', actions.toggle); this.button.className = 'ctrlem-db-button'; this.button.setAttribute('aria-label', 'Open Local Upload');
    this.button.setAttribute('aria-controls', 'ctrlem-db-files'); this.launcher.append(this.button);
    this.element = doc.createElement('section'); this.element.id = 'ctrlem-db-files'; this.element.className = 'ctrlem-db-ui ctrlem-db-files';
    this.element.setAttribute('aria-label', 'Local Upload');
    const bar = doc.createElement('div'); bar.className = 'ctrlem-db-files-bar';
    const sendBar = doc.createElement('div'); sendBar.className = 'ctrlem-db-files-bar ctrlem-db-files-send-bar';
    const hostBar = doc.createElement('div'); hostBar.className = 'ctrlem-db-files-bar ctrlem-db-files-host-bar';
    const title = doc.createElement('strong'); title.textContent = 'Local Upload';
    bar.append(title);
    for (const directory of [false, true]) {
      const input = doc.createElement('input'); input.type = 'file'; input.accept = filesAccept; input.multiple = true; input.hidden = true;
      input.webkitdirectory = directory; input.dataset.filesInput = directory ? 'folder' : 'files';
      input.addEventListener('change', () => { void actions.add(pickedFiles(input.files ?? [])); input.value = ''; });
      const add = button(directory ? 'Add folder' : 'Add files', () => input.click()); this.importButtons.push(add); bar.append(add, input);
    }
    const clear = doc.createElement('button'); clear.type = 'button'; clear.textContent = 'Clear all';
    this.confirmation = new ConfirmButton(clear, {
      request: () => this.confirmation.arm('Clear local files and cancel Local Upload tasks? Hosted copies stay until they expire.'),
      confirm: () => { this.confirmation.reset(); this.cancelDrop(); actions.clear(); },
    });
    this.previews = doc.createElement('input'); this.previews.type = 'checkbox';
    this.previews.addEventListener('change', () => actions.previews(this.previews.checked));
    this.previews.setAttribute('aria-label', 'Previews'); this.previews.title = 'Previews';
    const previewLabel = doc.createElement('label'); previewLabel.append(this.previews);
    this.send = button('Send (single)', actions.send);
    this.interval = doc.createElement('input'); this.interval.type = 'number'; this.interval.min = '3'; this.interval.max = '3600'; this.interval.step = '1';
    this.interval.setAttribute('aria-label', 'Local Upload interval in seconds');
    this.interval.addEventListener('change', () => { if (this.interval.reportValidity()) actions.interval(Number(this.interval.value)); });
    this.modeSelect = autoSendModeSelect(doc);
    this.host = doc.createElement('select');
    this.host.id = 'ctrlem-db-files-host';
    for (const id of localUploadHostIds) {
      const option = doc.createElement('option'); option.value = id; option.textContent = localUploadHostOptionLabel(id);
      option.title = localUploadHosts[id].hint; this.host.append(option);
    }
    this.host.addEventListener('change', () => {
      if (isLocalUploadHostId(this.host.value)) actions.host(this.host.value);
    });
    const hostLabel = doc.createElement('label'); hostLabel.className = 'ctrlem-db-files-hosting';
    hostLabel.setAttribute('for', 'ctrlem-db-files-host');
    const hostTitle = doc.createElement('span'); hostTitle.className = 'ctrlem-db-files-hosting-title'; hostTitle.textContent = 'Hosting';
    hostLabel.append(hostTitle, this.host);
    this.host.setAttribute('aria-labelledby', 'ctrlem-db-files-hosting-title');
    hostTitle.id = 'ctrlem-db-files-hosting-title';
    this.auto = button('A', actions.auto); this.auto.className = 'ctrlem-db-auto-toggle';
    this.count = doc.createElement('span'); this.count.className = 'ctrlem-db-files-count';
    const seconds = doc.createElement('label'); seconds.append(this.interval, 'sec');
    bar.append(this.confirmation.element, this.count, button('Close', actions.close));
    sendBar.append(this.send, seconds, this.modeSelect, this.auto, previewLabel);
    hostBar.append(hostLabel);
    this.status = doc.createElement('p'); this.status.className = 'ctrlem-db-files-status'; this.status.setAttribute('role', 'status'); this.status.hidden = true;
    this.empty = doc.createElement('div'); this.empty.className = 'ctrlem-db-files-empty';
    const dropHint = doc.createElement('p');
    dropHint.className = 'ctrlem-db-files-drop-hint';
    dropHint.textContent = 'Drag & drop images or folders here, or use Add files / Add folder.';
    const formats = doc.createElement('p'); formats.textContent = 'JPG, PNG, GIF, WebP. Large files resize automatically.';
    formats.append(doc.createElement('br'), 'Files here aren’t saved to the library due to CtrlEm limitations.');
    formats.append(doc.createElement('br'), 'Hosted links expire according to the selected image host.');
    const illustration = doc.createElement('img'); illustration.className = 'ctrlem-db-files-illustration';
    illustration.src = localUploadIllustration; illustration.alt = 'Local images are hosted temporarily, then sent through CtrlEm.'; illustration.draggable = false;
    this.empty.append(formats, illustration);
    this.grid = new FilesGrid(doc, actions.select, actions.remove);
    this.dropzone = doc.createElement('div'); this.dropzone.className = 'ctrlem-db-files-dropzone';
    this.dropzone.append(this.empty, this.grid.element, dropHint);
    this.element.append(bar, sendBar, hostBar, this.dropzone, this.status);
    let dragDepth = 0;
    const clearDrag = () => { dragDepth = 0; this.dropzone.classList.remove('ctrlem-db-files-drag-active'); };
    this.dropzone.addEventListener('dragenter', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault(); event.stopPropagation(); dragDepth++;
      if (!this.importing && !this.readingDrop) this.dropzone.classList.add('ctrlem-db-files-drag-active');
    });
    this.dropzone.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault(); event.stopPropagation();
      event.dataTransfer.dropEffect = this.importing || this.readingDrop ? 'none' : 'copy';
    });
    this.dropzone.addEventListener('dragleave', event => {
      if (!dragDepth) return;
      event.stopPropagation(); if (--dragDepth === 0) clearDrag();
    });
    this.dropzone.addEventListener('drop', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault(); event.stopPropagation(); clearDrag();
      if (this.importing || this.readingDrop) return;
      const generation = ++this.dropGeneration;
      this.readingDrop = true; this.updateImportButtons(); this.message('Reading dropped files…');
      void droppedFiles(event.dataTransfer).then(files => {
        if (generation !== this.dropGeneration) return;
        this.message(''); return actions.add(files);
      }).catch(error => {
        if (generation === this.dropGeneration) this.message(`Could not read dropped files. Try Add files or Add folder. ${error instanceof Error ? error.message : ''}`);
      }).finally(() => {
        if (generation === this.dropGeneration) { this.readingDrop = false; this.updateImportButtons(); }
      });
    });
    this.element.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); if (this.confirmation.armed) this.confirmation.cancel(true); else actions.close(); } });
  }
  get autoMode(): AutoSendMode { return this.modeSelect.value === 'loop' ? 'loop' : 'once'; }
  message(value: string): void { this.status.textContent = value; this.status.hidden = !value; }
  private cancelDrop(): void { this.dropGeneration++; this.readingDrop = false; this.updateImportButtons(); }
  private updateImportButtons(): void { for (const button of this.importButtons) button.disabled = this.importing || this.readingDrop; }
  render(state: FilesSnapshot, open: boolean, task?: AutoTask, importing = false): void {
    const focusEmpty = open && !state.items.length && this.grid.element.contains(this.element.ownerDocument.activeElement);
    this.button.setAttribute('aria-expanded', String(open)); this.button.setAttribute('aria-label', open ? 'Close Local Upload' : 'Open Local Upload');
    this.count.textContent = `${state.items.length} files`;
    this.dropzone.classList.toggle('ctrlem-db-files-has-items', state.items.length > 0);
    this.empty.hidden = state.items.length > 0;
    this.previews.checked = state.previews;
    if (this.interval !== this.interval.ownerDocument.activeElement) this.interval.value = String(state.interval);
    const hostId = isLocalUploadHostId(state.host) ? state.host : defaultLocalUploadHost;
    if (this.host !== this.host.ownerDocument.activeElement) this.host.value = hostId;
    this.host.title = `${localUploadHosts[hostId].hint}${localUploadHosts[hostId].recommended ? ' · Recommended default.' : ''}`;
    this.interval.disabled = Boolean(task);
    this.modeSelect.disabled = Boolean(task);
    if (task) this.modeSelect.value = task.mode;
    this.host.disabled = Boolean(task);
    this.auto.title = task ? 'Stop auto-send' : 'Start auto-send';
    this.auto.setAttribute('aria-label', this.auto.title); this.auto.setAttribute('aria-pressed', String(Boolean(task)));
    this.auto.disabled = !task && !state.items.length; this.send.disabled = !state.selected || !state.items.some(item => item.id === state.selected);
    this.importing = importing; this.updateImportButtons();
    if (!open) { this.dropzone.classList.remove('ctrlem-db-files-drag-active'); this.confirmation.reset(); }
    this.grid.render(state.items, state.selected, state.previews && !this.element.ownerDocument.hidden, open, hostId);
    if (focusEmpty) this.importButtons[0]!.focus({ preventScroll: true });
  }
  dispose(): void { this.cancelDrop(); this.grid.dispose(); this.element.remove(); this.launcher.remove(); }
}

import { configStore, type GameConfigSnapshot } from '../data/configStore';
import {
  generateAllValueFiles,
  type GeneratedValueFile,
  type ValueConfigFileName,
} from './configCodegen';
import { downloadAllValueFiles, downloadTextFile } from './configPersistence';

export class ExportModal {
  private readonly backdrop: HTMLDivElement;
  private readonly tabRow: HTMLDivElement;
  private readonly codeBox: HTMLTextAreaElement;
  private readonly statusText: HTMLSpanElement;
  private readonly importInput: HTMLInputElement;

  private activeFile: ValueConfigFileName = 'rarities.ts';
  private generatedFiles: GeneratedValueFile[] = [];
  private snapshot: GameConfigSnapshot | null = null;
  private readonly onImported: () => void;

  constructor(mount: HTMLElement, onImported: () => void) {
    this.onImported = onImported;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'editor-modal-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.addEventListener('click', (event) => {
      if (event.target === this.backdrop) {
        this.close();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'editor-export-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Export Configuration Files');

    const header = document.createElement('div');
    header.className = 'editor-modal-header';

    const title = document.createElement('h3');
    title.className = 'editor-modal-title outlined-text';
    title.textContent = 'Export / Import Config';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'inventory-close-btn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => this.close());
    header.append(title, closeBtn);

    const note = document.createElement('p');
    note.className = 'editor-export-note outlined-text';
    note.textContent =
      'Download or copy the generated values/*.ts files and commit them to your GitHub repository.';

    const topActions = document.createElement('div');
    topActions.className = 'editor-export-actions';

    const downloadAllBtn = document.createElement('button');
    downloadAllBtn.type = 'button';
    downloadAllBtn.className = 'editor-btn editor-btn-save outlined-text';
    downloadAllBtn.textContent = 'Download All 4 .ts Files';
    downloadAllBtn.addEventListener('click', () => {
      if (!this.snapshot) return;
      downloadAllValueFiles(this.snapshot);
      this.setStatus('Downloading rarities.ts, petals.ts, enemies.ts, map.ts...');
    });

    const downloadJsonBtn = document.createElement('button');
    downloadJsonBtn.type = 'button';
    downloadJsonBtn.className = 'editor-btn outlined-text';
    downloadJsonBtn.textContent = 'Export JSON';
    downloadJsonBtn.addEventListener('click', () => {
      if (!this.snapshot) return;
      downloadTextFile(
        'flower-io-config.json',
        JSON.stringify(this.snapshot, null, 2),
      );
      this.setStatus('Downloaded flower-io-config.json.');
    });

    this.importInput = document.createElement('input');
    this.importInput.type = 'file';
    this.importInput.accept = '.json,application/json';
    this.importInput.hidden = true;
    this.importInput.addEventListener('change', () => {
      const file = this.importInput.files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        const res = configStore.importDraftFromJson(text);
        if (res.ok) {
          this.setStatus('Imported JSON into Draft! Click Save when ready.');
          this.onImported();
          this.refreshFromCurrent();
        } else {
          this.setStatus(`Import error: ${res.error}`);
        }
        this.importInput.value = '';
      });
    });

    const importJsonBtn = document.createElement('button');
    importJsonBtn.type = 'button';
    importJsonBtn.className = 'editor-btn outlined-text';
    importJsonBtn.textContent = 'Import JSON to Draft';
    importJsonBtn.addEventListener('click', () => this.importInput.click());

    topActions.append(
      downloadAllBtn,
      downloadJsonBtn,
      importJsonBtn,
      this.importInput,
    );

    this.tabRow = document.createElement('div');
    this.tabRow.className = 'editor-export-tabs';

    this.codeBox = document.createElement('textarea');
    this.codeBox.className = 'editor-code-preview';
    this.codeBox.readOnly = true;
    this.codeBox.spellcheck = false;

    const bottomRow = document.createElement('div');
    bottomRow.className = 'editor-export-bottom';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'editor-btn outlined-text';
    copyBtn.textContent = 'Copy File Code';
    copyBtn.addEventListener('click', () => {
      const current = this.generatedFiles.find(
        (f) => f.fileName === this.activeFile,
      );
      if (!current) return;
      void navigator.clipboard
        ?.writeText(current.content)
        .then(() => this.setStatus(`Copied ${current.repoPath} to clipboard!`))
        .catch(() => {
          this.codeBox.select();
          this.setStatus(`Selected ${current.repoPath} — press Ctrl+C to copy.`);
        });
    });

    const downloadOneBtn = document.createElement('button');
    downloadOneBtn.type = 'button';
    downloadOneBtn.className = 'editor-btn outlined-text';
    downloadOneBtn.textContent = 'Download Selected .ts';
    downloadOneBtn.addEventListener('click', () => {
      const current = this.generatedFiles.find(
        (f) => f.fileName === this.activeFile,
      );
      if (!current) return;
      downloadTextFile(current.fileName, current.content);
      this.setStatus(`Downloaded ${current.fileName}.`);
    });

    this.statusText = document.createElement('span');
    this.statusText.className = 'editor-export-status outlined-text';

    bottomRow.append(copyBtn, downloadOneBtn, this.statusText);
    modal.append(
      header,
      note,
      topActions,
      this.tabRow,
      this.codeBox,
      bottomRow,
    );
    this.backdrop.appendChild(modal);
    mount.appendChild(this.backdrop);
  }

  public open(snapshot: GameConfigSnapshot): void {
    this.snapshot = snapshot;
    this.generatedFiles = generateAllValueFiles(snapshot);
    this.renderTabsAndCode();
    this.setStatus('');
    this.backdrop.hidden = false;
  }

  public close(): void {
    this.backdrop.hidden = true;
  }

  public destroy(): void {
    this.backdrop.remove();
  }

  private refreshFromCurrent(): void {
    const snap = configStore.getDraftSnapshot();
    this.snapshot = snap;
    this.generatedFiles = generateAllValueFiles(snap);
    this.renderTabsAndCode();
  }

  private renderTabsAndCode(): void {
    this.tabRow.replaceChildren();

    for (const file of this.generatedFiles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        file.fileName === this.activeFile
          ? 'editor-export-tab is-active outlined-text'
          : 'editor-export-tab outlined-text';
      btn.textContent = file.repoPath;
      btn.addEventListener('click', () => {
        this.activeFile = file.fileName;
        this.renderTabsAndCode();
      });
      this.tabRow.appendChild(btn);
    }

    const current =
      this.generatedFiles.find((f) => f.fileName === this.activeFile) ??
      this.generatedFiles[0];
    this.codeBox.value = current ? current.content : '';
  }

  private setStatus(msg: string): void {
    this.statusText.textContent = msg;
  }
}

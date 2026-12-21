import { configStore, type GameConfigSnapshot } from '../data/configStore';
import {
  generateAllValueFiles,
  type GeneratedValueFile,
} from './configCodegen';

export interface SaveCapabilities {
  readonly canWriteRepoFiles: boolean;
}

export interface SaveCommitResult {
  readonly savedToBrowser: boolean;
  readonly writtenToDisk: boolean;
  readonly message: string;
}

/**
 * Probes whether the local Vite dev server editor save endpoint is available.
 * On GitHub Pages or file:// static hosting this safely resolves to { canWriteRepoFiles: false }.
 */
export async function detectSaveCapabilities(): Promise<SaveCapabilities> {
  if (
    typeof window === 'undefined' ||
    (window.location.protocol !== 'http:' && window.location.protocol !== 'https:')
  ) {
    return { canWriteRepoFiles: false };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1200);
    const res = await fetch('/__editor/capabilities', {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return { canWriteRepoFiles: false };
    }
    const data = (await res.json()) as { canWriteRepoFiles?: unknown };
    return { canWriteRepoFiles: data.canWriteRepoFiles === true };
  } catch {
    return { canWriteRepoFiles: false };
  }
}

/**
 * Commits the current Creative Mode draft to the Saved Configuration:
 * 1. Always commits to configStore (localStorage) so index.html uses the saved values immediately.
 * 2. When running under the local Vite dev server, also writes values/*.ts directly to disk.
 * 3. On static hosting (GitHub Pages / file://), clearly instructs the user to export values/*.ts.
 */
export async function commitDraftConfiguration(
  capabilities: SaveCapabilities,
): Promise<SaveCommitResult> {
  const savedSnapshot = configStore.commitDraftToSaved();

  if (!capabilities.canWriteRepoFiles) {
    return {
      savedToBrowser: true,
      writtenToDisk: false,
      message:
        'Saved for normal game in this browser. Static hosting cannot write repo files — use Export to download values/*.ts for GitHub.',
    };
  }

  try {
    const files = generateAllValueFiles(savedSnapshot);
    const payload: Record<string, string> = {};
    for (const file of files) {
      payload[file.fileName] = file.content;
    }

    const res = await fetch('/__editor/save-values', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload }),
    });

    if (!res.ok) {
      return {
        savedToBrowser: true,
        writtenToDisk: false,
        message:
          'Saved for this browser, but writing values/*.ts failed. Use Export to download the files.',
      };
    }

    return {
      savedToBrowser: true,
      writtenToDisk: true,
      message: 'Saved! Updated values/*.ts files and normal game configuration.',
    };
  } catch {
    return {
      savedToBrowser: true,
      writtenToDisk: false,
      message:
        'Saved for this browser (dev server unreachable). Use Export to download values/*.ts.',
    };
  }
}

/** Triggers a browser download for a generated file. */
export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads all 4 generated values/*.ts files sequentially for committing to GitHub. */
export function downloadAllValueFiles(snapshot: GameConfigSnapshot): GeneratedValueFile[] {
  const files = generateAllValueFiles(snapshot);
  files.forEach((file, index) => {
    window.setTimeout(() => {
      downloadTextFile(file.fileName, file.content);
    }, index * 140);
  });
  return files;
}

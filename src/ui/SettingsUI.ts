import {
  UI_SETTINGS_TAB_MOVEMENTS,
  UI_SETTINGS_TAB_SAVES,
  UI_SETTINGS_TITLE,
} from '../../values/ui';
import type { SettingsManager } from '../systems/SettingsManager';
import { createGearIconSvg } from './petalIcon';

export type SettingsTabId = 'saves' | 'movements';

export interface SettingsUIOptions {
  readonly onSave: () => boolean;
  readonly onResetData: () => void;
  readonly onOpen?: () => void;
}

export class SettingsUI {
  private readonly mount: HTMLElement;
  private readonly settings: SettingsManager;
  private readonly options: SettingsUIOptions;
  private readonly unsubscribeSettings: () => void;

  private readonly toggleButton: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly tabButtons = new Map<SettingsTabId, HTMLButtonElement>();
  private readonly savesTabContent: HTMLDivElement;
  private readonly movementsTabContent: HTMLDivElement;

  // Saves tab controls
  private readonly saveButton: HTMLButtonElement;
  private readonly saveFeedback: HTMLSpanElement;
  private readonly resetDataButton: HTMLButtonElement;

  // Movements tab controls
  private readonly keyboardRow: HTMLDivElement;
  private readonly keyboardCheckbox: HTMLButtonElement;
  private readonly speedSlider: HTMLInputElement;
  private readonly speedValueLabel: HTMLSpanElement;

  // In-game reset confirmation modal
  private readonly confirmBackdrop: HTMLDivElement;
  private readonly confirmCloseButton: HTMLButtonElement;
  private readonly confirmCancelButton: HTMLButtonElement;
  private readonly confirmResetButton: HTMLButtonElement;

  private isOpen = false;
  private isConfirmOpen = false;
  private activeTab: SettingsTabId = 'saves';
  private feedbackTimer: number | null = null;

  constructor(
    mount: HTMLElement,
    settings: SettingsManager,
    options: SettingsUIOptions,
  ) {
    this.mount = mount;
    this.settings = settings;
    this.options = options;

    // 1. Grey gear toggle button (matching reference)
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'settings-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Settings');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = UI_SETTINGS_TITLE;
    this.toggleButton.appendChild(createGearIconSvg());
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 2. Main Settings modal panel
    this.panel = document.createElement('section');
    this.panel.className = 'settings-panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', UI_SETTINGS_TITLE);
    this.panel.hidden = true;

    // Header
    const header = document.createElement('div');
    header.className = 'settings-header';

    const title = document.createElement('h2');
    title.className = 'settings-title outlined-text';
    title.textContent = UI_SETTINGS_TITLE;

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'settings-close-btn';
    this.closeButton.setAttribute('aria-label', `Close ${UI_SETTINGS_TITLE}`);
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', this.handleCloseClick);

    header.append(title, this.closeButton);

    // Tab bar
    const tabBar = document.createElement('div');
    tabBar.className = 'settings-tabs';
    tabBar.setAttribute('role', 'tablist');

    const tabs: { id: SettingsTabId; label: string }[] = [
      { id: 'saves', label: UI_SETTINGS_TAB_SAVES },
      { id: 'movements', label: UI_SETTINGS_TAB_MOVEMENTS },
    ];

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'settings-tab-btn outlined-text';
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => this.selectTab(tab.id));
      this.tabButtons.set(tab.id, btn);
      tabBar.appendChild(btn);
    }

    // Body container
    const body = document.createElement('div');
    body.className = 'settings-body';

    // --- Saves Tab ---
    this.savesTabContent = document.createElement('div');
    this.savesTabContent.className = 'settings-tab-content';

    const saveRow = document.createElement('div');
    saveRow.className = 'settings-action-row';

    this.saveButton = document.createElement('button');
    this.saveButton.type = 'button';
    this.saveButton.className = 'settings-action-btn outlined-text';
    this.saveButton.textContent = 'Save';
    this.saveButton.addEventListener('click', this.handleSaveClick);

    this.saveFeedback = document.createElement('span');
    this.saveFeedback.className = 'settings-feedback outlined-text';
    this.saveFeedback.hidden = true;

    saveRow.append(this.saveButton, this.saveFeedback);

    const saveNote = document.createElement('p');
    saveNote.className = 'settings-note outlined-text';
    saveNote.textContent = 'Saves your current inventory, equipped petals, and settings.';

    const resetSection = document.createElement('div');
    resetSection.className = 'settings-group';

    this.resetDataButton = document.createElement('button');
    this.resetDataButton.type = 'button';
    this.resetDataButton.className =
      'settings-action-btn settings-danger-btn outlined-text';
    this.resetDataButton.textContent = 'Reset Data';
    this.resetDataButton.addEventListener('click', this.handleResetRequest);

    const resetNote = document.createElement('p');
    resetNote.className = 'settings-note outlined-text';
    resetNote.textContent =
      'NOTE: Permanently clears all saved progress and resets settings.';

    resetSection.append(this.resetDataButton, resetNote);

    const saveSection = document.createElement('div');
    saveSection.className = 'settings-group';
    saveSection.append(saveRow, saveNote);

    this.savesTabContent.append(saveSection, resetSection);

    // --- Movements Tab ---
    this.movementsTabContent = document.createElement('div');
    this.movementsTabContent.className = 'settings-tab-content';

    const keyboardGroup = document.createElement('div');
    keyboardGroup.className = 'settings-group';

    this.keyboardRow = document.createElement('div');
    this.keyboardRow.className = 'settings-checkbox-row';

    this.keyboardCheckbox = document.createElement('button');
    this.keyboardCheckbox.type = 'button';
    this.keyboardCheckbox.className = 'settings-checkbox';
    this.keyboardCheckbox.setAttribute('role', 'checkbox');
    this.keyboardCheckbox.setAttribute('aria-label', 'Keyboard movements');

    const keyboardLabel = document.createElement('span');
    keyboardLabel.className = 'settings-label outlined-text';
    keyboardLabel.textContent = 'Keyboard movements';

    this.keyboardRow.addEventListener('click', this.handleKeyboardToggle);
    this.keyboardRow.append(this.keyboardCheckbox, keyboardLabel);

    const keyboardNote = document.createElement('p');
    keyboardNote.className = 'settings-note outlined-text';
    keyboardNote.textContent =
      'NOTE: Use WASD or Arrow keys to move. Uncheck for mouse movement.';

    keyboardGroup.append(this.keyboardRow, keyboardNote);

    // Speed slider group
    const speedGroup = document.createElement('div');
    speedGroup.className = 'settings-group';

    const speedHeader = document.createElement('div');
    speedHeader.className = 'settings-slider-header';

    const speedLabel = document.createElement('label');
    speedLabel.className = 'settings-label outlined-text';
    speedLabel.htmlFor = 'settings-speed-slider';
    speedLabel.textContent = 'Speed';

    this.speedValueLabel = document.createElement('span');
    this.speedValueLabel.className = 'settings-slider-value outlined-text';

    speedHeader.append(speedLabel, this.speedValueLabel);

    this.speedSlider = document.createElement('input');
    this.speedSlider.id = 'settings-speed-slider';
    this.speedSlider.type = 'range';
    this.speedSlider.min = '0';
    this.speedSlider.max = '100';
    this.speedSlider.step = '1';
    this.speedSlider.className = 'settings-slider';
    this.speedSlider.setAttribute('aria-label', 'Movement speed percentage');
    this.speedSlider.addEventListener('input', this.handleSpeedInput);

    const speedNote = document.createElement('p');
    speedNote.className = 'settings-note outlined-text';
    speedNote.textContent = 'Multiplies your maximum movement speed (0% to 100%).';

    speedGroup.append(speedHeader, this.speedSlider, speedNote);

    this.movementsTabContent.append(keyboardGroup, speedGroup);

    body.append(this.savesTabContent, this.movementsTabContent);
    this.panel.append(header, tabBar, body);

    // 3. In-game Reset Data Confirmation Popup (same grey style)
    this.confirmBackdrop = document.createElement('div');
    this.confirmBackdrop.className = 'settings-confirm-backdrop';
    this.confirmBackdrop.hidden = true;
    this.confirmBackdrop.addEventListener('click', this.handleBackdropClick);

    const confirmModal = document.createElement('div');
    confirmModal.className = 'settings-confirm-modal';
    confirmModal.setAttribute('role', 'alertdialog');
    confirmModal.setAttribute('aria-modal', 'true');
    confirmModal.setAttribute('aria-label', 'Confirm Reset Data');

    const confirmHeader = document.createElement('div');
    confirmHeader.className = 'settings-header';

    const confirmTitle = document.createElement('h3');
    confirmTitle.className = 'settings-confirm-title outlined-text';
    confirmTitle.textContent = 'Reset Data';

    this.confirmCloseButton = document.createElement('button');
    this.confirmCloseButton.type = 'button';
    this.confirmCloseButton.className = 'settings-close-btn';
    this.confirmCloseButton.setAttribute('aria-label', 'Cancel Reset Data');
    this.confirmCloseButton.textContent = '✕';
    this.confirmCloseButton.addEventListener('click', this.handleConfirmCancel);

    confirmHeader.append(confirmTitle, this.confirmCloseButton);

    const confirmDivider = document.createElement('div');
    confirmDivider.className = 'settings-confirm-divider';

    const confirmBody = document.createElement('div');
    confirmBody.className = 'settings-confirm-body';

    const confirmMessage = document.createElement('p');
    confirmMessage.className = 'settings-confirm-message outlined-text';
    confirmMessage.textContent =
      'Are you sure you want to reset all saved data?';

    const confirmSubnote = document.createElement('p');
    confirmSubnote.className = 'settings-note settings-confirm-note outlined-text';
    confirmSubnote.textContent = 'This action cannot be undone.';

    const confirmActions = document.createElement('div');
    confirmActions.className = 'settings-confirm-actions';

    this.confirmCancelButton = document.createElement('button');
    this.confirmCancelButton.type = 'button';
    this.confirmCancelButton.className = 'settings-action-btn outlined-text';
    this.confirmCancelButton.textContent = 'Cancel';
    this.confirmCancelButton.addEventListener('click', this.handleConfirmCancel);

    this.confirmResetButton = document.createElement('button');
    this.confirmResetButton.type = 'button';
    this.confirmResetButton.className =
      'settings-action-btn settings-danger-btn outlined-text';
    this.confirmResetButton.textContent = 'Reset';
    this.confirmResetButton.addEventListener('click', this.handleConfirmReset);

    confirmActions.append(this.confirmCancelButton, this.confirmResetButton);
    confirmBody.append(confirmMessage, confirmSubnote, confirmActions);
    confirmModal.append(confirmHeader, confirmDivider, confirmBody);
    this.confirmBackdrop.appendChild(confirmModal);

    this.mount.append(this.toggleButton, this.panel, this.confirmBackdrop);

    this.unsubscribeSettings = this.settings.subscribe(() => {
      this.syncFromSettings();
    });

    this.selectTab(this.activeTab);
    this.syncFromSettings();
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public isSettingsOpen(): boolean {
    return this.isOpen || this.isConfirmOpen;
  }

  public open(): void {
    if (this.isOpen) {
      return;
    }
    this.options.onOpen?.();
    this.isOpen = true;
    this.panel.hidden = false;
    this.toggleButton.setAttribute('aria-expanded', 'true');
    this.toggleButton.classList.add('is-active');
    this.syncFromSettings();
  }

  public close(): void {
    this.closeConfirm();
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.panel.hidden = true;
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.classList.remove('is-active');
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public destroy(): void {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    this.unsubscribeSettings();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.closeButton.removeEventListener('click', this.handleCloseClick);
    this.saveButton.removeEventListener('click', this.handleSaveClick);
    this.resetDataButton.removeEventListener('click', this.handleResetRequest);
    this.keyboardRow.removeEventListener('click', this.handleKeyboardToggle);
    this.speedSlider.removeEventListener('input', this.handleSpeedInput);
    this.confirmBackdrop.removeEventListener('click', this.handleBackdropClick);
    this.confirmCloseButton.removeEventListener('click', this.handleConfirmCancel);
    this.confirmCancelButton.removeEventListener('click', this.handleConfirmCancel);
    this.confirmResetButton.removeEventListener('click', this.handleConfirmReset);
    this.toggleButton.remove();
    this.panel.remove();
    this.confirmBackdrop.remove();
  }

  private selectTab(tabId: SettingsTabId): void {
    this.activeTab = tabId;

    for (const [id, btn] of this.tabButtons.entries()) {
      const isSelected = id === tabId;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    }

    this.savesTabContent.hidden = tabId !== 'saves';
    this.movementsTabContent.hidden = tabId !== 'movements';
  }

  private syncFromSettings(): void {
    const keyboardEnabled = this.settings.isKeyboardMovementEnabled();
    this.keyboardCheckbox.classList.toggle('is-checked', keyboardEnabled);
    this.keyboardCheckbox.setAttribute('aria-checked', String(keyboardEnabled));

    const speedPercent = this.settings.getSpeedPercent();
    this.speedSlider.value = String(speedPercent);
    this.speedSlider.style.setProperty('--slider-fill', `${speedPercent}%`);
    this.speedValueLabel.textContent = `${speedPercent}%`;
  }

  private showFeedback(message: string): void {
    this.saveFeedback.textContent = message;
    this.saveFeedback.hidden = false;

    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.feedbackTimer = window.setTimeout(() => {
      this.saveFeedback.hidden = true;
      this.feedbackTimer = null;
    }, 2000);
  }

  private openConfirm(): void {
    this.isConfirmOpen = true;
    this.confirmBackdrop.hidden = false;
  }

  private closeConfirm(): void {
    this.isConfirmOpen = false;
    this.confirmBackdrop.hidden = true;
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleSaveClick = (): void => {
    const saved = this.options.onSave();
    this.showFeedback(saved ? 'Saved!' : 'Save disabled');
  };

  private readonly handleResetRequest = (): void => {
    this.openConfirm();
  };

  private readonly handleConfirmCancel = (): void => {
    this.closeConfirm();
  };

  private readonly handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === this.confirmBackdrop) {
      this.closeConfirm();
    }
  };

  private readonly handleConfirmReset = (): void => {
    this.closeConfirm();
    this.options.onResetData();
    this.showFeedback('Data reset!');
  };

  private readonly handleKeyboardToggle = (): void => {
    const next = !this.settings.isKeyboardMovementEnabled();
    this.settings.setKeyboardMovementEnabled(next);
  };

  private readonly handleSpeedInput = (): void => {
    const value = Number(this.speedSlider.value);
    this.settings.setSpeedPercent(value);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') {
      return;
    }
    if (this.isConfirmOpen) {
      event.preventDefault();
      this.closeConfirm();
    } else if (this.isOpen) {
      event.preventDefault();
      this.close();
    }
  };
}

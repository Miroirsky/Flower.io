import { RARITY_META } from '../data/rarities';
import type {
  MultiplayerManager,
  MultiplayerUISnapshot,
  ToastNotification,
} from '../net/MultiplayerManager';
import {
  generateRandomJoinCode,
  MAX_PLAYER_LIMIT,
  MAX_PLAYER_NAME_LENGTH,
  MAX_SERVER_NAME_LENGTH,
  MIN_PLAYER_LIMIT,
  normalizeJoinCode,
} from '../net/protocol';
import { createMultiplayerIconSvg, createPetalIconSvg } from './petalIcon';

export type MultiplayerTabId = 'servers' | 'host' | 'party';

export interface MultiplayerUIOptions {
  readonly onOpen?: () => void;
}

const MULTIPLAYER_TOGGLE_KEY = 'm';

export class MultiplayerUI {
  private readonly mount: HTMLElement;
  private readonly manager: MultiplayerManager;
  private readonly options: MultiplayerUIOptions;
  private readonly unsubscribeManager: () => void;

  // Toggle button
  private readonly toggleButton: HTMLButtonElement;
  private readonly toggleBadge: HTMLSpanElement;

  // Modal panel
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly tabButtons = new Map<MultiplayerTabId, HTMLButtonElement>();
  private readonly partyTabBadge: HTMLSpanElement;
  private readonly serversTab: HTMLDivElement;
  private readonly hostTab: HTMLDivElement;
  private readonly partyTab: HTMLDivElement;
  private readonly errorBanner: HTMLDivElement;

  // Servers tab elements
  private readonly currentServerBanner: HTMLDivElement;
  private readonly playerNameInput: HTMLInputElement;
  private readonly joinCodeInput: HTMLInputElement;
  private readonly joinPasswordInput: HTMLInputElement;
  private readonly joinButton: HTMLButtonElement;
  private readonly refreshServersButton: HTMLButtonElement;
  private readonly serverListContainer: HTMLDivElement;

  // Host tab elements
  private readonly hostStatusBanner: HTMLDivElement;
  private readonly hostServerNameInput: HTMLInputElement;
  private readonly hostJoinCodeInput: HTMLInputElement;
  private readonly hostRandomCodeBtn: HTMLButtonElement;
  private readonly hostCopyCodeBtn: HTMLButtonElement;
  private readonly hostPlayerLimitSlider: HTMLInputElement;
  private readonly hostPlayerLimitValue: HTMLSpanElement;
  private readonly hostPublicCheckbox: HTMLButtonElement;
  private readonly hostPasswordInput: HTMLInputElement;
  private readonly hostSpawnRateSlider: HTMLInputElement;
  private readonly hostSpawnRateValue: HTMLSpanElement;
  private readonly hostPrimaryBtn: HTMLButtonElement;
  private readonly hostStopBtn: HTMLButtonElement;
  private readonly hostPlayersSection: HTMLDivElement;
  private readonly hostPlayersList: HTMLDivElement;

  // Party tab elements
  private readonly partyContent: HTMLDivElement;

  // Live HUD overlays
  private readonly statusHud: HTMLDivElement;
  private readonly statusHudTitle: HTMLSpanElement;
  private readonly statusHudMeta: HTMLSpanElement;
  private readonly statusHudCopyBtn: HTMLButtonElement;
  private readonly partyHud: HTMLDivElement;
  private readonly inviteBannersContainer: HTMLDivElement;
  private readonly toastContainer: HTMLDivElement;

  private isOpen = false;
  private hostFormDirty = false;
  private lastSnapshot: MultiplayerUISnapshot;
  private pendingLockedJoinCode: string | null = null;

  constructor(
    mount: HTMLElement,
    manager: MultiplayerManager,
    options: MultiplayerUIOptions = {},
  ) {
    this.mount = mount;
    this.manager = manager;
    this.options = options;
    this.lastSnapshot = manager.getUISnapshot();

    // 1. Toggle button (bottom-left above Craft)
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'mp-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Multiplayer');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = 'Multiplayer [M]';
    this.toggleButton.appendChild(createMultiplayerIconSvg());

    const keyLabel = document.createElement('span');
    keyLabel.className = 'inventory-toggle-key';
    keyLabel.textContent = '[M]';
    this.toggleButton.appendChild(keyLabel);

    this.toggleBadge = document.createElement('span');
    this.toggleBadge.className = 'mp-toggle-badge';
    this.toggleBadge.hidden = true;
    this.toggleButton.appendChild(this.toggleBadge);

    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 2. Main Modal Panel
    this.panel = document.createElement('section');
    this.panel.className = 'mp-panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Multiplayer');
    this.panel.hidden = true;

    const header = document.createElement('div');
    header.className = 'mp-header';

    const title = document.createElement('h2');
    title.className = 'mp-title outlined-text';
    title.textContent = 'Multiplayer';

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'mp-close-btn';
    this.closeButton.setAttribute('aria-label', 'Close Multiplayer');
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', () => this.close());

    header.append(title, this.closeButton);

    // Tabs
    const tabBar = document.createElement('div');
    tabBar.className = 'mp-tabs';
    tabBar.setAttribute('role', 'tablist');

    this.partyTabBadge = document.createElement('span');
    this.partyTabBadge.className = 'mp-tab-badge';
    this.partyTabBadge.hidden = true;

    const tabDefs: { id: MultiplayerTabId; label: string }[] = [
      { id: 'servers', label: 'Servers' },
      { id: 'host', label: 'Host' },
      { id: 'party', label: 'Party' },
    ];
    for (const tab of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-tab-btn outlined-text';
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      if (tab.id === 'party') {
        btn.appendChild(this.partyTabBadge);
      }
      btn.addEventListener('click', () => this.selectTab(tab.id));
      this.tabButtons.set(tab.id, btn);
      tabBar.appendChild(btn);
    }

    this.errorBanner = document.createElement('div');
    this.errorBanner.className = 'mp-error-banner outlined-text';
    this.errorBanner.hidden = true;

    const body = document.createElement('div');
    body.className = 'mp-body';

    // =========================================================================
    // SERVERS TAB
    // =========================================================================
    this.serversTab = document.createElement('div');
    this.serversTab.className = 'mp-tab-content';

    this.currentServerBanner = document.createElement('div');
    this.currentServerBanner.className = 'mp-current-banner';
    this.currentServerBanner.hidden = true;

    // Player name row
    const nameGroup = document.createElement('div');
    nameGroup.className = 'mp-section';

    const nameLabel = document.createElement('label');
    nameLabel.className = 'mp-field-label outlined-text';
    nameLabel.textContent = 'Your Name';

    this.playerNameInput = document.createElement('input');
    this.playerNameInput.type = 'text';
    this.playerNameInput.className = 'mp-input';
    this.playerNameInput.maxLength = MAX_PLAYER_NAME_LENGTH;
    this.playerNameInput.placeholder = 'Enter your name...';
    this.playerNameInput.value = this.lastSnapshot.playerName;
    this.playerNameInput.addEventListener('change', () => {
      this.manager.setPlayerName(this.playerNameInput.value);
    });
    this.playerNameInput.addEventListener('blur', () => {
      this.manager.setPlayerName(this.playerNameInput.value);
    });

    nameGroup.append(nameLabel, this.playerNameInput);

    // Join by Code row
    const joinGroup = document.createElement('div');
    joinGroup.className = 'mp-section';

    const joinLabel = document.createElement('label');
    joinLabel.className = 'mp-field-label outlined-text';
    joinLabel.textContent = 'Join by Code';

    const joinRow = document.createElement('div');
    joinRow.className = 'mp-inline-row';

    this.joinCodeInput = document.createElement('input');
    this.joinCodeInput.type = 'text';
    this.joinCodeInput.className = 'mp-input mp-code-input';
    this.joinCodeInput.maxLength = 16;
    this.joinCodeInput.placeholder = 'JOIN CODE';
    this.joinCodeInput.addEventListener('input', () => {
      this.joinCodeInput.value = normalizeJoinCode(this.joinCodeInput.value);
    });
    this.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        void this.handleDirectJoin();
      }
    });

    this.joinPasswordInput = document.createElement('input');
    this.joinPasswordInput.type = 'password';
    this.joinPasswordInput.className = 'mp-input mp-pw-input';
    this.joinPasswordInput.maxLength = 32;
    this.joinPasswordInput.placeholder = 'Password (optional)';
    this.joinPasswordInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        void this.handleDirectJoin();
      }
    });

    this.joinButton = document.createElement('button');
    this.joinButton.type = 'button';
    this.joinButton.className = 'mp-btn mp-btn-primary outlined-text';
    this.joinButton.textContent = 'Join';
    this.joinButton.addEventListener('click', () => {
      void this.handleDirectJoin();
    });

    joinRow.append(this.joinCodeInput, this.joinPasswordInput, this.joinButton);
    joinGroup.append(joinLabel, joinRow);

    // Server Browser list
    const listGroup = document.createElement('div');
    listGroup.className = 'mp-section mp-list-section';

    const listHeader = document.createElement('div');
    listHeader.className = 'mp-section-header';

    const listTitle = document.createElement('span');
    listTitle.className = 'mp-field-label outlined-text';
    listTitle.textContent = 'Available Servers';

    this.refreshServersButton = document.createElement('button');
    this.refreshServersButton.type = 'button';
    this.refreshServersButton.className = 'mp-btn mp-btn-small outlined-text';
    this.refreshServersButton.textContent = 'Refresh';
    this.refreshServersButton.addEventListener('click', () => {
      this.manager.refreshServerList();
    });

    listHeader.append(listTitle, this.refreshServersButton);

    this.serverListContainer = document.createElement('div');
    this.serverListContainer.className = 'mp-server-list';

    listGroup.append(listHeader, this.serverListContainer);
    this.serversTab.append(
      this.currentServerBanner,
      nameGroup,
      joinGroup,
      listGroup,
    );

    // =========================================================================
    // HOST TAB
    // =========================================================================
    this.hostTab = document.createElement('div');
    this.hostTab.className = 'mp-tab-content';

    this.hostStatusBanner = document.createElement('div');
    this.hostStatusBanner.className = 'mp-host-status';
    this.hostStatusBanner.hidden = true;

    const hostForm = document.createElement('div');
    hostForm.className = 'mp-host-form';

    // Server Name
    const srvNameField = document.createElement('div');
    srvNameField.className = 'mp-field';
    const srvNameLabel = document.createElement('label');
    srvNameLabel.className = 'mp-field-label outlined-text';
    srvNameLabel.textContent = 'Server Name';
    this.hostServerNameInput = document.createElement('input');
    this.hostServerNameInput.type = 'text';
    this.hostServerNameInput.className = 'mp-input';
    this.hostServerNameInput.maxLength = MAX_SERVER_NAME_LENGTH;
    this.hostServerNameInput.addEventListener('input', () => {
      this.hostFormDirty = true;
    });
    srvNameField.append(srvNameLabel, this.hostServerNameInput);

    // Join Code
    const codeField = document.createElement('div');
    codeField.className = 'mp-field';
    const codeLabel = document.createElement('label');
    codeLabel.className = 'mp-field-label outlined-text';
    codeLabel.textContent = 'Join Code';
    const codeRow = document.createElement('div');
    codeRow.className = 'mp-inline-row';

    this.hostJoinCodeInput = document.createElement('input');
    this.hostJoinCodeInput.type = 'text';
    this.hostJoinCodeInput.className = 'mp-input mp-code-input';
    this.hostJoinCodeInput.maxLength = 16;
    this.hostJoinCodeInput.addEventListener('input', () => {
      this.hostJoinCodeInput.value = normalizeJoinCode(
        this.hostJoinCodeInput.value,
      );
      this.hostFormDirty = true;
    });

    this.hostRandomCodeBtn = document.createElement('button');
    this.hostRandomCodeBtn.type = 'button';
    this.hostRandomCodeBtn.className = 'mp-btn mp-btn-small outlined-text';
    this.hostRandomCodeBtn.textContent = 'Random';
    this.hostRandomCodeBtn.addEventListener('click', () => {
      this.hostJoinCodeInput.value = generateRandomJoinCode(6);
      this.hostFormDirty = true;
    });

    this.hostCopyCodeBtn = document.createElement('button');
    this.hostCopyCodeBtn.type = 'button';
    this.hostCopyCodeBtn.className = 'mp-btn mp-btn-small outlined-text';
    this.hostCopyCodeBtn.textContent = 'Copy';
    this.hostCopyCodeBtn.addEventListener('click', () => {
      this.copyTextToClipboard(
        normalizeJoinCode(this.hostJoinCodeInput.value),
        this.hostCopyCodeBtn,
      );
    });

    codeRow.append(
      this.hostJoinCodeInput,
      this.hostRandomCodeBtn,
      this.hostCopyCodeBtn,
    );
    codeField.append(codeLabel, codeRow);

    // Player Limit slider
    const limitField = document.createElement('div');
    limitField.className = 'mp-field';
    const limitHeader = document.createElement('div');
    limitHeader.className = 'mp-slider-header';
    const limitLabel = document.createElement('span');
    limitLabel.className = 'mp-field-label outlined-text';
    limitLabel.textContent = 'Player Limit';
    this.hostPlayerLimitValue = document.createElement('span');
    this.hostPlayerLimitValue.className = 'mp-slider-value outlined-text';
    limitHeader.append(limitLabel, this.hostPlayerLimitValue);

    this.hostPlayerLimitSlider = document.createElement('input');
    this.hostPlayerLimitSlider.type = 'range';
    this.hostPlayerLimitSlider.className = 'mp-slider';
    this.hostPlayerLimitSlider.min = String(MIN_PLAYER_LIMIT);
    this.hostPlayerLimitSlider.max = String(MAX_PLAYER_LIMIT);
    this.hostPlayerLimitSlider.step = '1';
    this.hostPlayerLimitSlider.addEventListener('input', () => {
      this.hostFormDirty = true;
      this.syncHostSliderDisplays();
    });
    limitField.append(limitHeader, this.hostPlayerLimitSlider);

    // Enemy Spawn Rate slider
    const spawnField = document.createElement('div');
    spawnField.className = 'mp-field';
    const spawnHeader = document.createElement('div');
    spawnHeader.className = 'mp-slider-header';
    const spawnLabel = document.createElement('span');
    spawnLabel.className = 'mp-field-label outlined-text';
    spawnLabel.textContent = 'Enemy Spawn Rate';
    this.hostSpawnRateValue = document.createElement('span');
    this.hostSpawnRateValue.className = 'mp-slider-value outlined-text';
    spawnHeader.append(spawnLabel, this.hostSpawnRateValue);

    this.hostSpawnRateSlider = document.createElement('input');
    this.hostSpawnRateSlider.type = 'range';
    this.hostSpawnRateSlider.className = 'mp-slider';
    this.hostSpawnRateSlider.min = '0.25';
    this.hostSpawnRateSlider.max = '3';
    this.hostSpawnRateSlider.step = '0.25';
    this.hostSpawnRateSlider.addEventListener('input', () => {
      this.hostFormDirty = true;
      this.syncHostSliderDisplays();
    });
    spawnField.append(spawnHeader, this.hostSpawnRateSlider);

    // Public toggle + Password
    const publicRow = document.createElement('div');
    publicRow.className = 'mp-checkbox-row';
    this.hostPublicCheckbox = document.createElement('button');
    this.hostPublicCheckbox.type = 'button';
    this.hostPublicCheckbox.className = 'mp-checkbox';
    this.hostPublicCheckbox.setAttribute('role', 'checkbox');
    const publicLabel = document.createElement('span');
    publicLabel.className = 'mp-checkbox-label outlined-text';
    publicLabel.textContent = 'Public Server (show in Servers menu)';
    publicRow.addEventListener('click', () => {
      const checked = !this.hostPublicCheckbox.classList.contains('is-checked');
      this.hostPublicCheckbox.classList.toggle('is-checked', checked);
      this.hostPublicCheckbox.setAttribute('aria-checked', String(checked));
      this.hostFormDirty = true;
    });
    publicRow.append(this.hostPublicCheckbox, publicLabel);

    const pwField = document.createElement('div');
    pwField.className = 'mp-field';
    const pwLabel = document.createElement('label');
    pwLabel.className = 'mp-field-label outlined-text';
    pwLabel.textContent = 'Password (optional)';
    this.hostPasswordInput = document.createElement('input');
    this.hostPasswordInput.type = 'text';
    this.hostPasswordInput.className = 'mp-input';
    this.hostPasswordInput.maxLength = 32;
    this.hostPasswordInput.placeholder = 'Leave blank for open server';
    this.hostPasswordInput.addEventListener('input', () => {
      this.hostFormDirty = true;
    });
    pwField.append(pwLabel, this.hostPasswordInput);

    // Host actions
    const hostActions = document.createElement('div');
    hostActions.className = 'mp-action-row';

    this.hostPrimaryBtn = document.createElement('button');
    this.hostPrimaryBtn.type = 'button';
    this.hostPrimaryBtn.className = 'mp-btn mp-btn-primary outlined-text';
    this.hostPrimaryBtn.textContent = 'Start Hosting';
    this.hostPrimaryBtn.addEventListener('click', () => {
      void this.handleHostPrimaryAction();
    });

    this.hostStopBtn = document.createElement('button');
    this.hostStopBtn.type = 'button';
    this.hostStopBtn.className = 'mp-btn mp-btn-danger outlined-text';
    this.hostStopBtn.textContent = 'Stop Hosting';
    this.hostStopBtn.hidden = true;
    this.hostStopBtn.addEventListener('click', () => {
      this.manager.disconnectToSolo();
    });

    hostActions.append(this.hostPrimaryBtn, this.hostStopBtn);

    hostForm.append(
      srvNameField,
      codeField,
      limitField,
      spawnField,
      publicRow,
      pwField,
      hostActions,
    );

    // Connected Players (Host only)
    this.hostPlayersSection = document.createElement('div');
    this.hostPlayersSection.className = 'mp-section';
    this.hostPlayersSection.hidden = true;

    const hostPlayersLabel = document.createElement('div');
    hostPlayersLabel.className = 'mp-field-label outlined-text';
    hostPlayersLabel.textContent = 'Connected Players';

    this.hostPlayersList = document.createElement('div');
    this.hostPlayersList.className = 'mp-roster-list';

    this.hostPlayersSection.append(hostPlayersLabel, this.hostPlayersList);
    this.hostTab.append(this.hostStatusBanner, hostForm, this.hostPlayersSection);

    // =========================================================================
    // PARTY TAB
    // =========================================================================
    this.partyTab = document.createElement('div');
    this.partyTab.className = 'mp-tab-content';

    this.partyContent = document.createElement('div');
    this.partyContent.className = 'mp-party-content';
    this.partyTab.appendChild(this.partyContent);

    body.append(this.serversTab, this.hostTab, this.partyTab);
    this.panel.append(header, tabBar, this.errorBanner, body);

    // =========================================================================
    // LIVE HUD OVERLAYS (Status Pill, Party Widget, Invite Banners, Toasts)
    // =========================================================================
    this.statusHud = document.createElement('div');
    this.statusHud.className = 'mp-status-hud';
    this.statusHud.hidden = true;

    const statusInfo = document.createElement('div');
    statusInfo.className = 'mp-status-hud-info';

    this.statusHudTitle = document.createElement('span');
    this.statusHudTitle.className = 'mp-status-hud-title outlined-text';

    this.statusHudMeta = document.createElement('span');
    this.statusHudMeta.className = 'mp-status-hud-meta outlined-text';

    statusInfo.append(this.statusHudTitle, this.statusHudMeta);

    this.statusHudCopyBtn = document.createElement('button');
    this.statusHudCopyBtn.type = 'button';
    this.statusHudCopyBtn.className = 'mp-status-copy-btn outlined-text';
    this.statusHudCopyBtn.title = 'Copy Join Code';
    this.statusHudCopyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const code = this.lastSnapshot.serverInfo?.joinCode ?? '';
      if (code) {
        this.copyTextToClipboard(code, this.statusHudCopyBtn);
      }
    });

    this.statusHud.addEventListener('click', () => {
      this.open();
    });
    this.statusHud.append(statusInfo, this.statusHudCopyBtn);

    this.partyHud = document.createElement('div');
    this.partyHud.className = 'mp-party-hud';
    this.partyHud.hidden = true;

    this.inviteBannersContainer = document.createElement('div');
    this.inviteBannersContainer.className = 'mp-invite-banners';

    this.toastContainer = document.createElement('div');
    this.toastContainer.className = 'mp-toast-container';

    this.mount.append(
      this.toggleButton,
      this.panel,
      this.statusHud,
      this.partyHud,
      this.inviteBannersContainer,
      this.toastContainer,
    );

    this.populateHostFormFromConfig(this.lastSnapshot.hostConfig);
    this.selectTab('servers');

    this.unsubscribeManager = this.manager.subscribe(() => {
      this.render();
    });
    window.addEventListener('keydown', this.handleKeyDown);
    this.render();
  }

  public isMultiplayerOpen(): boolean {
    return this.isOpen;
  }

  public open(tab?: MultiplayerTabId): void {
    if (tab) {
      this.selectTab(tab);
    }
    if (this.isOpen) {
      return;
    }
    this.options.onOpen?.();
    this.isOpen = true;
    this.panel.hidden = false;
    this.toggleButton.setAttribute('aria-expanded', 'true');
    this.toggleButton.classList.add('is-active');
    this.manager.refreshServerList();
    this.render();
  }

  public close(): void {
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

  public showToast(toast: ToastNotification): void {
    const el = document.createElement('div');
    el.className = `mp-toast mp-toast-${toast.tone} outlined-text`;
    if (toast.petalIcon) {
      el.classList.add('mp-toast-with-icon');
      const iconBadge = document.createElement('div');
      iconBadge.className = 'mp-toast-petal-icon';
      const rarityMeta = RARITY_META[toast.petalIcon.rarity];
      if (rarityMeta) {
        iconBadge.style.backgroundColor = rarityMeta.cardFill;
        iconBadge.style.borderColor = rarityMeta.cardBorder;
      }
      iconBadge.appendChild(
        createPetalIconSvg(toast.petalIcon.petalId, 21, toast.petalIcon.rarity),
      );

      const textEl = document.createElement('span');
      textEl.className = 'mp-toast-text';
      textEl.textContent = toast.message;

      el.append(iconBadge, textEl);
    } else {
      el.textContent = toast.message;
    }
    this.toastContainer.appendChild(el);

    while (this.toastContainer.children.length > 5) {
      this.toastContainer.firstElementChild?.remove();
    }

    window.setTimeout(() => {
      el.classList.add('is-fading');
      window.setTimeout(() => {
        el.remove();
      }, 320);
    }, 3600);
  }

  public destroy(): void {
    this.unsubscribeManager();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.toggleButton.remove();
    this.panel.remove();
    this.statusHud.remove();
    this.partyHud.remove();
    this.inviteBannersContainer.remove();
    this.toastContainer.remove();
  }

  private selectTab(tabId: MultiplayerTabId): void {
    for (const [id, btn] of this.tabButtons) {
      const selected = id === tabId;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
    this.serversTab.hidden = tabId !== 'servers';
    this.hostTab.hidden = tabId !== 'host';
    this.partyTab.hidden = tabId !== 'party';
    if (tabId === 'servers') {
      this.manager.refreshServerList();
    }
    this.render();
  }

  private render(): void {
    const snap = this.manager.getUISnapshot();
    this.lastSnapshot = snap;

    // 1. Toggle button & tab badges
    const inviteCount = snap.incomingInvites.length;
    if (inviteCount > 0) {
      this.toggleBadge.hidden = false;
      this.toggleBadge.textContent = String(inviteCount);
      this.toggleBadge.classList.add('is-invite');
      this.partyTabBadge.hidden = false;
      this.partyTabBadge.textContent = String(inviteCount);
    } else if (snap.mode === 'host' || snap.mode === 'client') {
      this.toggleBadge.hidden = false;
      this.toggleBadge.textContent = String(snap.players.length);
      this.toggleBadge.classList.remove('is-invite');
      this.partyTabBadge.hidden = true;
    } else {
      this.toggleBadge.hidden = true;
      this.partyTabBadge.hidden = true;
    }

    // 2. Live HUD Overlays (always updated even when panel is closed)
    this.renderStatusHud(snap);
    this.renderPartyHud(snap);
    this.renderInviteBanners(snap);

    if (!this.isOpen) {
      return;
    }

    // 3. Error banner
    if (snap.lastError) {
      this.errorBanner.hidden = false;
      this.errorBanner.textContent = snap.lastError;
    } else {
      this.errorBanner.hidden = true;
    }

    // 4. Sync name input if not focused
    if (document.activeElement !== this.playerNameInput) {
      this.playerNameInput.value = snap.playerName;
    }

    // 5. Render active tab content
    this.renderCurrentServerBanner(snap);
    this.renderServerList(snap);
    this.renderHostTab(snap);
    this.renderPartyTab(snap);
  }

  private renderStatusHud(snap: MultiplayerUISnapshot): void {
    if (!snap.serverInfo || (snap.mode !== 'host' && snap.mode !== 'client')) {
      this.statusHud.hidden = true;
      return;
    }
    this.statusHud.hidden = false;
    const tel = snap.telemetry;
    const roleTag = snap.mode === 'host' ? 'HOST' : 'ONLINE';

    let extraPart = '';
    if (snap.mode === 'client') {
      let connLabel: string | null = null;
      if (snap.connectionKind === 'local') {
        connLabel = 'Local';
      } else if (tel.bridgedViaPeerId) {
        connLabel = 'Mesh-Bridge';
      } else if (tel.fastChannelActive) {
        connLabel = tel.meshPeerCount > 0 ? `P2P UDP • Mesh ${tel.meshPeerCount}` : 'P2P UDP';
      } else if (snap.connectionKind === 'peerjs') {
        connLabel = tel.meshPeerCount > 0 ? `P2P • Mesh ${tel.meshPeerCount}` : 'P2P';
      } else if (snap.connectionKind === 'relay') {
        connLabel = tel.upgradingToP2P ? 'Relay ↑P2P' : 'Relay';
      }

      if (tel.helperTargetCount > 0 && connLabel) {
        connLabel += ` • Boost +${tel.helperTargetCount}`;
      }

      const pingLabel =
        snap.pingMs !== null
          ? tel.jitterMs !== null && tel.jitterMs > 0
            ? `${snap.pingMs}ms ±${tel.jitterMs}`
            : `${snap.pingMs}ms`
          : null;

      if (pingLabel && connLabel) {
        extraPart = ` • ${pingLabel} (${connLabel})`;
      } else if (pingLabel) {
        extraPart = ` • ${pingLabel}`;
      } else if (connLabel) {
        extraPart = ` • ${connLabel}`;
      }
    } else if (snap.mode === 'host') {
      const parts: string[] = [];
      if (tel.directPeerCount > 0) {
        parts.push(`${tel.directPeerCount} P2P`);
      }
      if (tel.relayPeerCount > 0) {
        parts.push(`${tel.relayPeerCount} Relay`);
      }
      if (tel.helperTargetCount > 0) {
        parts.push(`Mesh Offload ${tel.helperTargetCount}`);
      }
      if (parts.length > 0) {
        extraPart = ` • ${parts.join(' • ')}`;
      }
    }

    this.statusHudTitle.textContent = snap.serverInfo.serverName;
    this.statusHudMeta.textContent = `${roleTag} • ${snap.serverInfo.playerCount}/${snap.serverInfo.playerLimit}${extraPart}`;
    if (!this.statusHudCopyBtn.dataset.copied) {
      this.statusHudCopyBtn.textContent = snap.serverInfo.joinCode;
    }
  }

  private renderPartyHud(snap: MultiplayerUISnapshot): void {
    if (!snap.localParty || (snap.mode !== 'host' && snap.mode !== 'client')) {
      this.partyHud.hidden = true;
      return;
    }
    this.partyHud.hidden = false;
    this.partyHud.replaceChildren();

    const header = document.createElement('div');
    header.className = 'mp-party-hud-header outlined-text';
    header.textContent = `Party (${snap.localParty.memberIds.length})`;
    this.partyHud.appendChild(header);

    const playerById = new Map(snap.players.map((p) => [p.id, p]));
    for (const memberId of snap.localParty.memberIds) {
      const p = playerById.get(memberId);
      if (!p) {
        continue;
      }
      const row = document.createElement('div');
      row.className = 'mp-party-hud-member';

      const nameLine = document.createElement('div');
      nameLine.className = 'mp-party-hud-name outlined-text';
      const isLeader = snap.localParty.leaderId === memberId;
      nameLine.textContent = `${isLeader ? '★ ' : ''}${p.name}${p.isLocal ? ' (You)' : ''}`;
      if (isLeader) {
        nameLine.classList.add('is-leader');
      }

      const barTrack = document.createElement('div');
      barTrack.className = 'mp-mini-hp-track';
      const barFill = document.createElement('div');
      barFill.className = 'mp-mini-hp-fill';
      const pct = p.maxHp > 0 ? Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) : 0;
      barFill.style.width = `${pct}%`;
      if (!p.alive) {
        barFill.classList.add('is-dead');
      }
      barTrack.appendChild(barFill);

      row.append(nameLine, barTrack);
      this.partyHud.appendChild(row);
    }
  }

  private renderInviteBanners(snap: MultiplayerUISnapshot): void {
    this.inviteBannersContainer.replaceChildren();
    if (snap.incomingInvites.length === 0) {
      return;
    }

    for (const inv of snap.incomingInvites) {
      const card = document.createElement('div');
      card.className = 'mp-invite-banner';

      const text = document.createElement('span');
      text.className = 'mp-invite-text outlined-text';
      text.textContent = `${inv.inviterName} invited you to their party`;

      const actions = document.createElement('div');
      actions.className = 'mp-invite-actions';

      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'mp-btn mp-btn-small mp-btn-success outlined-text';
      acceptBtn.textContent = 'Accept';
      acceptBtn.addEventListener('click', () => {
        this.manager.respondToPartyInvite(inv.partyId, true);
      });

      const declineBtn = document.createElement('button');
      declineBtn.type = 'button';
      declineBtn.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
      declineBtn.textContent = 'Decline';
      declineBtn.addEventListener('click', () => {
        this.manager.respondToPartyInvite(inv.partyId, false);
      });

      actions.append(acceptBtn, declineBtn);
      card.append(text, actions);
      this.inviteBannersContainer.appendChild(card);
    }
  }

  private renderCurrentServerBanner(snap: MultiplayerUISnapshot): void {
    if (!snap.serverInfo || (snap.mode !== 'host' && snap.mode !== 'client')) {
      if (snap.mode === 'connecting') {
        this.currentServerBanner.hidden = false;
        this.currentServerBanner.replaceChildren();
        const msg = document.createElement('span');
        msg.className = 'mp-banner-title outlined-text';
        msg.textContent = snap.statusMessage || 'Connecting...';
        this.currentServerBanner.appendChild(msg);
      } else {
        this.currentServerBanner.hidden = true;
      }
      return;
    }

    this.currentServerBanner.hidden = false;
    this.currentServerBanner.replaceChildren();

    const left = document.createElement('div');
    left.className = 'mp-banner-info';

    const title = document.createElement('div');
    title.className = 'mp-banner-title outlined-text';
    title.textContent = `${snap.serverInfo.serverName} (${snap.serverInfo.playerCount}/${snap.serverInfo.playerLimit})`;

    const sub = document.createElement('div');
    sub.className = 'mp-banner-sub outlined-text';
    sub.textContent = `${snap.mode === 'host' ? 'Hosting locally' : `Host: ${snap.serverInfo.hostName}`} • Code: ${snap.serverInfo.joinCode}`;

    left.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'mp-banner-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mp-btn mp-btn-small outlined-text';
    copyBtn.textContent = 'Copy Code';
    copyBtn.addEventListener('click', () => {
      this.copyTextToClipboard(snap.serverInfo!.joinCode, copyBtn);
    });

    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
    leaveBtn.textContent = snap.mode === 'host' ? 'Stop' : 'Leave';
    leaveBtn.addEventListener('click', () => {
      this.manager.disconnectToSolo();
    });

    actions.append(copyBtn, leaveBtn);
    this.currentServerBanner.append(left, actions);
  }

  private renderServerList(snap: MultiplayerUISnapshot): void {
    this.serverListContainer.replaceChildren();

    this.joinButton.disabled = snap.mode === 'connecting';
    this.joinButton.textContent =
      snap.mode === 'connecting' ? 'Joining...' : 'Join';

    if (snap.serverListings.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty-text outlined-text';
      empty.textContent =
        'No public servers found yet. Host one in the Host tab or enter a Join Code above!';
      this.serverListContainer.appendChild(empty);
      return;
    }

    for (const listing of snap.serverListings) {
      const isCurrent =
        (snap.mode === 'host' || snap.mode === 'client') &&
        snap.serverInfo?.joinCode === listing.joinCode;

      const row = document.createElement('div');
      row.className = 'mp-server-row';
      if (isCurrent) {
        row.classList.add('is-current');
      }

      const info = document.createElement('div');
      info.className = 'mp-server-info';

      const nameLine = document.createElement('div');
      nameLine.className = 'mp-server-name outlined-text';
      nameLine.textContent = `${listing.hasPassword ? '🔒 ' : ''}${listing.serverName}`;

      const metaLine = document.createElement('div');
      metaLine.className = 'mp-server-meta outlined-text';
      const sourceLabel =
        listing.source === 'local'
          ? 'Local'
          : listing.source === 'online'
            ? 'Online'
            : 'Recent';
      metaLine.textContent = `${sourceLabel} • Host: ${listing.hostName} • Code: ${listing.joinCode}`;

      info.append(nameLine, metaLine);

      const right = document.createElement('div');
      right.className = 'mp-server-right';

      const countBadge = document.createElement('span');
      countBadge.className = 'mp-count-badge outlined-text';
      const livePlayers =
        isCurrent && snap.serverInfo
          ? snap.serverInfo.playerCount
          : listing.playerCount;
      const liveLimit =
        isCurrent && snap.serverInfo
          ? snap.serverInfo.playerLimit
          : listing.playerLimit;
      countBadge.textContent = `${livePlayers}/${liveLimit}`;

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'mp-btn mp-btn-small mp-btn-primary outlined-text';
      joinBtn.disabled = isCurrent || snap.mode === 'connecting';
      joinBtn.textContent = isCurrent ? 'Joined' : 'Join';
      joinBtn.addEventListener('click', () => {
        if (listing.hasPassword && !this.joinPasswordInput.value) {
          this.pendingLockedJoinCode = listing.joinCode;
          this.joinCodeInput.value = listing.joinCode;
          this.joinPasswordInput.focus();
          this.joinPasswordInput.placeholder = 'Enter password to join';
          return;
        }
        const pw =
          this.pendingLockedJoinCode === listing.joinCode
            ? this.joinPasswordInput.value
            : this.joinPasswordInput.value;
        void this.manager.joinServer(listing.joinCode, pw);
      });

      right.append(countBadge, joinBtn);
      row.append(info, right);
      this.serverListContainer.appendChild(row);
    }
  }

  private renderHostTab(snap: MultiplayerUISnapshot): void {
    if (!this.hostFormDirty) {
      this.populateHostFormFromConfig(snap.hostConfig);
    }

    const isHosting = snap.mode === 'host';
    this.hostPrimaryBtn.textContent = isHosting
      ? 'Apply Changes'
      : 'Start Hosting';
    this.hostStopBtn.hidden = !isHosting;

    if (isHosting && snap.serverInfo) {
      this.hostStatusBanner.hidden = false;
      const transport = snap.hostTransportStatus;
      const netLabel =
        transport?.peerReady && transport?.relayReady
          ? 'Online Ready (P2P + Relay)'
          : transport?.relayReady
            ? 'Online Ready (Relay)'
            : transport?.peerReady
              ? 'Online Ready (P2P)'
              : transport?.onlineError
                ? 'Local Only (Online unavailable)'
                : 'Connecting Online...';
      this.hostStatusBanner.textContent = `Hosting "${snap.serverInfo.serverName}" • Code: ${snap.serverInfo.joinCode} • ${netLabel}`;
      this.hostStatusBanner.className =
        'mp-host-status outlined-text ' +
        (transport?.onlineReady ? 'is-online' : 'is-local');
    } else {
      this.hostStatusBanner.hidden = true;
    }

    // Connected players roster for Host
    if (isHosting) {
      this.hostPlayersSection.hidden = false;
      this.hostPlayersList.replaceChildren();
      for (const p of snap.players) {
        const row = document.createElement('div');
        row.className = 'mp-roster-row';

        const name = document.createElement('span');
        name.className = 'mp-roster-name outlined-text';
        name.textContent = `${p.name}${p.isHost ? ' (Host)' : ''}`;

        row.appendChild(name);

        if (!p.isHost) {
          const kickBtn = document.createElement('button');
          kickBtn.type = 'button';
          kickBtn.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
          kickBtn.textContent = 'Kick';
          kickBtn.addEventListener('click', () => {
            this.manager.kickPlayerFromServer(p.id);
          });
          row.appendChild(kickBtn);
        }

        this.hostPlayersList.appendChild(row);
      }
    } else {
      this.hostPlayersSection.hidden = true;
    }
  }

  private renderPartyTab(snap: MultiplayerUISnapshot): void {
    this.partyContent.replaceChildren();

    if (snap.mode !== 'host' && snap.mode !== 'client') {
      const box = document.createElement('div');
      box.className = 'mp-party-offline-box';

      const msg = document.createElement('p');
      msg.className = 'mp-note outlined-text';
      msg.textContent =
        'Host or join a server to create a party, invite players in the current server, share ground loot, and travel together across servers.';

      const actions = document.createElement('div');
      actions.className = 'mp-action-row';

      const browseBtn = document.createElement('button');
      browseBtn.type = 'button';
      browseBtn.className = 'mp-btn mp-btn-primary outlined-text';
      browseBtn.textContent = 'Browse Servers';
      browseBtn.addEventListener('click', () => this.selectTab('servers'));

      const hostBtn = document.createElement('button');
      hostBtn.type = 'button';
      hostBtn.className = 'mp-btn outlined-text';
      hostBtn.textContent = 'Host Server';
      hostBtn.addEventListener('click', () => this.selectTab('host'));

      actions.append(browseBtn, hostBtn);
      box.append(msg, actions);
      this.partyContent.appendChild(box);
      return;
    }

    // 1. Pending incoming invites
    if (snap.incomingInvites.length > 0) {
      const invSection = document.createElement('div');
      invSection.className = 'mp-section';

      const heading = document.createElement('div');
      heading.className = 'mp-field-label outlined-text';
      heading.textContent = 'Party Invites';
      invSection.appendChild(heading);

      for (const inv of snap.incomingInvites) {
        const row = document.createElement('div');
        row.className = 'mp-roster-row';

        const text = document.createElement('span');
        text.className = 'mp-roster-name outlined-text';
        text.textContent = `${inv.inviterName}'s Party`;

        const btns = document.createElement('div');
        btns.className = 'mp-inline-actions';

        const acc = document.createElement('button');
        acc.type = 'button';
        acc.className = 'mp-btn mp-btn-small mp-btn-success outlined-text';
        acc.textContent = 'Accept';
        acc.addEventListener('click', () => {
          this.manager.respondToPartyInvite(inv.partyId, true);
        });

        const dec = document.createElement('button');
        dec.type = 'button';
        dec.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
        dec.textContent = 'Decline';
        dec.addEventListener('click', () => {
          this.manager.respondToPartyInvite(inv.partyId, false);
        });

        btns.append(acc, dec);
        row.append(text, btns);
        invSection.appendChild(row);
      }

      this.partyContent.appendChild(invSection);
    }

    // 2. Current Party section
    const partySection = document.createElement('div');
    partySection.className = 'mp-section';

    const playerById = new Map(snap.players.map((p) => [p.id, p]));
    const localParty = snap.localParty;

    if (!localParty) {
      const heading = document.createElement('div');
      heading.className = 'mp-field-label outlined-text';
      heading.textContent = 'Your Party';

      const note = document.createElement('p');
      note.className = 'mp-note outlined-text';
      note.textContent =
        'Create a party to share ground petal loot (crafts excluded) and bring teammates along whenever you switch servers.';

      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'mp-btn mp-btn-primary outlined-text';
      createBtn.textContent = 'Create Party';
      createBtn.addEventListener('click', () => {
        this.manager.createParty();
      });

      partySection.append(heading, note, createBtn);
    } else {
      const isLeader = localParty.leaderId === snap.localPlayerId;

      const headerRow = document.createElement('div');
      headerRow.className = 'mp-section-header';

      const heading = document.createElement('span');
      heading.className = 'mp-field-label outlined-text';
      heading.textContent = `Your Party (${localParty.memberIds.length})`;

      const leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
      leaveBtn.textContent = 'Leave Party';
      leaveBtn.addEventListener('click', () => {
        this.manager.leaveParty();
      });

      headerRow.append(heading, leaveBtn);

      const note = document.createElement('p');
      note.className = 'mp-note outlined-text';
      note.textContent = isLeader
        ? 'You are Party Host. Changing or hosting another server brings your party with you at the same position.'
        : 'Shared ground loot is active. You will automatically follow the Party Host if they switch servers.';

      const membersList = document.createElement('div');
      membersList.className = 'mp-roster-list';

      for (const memberId of localParty.memberIds) {
        const member = playerById.get(memberId);
        if (!member) {
          continue;
        }
        const row = document.createElement('div');
        row.className = 'mp-roster-row';

        const memberIsLeader = localParty.leaderId === memberId;
        const name = document.createElement('span');
        name.className = 'mp-roster-name outlined-text';
        name.textContent = `${memberIsLeader ? '★ ' : ''}${member.name}${member.isLocal ? ' (You)' : ''}`;

        row.appendChild(name);

        if (isLeader && memberId !== snap.localPlayerId) {
          const kickBtn = document.createElement('button');
          kickBtn.type = 'button';
          kickBtn.className = 'mp-btn mp-btn-small mp-btn-danger outlined-text';
          kickBtn.textContent = 'Remove';
          kickBtn.addEventListener('click', () => {
            this.manager.kickFromParty(memberId);
          });
          row.appendChild(kickBtn);
        }

        membersList.appendChild(row);
      }

      partySection.append(headerRow, note, membersList);
    }

    this.partyContent.appendChild(partySection);

    // 3. Players in Current Server (Invite list)
    const serverPlayersSection = document.createElement('div');
    serverPlayersSection.className = 'mp-section';

    const srvPlayersHeading = document.createElement('div');
    srvPlayersHeading.className = 'mp-field-label outlined-text';
    srvPlayersHeading.textContent = `Players in Server (${snap.players.length})`;

    const srvPlayersList = document.createElement('div');
    srvPlayersList.className = 'mp-roster-list';

    const otherPlayers = snap.players.filter((p) => !p.isLocal);
    if (otherPlayers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty-text outlined-text';
      empty.textContent =
        'No other players in this server yet. Share your Join Code so friends can join!';
      srvPlayersList.appendChild(empty);
    } else {
      const canInvite =
        !localParty || localParty.leaderId === snap.localPlayerId;

      for (const p of otherPlayers) {
        const row = document.createElement('div');
        row.className = 'mp-roster-row';

        const inMyParty = Boolean(
          localParty && localParty.memberIds.includes(p.id),
        );

        const left = document.createElement('div');
        left.className = 'mp-roster-left';

        const name = document.createElement('span');
        name.className = 'mp-roster-name outlined-text';
        name.textContent = `${p.name}${p.isHost ? ' (Host)' : ''}`;

        const badge = document.createElement('span');
        badge.className = 'mp-roster-tag outlined-text';
        badge.textContent = inMyParty
          ? 'In Your Party'
          : p.partyId
            ? 'In Party'
            : 'Solo';

        left.append(name, badge);
        row.appendChild(left);

        if (!inMyParty && canInvite) {
          const invBtn = document.createElement('button');
          invBtn.type = 'button';
          invBtn.className = 'mp-btn mp-btn-small mp-btn-primary outlined-text';
          invBtn.textContent = 'Invite';
          invBtn.addEventListener('click', () => {
            this.manager.invitePlayerToParty(p.id);
          });
          row.appendChild(invBtn);
        }

        srvPlayersList.appendChild(row);
      }
    }

    serverPlayersSection.append(srvPlayersHeading, srvPlayersList);
    this.partyContent.appendChild(serverPlayersSection);
  }

  private populateHostFormFromConfig(
    cfg: MultiplayerUISnapshot['hostConfig'],
  ): void {
    this.hostServerNameInput.value = cfg.serverName;
    this.hostJoinCodeInput.value = cfg.joinCode;
    this.hostPlayerLimitSlider.value = String(cfg.playerLimit);
    this.hostSpawnRateSlider.value = String(cfg.spawnRateMultiplier);
    this.hostPublicCheckbox.classList.toggle('is-checked', cfg.isPublic);
    this.hostPublicCheckbox.setAttribute('aria-checked', String(cfg.isPublic));
    this.hostPasswordInput.value = cfg.password;
    this.syncHostSliderDisplays();
  }

  private syncHostSliderDisplays(): void {
    const limitVal = Number(this.hostPlayerLimitSlider.value);
    const limitPct =
      ((limitVal - MIN_PLAYER_LIMIT) / (MAX_PLAYER_LIMIT - MIN_PLAYER_LIMIT)) *
      100;
    this.hostPlayerLimitSlider.style.setProperty(
      '--slider-fill',
      `${limitPct}%`,
    );
    this.hostPlayerLimitValue.textContent = `${limitVal} players`;

    const spawnVal = Number(this.hostSpawnRateSlider.value);
    const spawnPct = ((spawnVal - 0.25) / (3.0 - 0.25)) * 100;
    this.hostSpawnRateSlider.style.setProperty('--slider-fill', `${spawnPct}%`);
    this.hostSpawnRateValue.textContent = `${spawnVal.toFixed(2).replace(/\.00$/, '')}x`;
  }

  private async handleHostPrimaryAction(): Promise<void> {
    this.manager.setPlayerName(this.playerNameInput.value);
    const config = {
      serverName: this.hostServerNameInput.value,
      joinCode: this.hostJoinCodeInput.value,
      playerLimit: Number(this.hostPlayerLimitSlider.value),
      isPublic: this.hostPublicCheckbox.classList.contains('is-checked'),
      password: this.hostPasswordInput.value,
      spawnRateMultiplier: Number(this.hostSpawnRateSlider.value),
    };
    this.hostFormDirty = false;
    await this.manager.startHosting(config);
  }

  private async handleDirectJoin(): Promise<void> {
    this.manager.setPlayerName(this.playerNameInput.value);
    const code = normalizeJoinCode(this.joinCodeInput.value);
    const password = this.joinPasswordInput.value;
    const ok = await this.manager.joinServer(code, password);
    if (ok) {
      this.pendingLockedJoinCode = null;
    }
  }

  private copyTextToClipboard(text: string, button: HTMLButtonElement): void {
    if (!text) {
      return;
    }
    const prevText = button.textContent ?? '';
    const markCopied = (): void => {
      button.dataset.copied = '1';
      button.textContent = 'Copied!';
      window.setTimeout(() => {
        delete button.dataset.copied;
        button.textContent = prevText;
      }, 1400);
    };

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(markCopied, () => {
        markCopied();
      });
    } else {
      markCopied();
    }
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
    ) {
      if (event.key === 'Escape' && this.isOpen) {
        event.preventDefault();
        this.close();
      }
      return;
    }

    if (event.key.toLowerCase() === MULTIPLAYER_TOGGLE_KEY) {
      event.preventDefault();
      this.toggle();
    } else if (event.key === 'Escape' && this.isOpen) {
      event.preventDefault();
      this.close();
    }
  };
}

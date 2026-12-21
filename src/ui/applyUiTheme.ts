import {
  UI_CARD_SIZE_PX,
  UI_CLOSE_BTN_BG,
  UI_CLOSE_BTN_BORDER,
  UI_COOLDOWN_OVERLAY_COLOR,
  UI_CRAFT_BTN_DISABLED_BG,
  UI_CRAFT_BTN_DISABLED_BORDER,
  UI_CRAFT_BTN_READY_BG,
  UI_CRAFT_BTN_READY_BORDER,
  UI_CRAFT_CARD_SIZE_PX,
  UI_CRAFT_PANEL_BG,
  UI_CRAFT_PANEL_BORDER,
  UI_CRAFT_SCROLLBAR_COLOR,
  UI_CRAFT_SLOT_EMPTY_BG,
  UI_CRAFT_SLOT_EMPTY_BORDER,
  UI_CRAFT_SLOT_SIZE_PX,
  UI_CRAFT_TOGGLE_BTN_BG,
  UI_CRAFT_TOGGLE_BTN_BORDER,
  UI_PANEL_BG,
  UI_PANEL_BORDER,
  UI_PANEL_WIDTH_PX,
  UI_PETAL_BAR_GAP_PX,
  UI_PETAL_SLOT_SIZE_PX,
  UI_SCROLLBAR_COLOR,
  UI_TOGGLE_BTN_BG,
  UI_TOGGLE_BTN_BORDER,
  UI_TOGGLE_BTN_GAP_PX,
  UI_TOGGLE_BTN_SIZE_PX,
} from '../../values/ui';
import { BACKGROUND_BASE_COLOR } from '../../values/viewport';

/**
 * Applies all visual variables from values/ui.ts and values/viewport.ts
 * to CSS custom properties so the entire UI adapts automatically.
 */
export function applyUiTheme(): void {
  const root = document.documentElement.style;
  root.setProperty('--bg-color', BACKGROUND_BASE_COLOR);
  root.setProperty('--ui-toggle-btn-bg', UI_TOGGLE_BTN_BG);
  root.setProperty('--ui-toggle-btn-border', UI_TOGGLE_BTN_BORDER);
  root.setProperty('--ui-toggle-btn-size', `${UI_TOGGLE_BTN_SIZE_PX}px`);
  root.setProperty('--ui-toggle-btn-gap', `${UI_TOGGLE_BTN_GAP_PX}px`);
  root.setProperty('--ui-panel-bg', UI_PANEL_BG);
  root.setProperty('--ui-panel-border', UI_PANEL_BORDER);
  root.setProperty('--ui-panel-width', `${UI_PANEL_WIDTH_PX}px`);
  root.setProperty('--ui-close-btn-bg', UI_CLOSE_BTN_BG);
  root.setProperty('--ui-close-btn-border', UI_CLOSE_BTN_BORDER);
  root.setProperty('--ui-scrollbar-color', UI_SCROLLBAR_COLOR);
  root.setProperty('--ui-card-size', `${UI_CARD_SIZE_PX}px`);
  root.setProperty('--ui-craft-toggle-btn-bg', UI_CRAFT_TOGGLE_BTN_BG);
  root.setProperty('--ui-craft-toggle-btn-border', UI_CRAFT_TOGGLE_BTN_BORDER);
  root.setProperty('--ui-craft-panel-bg', UI_CRAFT_PANEL_BG);
  root.setProperty('--ui-craft-panel-border', UI_CRAFT_PANEL_BORDER);
  root.setProperty('--ui-craft-slot-empty-bg', UI_CRAFT_SLOT_EMPTY_BG);
  root.setProperty('--ui-craft-slot-empty-border', UI_CRAFT_SLOT_EMPTY_BORDER);
  root.setProperty('--ui-craft-scrollbar-color', UI_CRAFT_SCROLLBAR_COLOR);
  root.setProperty('--ui-craft-btn-disabled-bg', UI_CRAFT_BTN_DISABLED_BG);
  root.setProperty(
    '--ui-craft-btn-disabled-border',
    UI_CRAFT_BTN_DISABLED_BORDER,
  );
  root.setProperty('--ui-craft-btn-ready-bg', UI_CRAFT_BTN_READY_BG);
  root.setProperty('--ui-craft-btn-ready-border', UI_CRAFT_BTN_READY_BORDER);
  root.setProperty('--ui-craft-card-size', `${UI_CRAFT_CARD_SIZE_PX}px`);
  root.setProperty('--ui-craft-slot-size', `${UI_CRAFT_SLOT_SIZE_PX}px`);
  root.setProperty('--ui-petal-slot-size', `${UI_PETAL_SLOT_SIZE_PX}px`);
  root.setProperty('--ui-petal-bar-gap', `${UI_PETAL_BAR_GAP_PX}px`);
  root.setProperty('--ui-cooldown-overlay-color', UI_COOLDOWN_OVERLAY_COLOR);
}

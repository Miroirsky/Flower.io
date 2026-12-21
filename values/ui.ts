// Inventory UI, crafting UI, petal bar HUD, drag-and-drop, text labels, sizes, and colors.

export const UI_INVENTORY_TOGGLE_KEY = 'z';
export const UI_INVENTORY_TOGGLE_KEY_LABEL = '[Z]';

export const UI_INVENTORY_TITLE = 'Inventory';
export const UI_INVENTORY_INSTRUCTION =
  'Drag or Shift-click a petal to equip it.';
export const UI_INVENTORY_STACK_LABEL = 'Stack';
export const UI_INVENTORY_DEFAULT_STACKED = true;
export const UI_INVENTORY_EMPTY_SEARCH_TEXT = 'No petals found.';

export const UI_CRAFT_TOGGLE_KEY = 'c';
export const UI_CRAFT_TOGGLE_KEY_LABEL = '[C]';
export const UI_CRAFT_TITLE = 'Craft';
export const UI_CRAFT_BUTTON_LABEL = 'Craft';
export const UI_CRAFT_SLOT_COUNT = 5;
export const UI_CRAFT_INSTRUCTION_PRIMARY =
  'Combine 5 petals of the same rarity to craft an upgrade';
export const UI_CRAFT_INSTRUCTION_SECONDARY =
  'Failure will destroy 1 petal';
export const UI_CRAFT_EMPTY_COLLECTION_TEXT = 'No petals available to craft.';

export const UI_SETTINGS_TITLE = 'Settings';
export const UI_SETTINGS_TAB_SAVES = 'Saves';
export const UI_SETTINGS_TAB_MOVEMENTS = 'Movements';

export const UI_MAP_TOGGLE_KEY = 'Tab';
export const UI_MAP_TITLE = 'Map';

/** Pointer movement distance (pixels) before a click becomes a petal drag. */
export const UI_DRAG_THRESHOLD_PX = 4;

/** Colors (CSS hex/rgba). */
export const UI_TOGGLE_BTN_BG = '#6094d1';
export const UI_TOGGLE_BTN_BORDER = '#4975a8';
export const UI_PANEL_BG = '#6496d4';
export const UI_PANEL_BORDER = '#4e7ab2';
export const UI_CLOSE_BTN_BG = '#c75a5a';
export const UI_CLOSE_BTN_BORDER = '#964141';
export const UI_SCROLLBAR_COLOR = '#4b73a8';
export const UI_COOLDOWN_OVERLAY_COLOR = 'rgba(0, 0, 0, 0.48)';

/** Craft UI colors (warm orange/brown panel inspired by references). */
export const UI_CRAFT_TOGGLE_BTN_BG = '#d89b5a';
export const UI_CRAFT_TOGGLE_BTN_BORDER = '#a6723a';
export const UI_CRAFT_PANEL_BG = '#d89b5a';
export const UI_CRAFT_PANEL_BORDER = '#a9743c';
export const UI_CRAFT_SLOT_EMPTY_BG = '#b07b44';
export const UI_CRAFT_SLOT_EMPTY_BORDER = '#946535';
export const UI_CRAFT_SCROLLBAR_COLOR = '#a6723a';
export const UI_CRAFT_BTN_DISABLED_BG = '#868686';
export const UI_CRAFT_BTN_DISABLED_BORDER = '#636363';
export const UI_CRAFT_BTN_READY_BG = '#f5dc52';
export const UI_CRAFT_BTN_READY_BORDER = '#c4ab32';

/** Sizes (pixels). */
export const UI_TOGGLE_BTN_SIZE_PX = 62;
export const UI_TOGGLE_BTN_GAP_PX = 12;
export const UI_PANEL_WIDTH_PX = 530;
export const UI_CARD_SIZE_PX = 80;
export const UI_CRAFT_CARD_SIZE_PX = 66;
export const UI_CRAFT_SLOT_SIZE_PX = 66;
export const UI_PETAL_SLOT_SIZE_PX = 86;
export const UI_PETAL_BAR_GAP_PX = 12;

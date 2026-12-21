// Save system settings for persisting inventory and equipped petal bar.

/** Toggle saving and loading from browser localStorage on or off. */
export const SAVE_ENABLED = true;

/** Browser localStorage key for normal game saves. Change this string to start fresh with a new save slot. */
export const SAVE_STORAGE_KEY = 'flower_io_save_v1';

/** Separate browser localStorage key for Creative Mode / Editor player saves (inventory, equipped petals, settings). */
export const EDITOR_SAVE_STORAGE_KEY = 'flower_io_editor_save_v1';

/** Save format version stored alongside the payload. */
export const SAVE_VERSION = 1;

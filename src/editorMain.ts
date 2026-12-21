import './styles/main.css';
import './styles/ui.css';
import './styles/editor.css';
import { configStore } from './data/configStore';
import { CreativeModeUI } from './editor/CreativeModeUI';
import { GAME_CONFIG } from './game/config';
import { Game } from './game/Game';

async function bootstrapCreativeMode(): Promise<void> {
  // Creative Mode applies Editor Drafts immediately while keeping Saved Config separate
  configStore.init('creative');

  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element.');
  }

  // Isolate Creative Mode player save (inventory, equipped petals, settings) from normal game save
  const game = new Game(container, {
    saveStorageKey: GAME_CONFIG.save.editorStorageKey,
  });
  await game.init();

  new CreativeModeUI(game.getEditorContext());
}

void bootstrapCreativeMode();

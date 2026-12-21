import './styles/main.css';
import './styles/ui.css';
import { configStore } from './data/configStore';
import { Game } from './game/Game';

async function bootstrap(): Promise<void> {
  // Normal game strictly uses Saved Configuration (never Creative Mode drafts)
  configStore.init('normal');

  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element.');
  }

  const game = new Game(container);
  await game.init();
}

void bootstrap();

import './styles/main.css';
import './styles/ui.css';
import { Game } from './game/Game';

async function bootstrap(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element.');
  }

  const game = new Game(container);
  await game.init();
}

void bootstrap();

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/source-serif-4/700.css';
import './styles.css';
import App from './App';
import { DEMO } from './lib/demo';

const root = createRoot(document.getElementById('root')!);
const render = () =>
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

if (DEMO) {
  const el = document.getElementById('boot-status');
  const status = (s: string) => {
    if (el) el.textContent = s;
  };
  import('./demo/backend')
    .then(({ startDemo }) => startDemo(status))
    .then(render)
    .catch((e) => {
      console.error(e);
      status('The demo could not start in this browser. Try a current version of Chrome, Edge, Safari or Firefox.');
    });
} else render();

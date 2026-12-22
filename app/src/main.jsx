import { createRoot } from 'react-dom/client';
import { caricaLingua } from './lingua.js';
import './styles/app.css';

// Prima la lingua, poi l'app: molti testi si leggono quando i moduli si caricano.
await caricaLingua();
const { default: App } = await import('./App.jsx');
createRoot(document.getElementById('radice')).render(<App />);

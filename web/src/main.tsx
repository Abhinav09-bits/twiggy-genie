import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource/hind/400.css';
import '@fontsource/hind/600.css';
import './styles.css';
import { App } from './App.tsx';
createRoot(document.getElementById('root')!).render(<App />);

import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { takeJoinParam } from './inApp.ts';
import './styles.css';

takeJoinParam(location, (url) => history.replaceState(null, '', url));

createRoot(document.getElementById('root')!).render(<App />);

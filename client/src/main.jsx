import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/mukta/latin-400.css';
import '@fontsource/mukta/latin-500.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/latin-700.css';
import './styles.css';
import { App } from './App.jsx';
import { Session } from './session.jsx';

createRoot(document.getElementById('root')).render(<BrowserRouter><Session><App /></Session></BrowserRouter>);

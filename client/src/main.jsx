import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles.css';
import { App } from './App.jsx';
import { Session } from './session.jsx';

createRoot(document.getElementById('root')).render(<BrowserRouter><Session><App /></Session></BrowserRouter>);

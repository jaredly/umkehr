import {createRoot} from 'react-dom/client';
import '@umkehr/block-editor/defaultBlockEditorPlugins.css';
import {App} from './App';

createRoot(document.getElementById('root')!).render(<App />);

// src/main.tsx
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {loadHistory, saveHistory} from './storage';
import {createBroadcastTransport} from './transport';

const initial = loadHistory();
// One actor per tab. Two replicas that are open at the same time must never share one.
const transport = createBroadcastTransport('todos-v1', crypto.randomUUID(), initial.updates);

createRoot(document.getElementById('root')!).render(
    <App initial={initial} transport={transport} save={saveHistory} />,
);

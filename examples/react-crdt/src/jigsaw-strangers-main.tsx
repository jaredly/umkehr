import {createRoot} from 'react-dom/client';
import {JigsawStrangersApp} from './apps/jigsaw-strangers/JigsawStrangersApp';
import './style.css';
import './apps/jigsaw-strangers/jigsawStrangers.css';

createRoot(document.getElementById('root')!).render(<JigsawStrangersApp />);

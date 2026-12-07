import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import './styles/print.css';
import './styles/liquid-glass.css';
import { startLiquidGlassLight } from './liquidGlass';
import './fonts';
import App from './App';

startLiquidGlassLight();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

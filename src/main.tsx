import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { SplitWorkspaceShell } from './components/SplitWorkspaceShell.tsx';
import './index.css';
import './components/detailDialogScroll.css';
import './fastighet-tydlig.css';
import { applyAppearance, loadAppearance } from './utils/themeTokens.ts';

async function bootstrapApp() {
  // Apply saved classic 7-theme appearance immediately before first paint
  applyAppearance(loadAppearance());

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <SplitWorkspaceShell>
        <App />
      </SplitWorkspaceShell>
    </StrictMode>
  );
}

void bootstrapApp();

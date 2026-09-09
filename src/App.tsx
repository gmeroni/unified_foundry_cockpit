import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui';
import { SelectedQuarterProvider } from './state/quarter';
import { AppShell } from './components/AppShell';
import { PersistenceStatus } from './components/PersistenceStatus';
import Cockpit from './views/Cockpit';
import Capacity from './views/Capacity';
import Demand from './views/Demand';
import Contract from './views/Contract';
import Data from './views/Data';

export default function App() {
  return (
    <ToastProvider>
      <PersistenceStatus />
      <SelectedQuarterProvider>
        <HashRouter>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<Cockpit />} />
              <Route path="capacity" element={<Capacity />} />
              <Route path="demand" element={<Demand />} />
              <Route path="contract" element={<Contract />} />
              <Route path="data" element={<Data />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </SelectedQuarterProvider>
    </ToastProvider>
  );
}

import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { PeriodProvider } from './components/PeriodProvider';
import { ToastProvider } from './components/ui';
import TeamManagement from './views/TeamManagement';
import ProjectEstimation from './views/ProjectEstimation';
import CrossReference from './views/CrossReference';
import Projects from './views/Projects';
import QuarterFinancials from './views/QuarterFinancials';
import Admin from './views/Admin';

export default function App() {
  return (
    <PeriodProvider>
      <ToastProvider>
        <HashRouter>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<Navigate to="/team" replace />} />
              <Route path="team" element={<TeamManagement />} />
              <Route path="estimation" element={<ProjectEstimation />} />
              <Route path="cross-reference" element={<CrossReference />} />
              <Route path="projects" element={<Projects />} />
              <Route path="financials" element={<QuarterFinancials />} />
              <Route path="admin" element={<Admin />} />
              <Route path="*" element={<Navigate to="/team" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </ToastProvider>
    </PeriodProvider>
  );
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { GrafanaPage } from './pages/GrafanaPage';
import { MetabasePage } from './pages/MetabasePage';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="grafana" element={<GrafanaPage />} />
          <Route path="metabase" element={<MetabasePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);

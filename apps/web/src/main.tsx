import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { OrdersPage } from './pages/OrdersPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { GrafanaPage } from './pages/GrafanaPage';
import { MetabasePage } from './pages/MetabasePage';
import { McpPage } from './pages/McpPage';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:id" element={<CustomerDetailPage />} />
          {/* /analytics/* is the app's own UI; /grafana/* and /metabase/* are the tools themselves (nginx). */}
          <Route path="analytics/grafana" element={<GrafanaPage />} />
          <Route path="analytics/metabase" element={<MetabasePage />} />
          <Route path="ai" element={<McpPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);

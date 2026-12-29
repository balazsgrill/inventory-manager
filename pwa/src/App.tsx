import { Routes, Route, Navigate } from "react-router-dom";
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/DashboardPage";
import { PartsPage } from "./pages/PartsPage";
import { PartDetailPage } from "./pages/PartDetailPage";
import { LocationsPage } from "./pages/LocationsPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { SuppliersOrdersPage } from "./pages/SuppliersOrdersPage";
import { ActivityPage } from "./pages/ActivityPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/parts" element={<PartsPage />} />
        <Route path="/parts/:id" element={<PartDetailPage />} />
        <Route path="/locations" element={<LocationsPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/orders" element={<SuppliersOrdersPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

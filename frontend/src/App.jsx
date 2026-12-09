import { Navigate, Route, Routes } from "react-router-dom";
import { getToken } from "./auth.js";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import LegalSearch from "./pages/LegalSearch.jsx";
import CaseList from "./pages/cases/CaseList.jsx";
import CaseForm from "./pages/cases/CaseForm.jsx";
import CaseDetail from "./pages/cases/CaseDetail.jsx";

// Redirect to /login if nobody is logged in
function RequireAuth({ children }) {
  return getToken() ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/cases" element={<CaseList />} />
        <Route path="/cases/new" element={<CaseForm />} />
        <Route path="/cases/:id" element={<CaseDetail />} />
        <Route path="/cases/:id/edit" element={<CaseForm />} />
        <Route path="/legal" element={<LegalSearch />} />
        {/* Unknown address -> dashboard */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

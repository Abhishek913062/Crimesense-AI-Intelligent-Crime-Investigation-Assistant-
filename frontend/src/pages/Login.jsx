import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { apiPost } from "../api/client.js";
import { getToken, saveSession } from "../auth.js";
import AuthCard from "../components/AuthCard.jsx";
import FormField, { inputClass } from "../components/FormField.jsx";

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Already logged in? Go straight to the dashboard
  if (getToken()) return <Navigate to="/" replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      saveSession(await apiPost("/auth/login", { email, password }));
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard subtitle="Sign in to continue your investigation">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Email">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            className={inputClass} placeholder="officer@police.gov" />
        </FormField>
        <FormField label="Password">
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
            className={inputClass} placeholder="••••••••" />
        </FormField>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button type="submit" disabled={loading}
          className="w-full rounded-md bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        New officer?{" "}
        <Link to="/register" className="text-blue-600 hover:underline">Create an account</Link>
      </p>
    </AuthCard>
  );
}

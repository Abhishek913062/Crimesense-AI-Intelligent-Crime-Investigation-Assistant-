import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { apiPost } from "../api/client.js";
import { getToken, saveSession } from "../auth.js";
import AuthCard from "../components/AuthCard.jsx";
import FormField, { inputClass } from "../components/FormField.jsx";

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", badge_number: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  if (getToken()) return <Navigate to="/" replace />;

  // Update one field of the form
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const { confirm, ...body } = form; // don't send "confirm" to the backend
      saveSession(await apiPost("/auth/register", body));
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard subtitle="Create your officer account">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Full name">
          <input required value={form.name} onChange={set("name")} className={inputClass} />
        </FormField>
        <FormField label="Email">
          <input type="email" required value={form.email} onChange={set("email")} className={inputClass} />
        </FormField>
        <FormField label="Badge number">
          <input required value={form.badge_number} onChange={set("badge_number")} className={inputClass} />
        </FormField>
        <FormField label="Password (min. 8 characters)">
          <input type="password" required minLength={8} maxLength={64} value={form.password}
            onChange={set("password")} className={inputClass} />
        </FormField>
        <FormField label="Confirm password">
          <input type="password" required value={form.confirm} onChange={set("confirm")} className={inputClass} />
        </FormField>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button type="submit" disabled={loading}
          className="w-full rounded-md bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {loading ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link>
      </p>
    </AuthCard>
  );
}

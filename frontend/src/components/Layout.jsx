import { Outlet, useNavigate } from "react-router-dom";
import { getUser, logout } from "../auth.js";
import Sidebar from "./Sidebar.jsx";

// Page frame: sidebar on the left, top bar, and the current page below it
export default function Layout() {
  const navigate = useNavigate();
  const user = getUser();

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className="flex h-screen bg-slate-100 print:block print:h-auto print:bg-white">
      <div className="contents print:hidden"><Sidebar /></div>
      <div className="flex-1 flex flex-col overflow-hidden print:overflow-visible">
        <header className="print:hidden h-14 bg-white border-b border-slate-200 flex items-center justify-end gap-4 px-6">
          <span className="text-sm text-slate-600">
            {user?.name} <span className="text-slate-400">· Badge {user?.badge_number}</span>
          </span>
          <button
            onClick={handleLogout}
            className="text-sm rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-50"
          >
            Logout
          </button>
        </header>
        <main className="flex-1 overflow-y-auto p-6 print:overflow-visible print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

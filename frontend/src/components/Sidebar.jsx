import { NavLink } from "react-router-dom";

// Menu items. Evidence, statements, timeline, graph and report live inside each case.
export const NAV_ITEMS = [
  { to: "/", label: "Dashboard" },
  { to: "/cases", label: "Cases" },
  { to: "/legal", label: "Legal Search" },
];

export default function Sidebar() {
  return (
    <aside className="w-60 shrink-0 bg-slate-900 text-slate-300 flex flex-col">
      <div className="px-6 py-5 border-b border-slate-800">
        <h1 className="text-lg font-bold text-white">CrimeSense AI</h1>
        <p className="text-xs text-slate-500">Investigation Assistant</p>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"} // so /cases/123 still highlights "Cases"
            className={({ isActive }) =>
              `block rounded-md px-3 py-2 text-sm ${
                isActive ? "bg-blue-600 text-white" : "hover:bg-slate-800 hover:text-white"
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}

import { Link } from "react-router";
import logo from "../media/logo_black.png";

export type NavSection = "dashboard" | "inventory" | "partners" | "orders" | "billing" | "hr" | "reports";

interface SidebarProps {
  active: NavSection;
  user: any;
  onProfileOpen: () => void;
  onLogout: () => void;
}

function getInitials(name?: string) {
  if (!name) return "U";
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();
}

const NAV_ITEMS: Array<{ key: NavSection; label: string; to: string; dotColor: string }> = [
  { key: "dashboard", label: "Dashboard", to: "/", dotColor: "bg-blue-500" },
  { key: "inventory", label: "Inventory", to: "/inventory", dotColor: "bg-blue-500" },
  { key: "partners", label: "Partners", to: "/partners", dotColor: "bg-teal-500" },
  { key: "orders", label: "Orders", to: "/orders", dotColor: "bg-green-500" },
  { key: "billing", label: "Billing & GST", to: "/billing", dotColor: "bg-emerald-500" },
  { key: "hr", label: "HR & Payroll", to: "/hr", dotColor: "bg-purple-500" },
  { key: "reports", label: "Reports", to: "/reports", dotColor: "bg-indigo-500" },
];

export default function Sidebar({ active, user, onProfileOpen, onLogout }: SidebarProps) {
  return (
    <aside className="w-72 bg-white/80 backdrop-blur-sm shadow-xl border-r border-blue-100/50 flex flex-col p-6 min-h-screen print:hidden">
      {/* User Profile Section */}
      <div
        className="flex items-center gap-4 mb-8 cursor-pointer hover:bg-gradient-to-r hover:from-blue-50 hover:to-green-50 rounded-xl p-3 transition-all duration-300 group"
        onClick={onProfileOpen}
        tabIndex={0}
        role="button"
        aria-label="View profile"
      >
        <div className="flex items-center justify-center h-12 w-12 rounded-xl bg-gradient-to-br from-blue-500 to-green-500 text-white text-lg font-bold shadow-lg group-hover:shadow-xl transition-shadow duration-300">
          {getInitials(user.first_name ? `${user.first_name} ${user.last_name || ""}`.trim() : user.username)}
        </div>
        <div className="flex flex-col">
          <span className="font-semibold text-slate-800 group-hover:text-blue-700 transition-colors duration-300">
            {user.first_name ? `${user.first_name} ${user.last_name || ""}`.trim() : user.username || "User"}
          </span>
          <span className="text-sm text-slate-500 group-hover:text-green-600 transition-colors duration-300">
            {user.role || "Role"}
          </span>
        </div>
      </div>

      {/* Logo Section */}
      <div className="flex items-center mb-10 px-3">
        <img src={logo || "/placeholder.svg"} alt="Aycertis Logo" className="h-10 mr-3" />
        <span className="text-sm font-bold bg-gradient-to-r from-blue-600 to-green-600 bg-clip-text text-transparent">
          Life Sciences
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-2">
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.key;
          return (
            <Link
              key={item.key}
              to={item.to}
              className={`flex items-center px-4 py-3 rounded-xl font-semibold shadow-sm border transition-all duration-300 ${
                isActive
                  ? "text-blue-700 bg-gradient-to-r from-blue-100 to-green-100 border-blue-200/50"
                  : "text-slate-600 hover:text-blue-700 hover:bg-gradient-to-r hover:from-blue-50 hover:to-green-50 border-transparent group"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full mr-3 ${
                  isActive ? item.dotColor : "bg-slate-300 group-hover:bg-blue-400 transition-colors duration-300"
                }`}
              ></span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Logout Button */}
      <button
        onClick={onLogout}
        className="mt-8 px-6 py-3 bg-gradient-to-r from-red-500 to-red-600 text-white rounded-xl hover:from-red-600 hover:to-red-700 transition-all duration-300 shadow-lg hover:shadow-xl font-medium"
      >
        Logout
      </button>
    </aside>
  );
}

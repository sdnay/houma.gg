import {
  BarChart3,
  BookOpenText,
  Boxes,
  BrainCircuit,
  Bot,
  ChevronLeft,
  Database,
  Diamond,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Settings,
  ShieldQuestion,
  Swords,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NavLink } from "react-router";

interface NavigationItem {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly path?: "/draft" | "/live" | "/champions" | "/meta" | "/data" | "/admin" | "/agents";
}

const navigation: readonly NavigationItem[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Draft Room", icon: Swords, path: "/draft" },
  { label: "Match Center", icon: Radio, path: "/live" },
  { label: "Meta", icon: BarChart3, path: "/meta" },
  { label: "Champions", icon: ShieldQuestion, path: "/champions" },
  { label: "Comps", icon: Boxes },
  { label: "Plans", icon: BookOpenText },
  { label: "Simulations", icon: BrainCircuit },
  { label: "Data Explorer", icon: Database, path: "/data" },
  { label: "Agents", icon: Bot, path: "/agents" },
  { label: "Administration", icon: Settings, path: "/admin" },
];

interface SidebarProps {
  readonly collapsed: boolean;
  readonly organizationName: string;
  readonly identityName: string;
  readonly online: boolean;
  readonly onToggle: () => void;
}

export function Sidebar({ collapsed, organizationName, identityName, online, onToggle }: SidebarProps) {
  const initials = identityName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "AN";

  return (
    <aside className={collapsed ? "sidebar sidebar--collapsed" : "sidebar"}>
      <NavLink className="brand" aria-label="Houma.gg home" to="/draft">
        <span className="brand__mark"><Diamond aria-hidden="true" /></span>
        <span className="brand__name">HOUMA.GG</span>
      </NavLink>

      <nav className="sidebar__nav" aria-label="Primary navigation">
        {navigation.map(({ label, icon: Icon, path }) => path ? (
          <NavLink
            className={({ isActive }) => isActive ? "nav-item nav-item--active" : "nav-item"}
            key={label}
            to={path}
            title={collapsed ? label : undefined}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ) : (
          <button className="nav-item" disabled key={label} type="button">
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar__footer">
        <button className="identity" type="button" title={collapsed ? organizationName : undefined}>
          <Users aria-hidden="true" />
          <span>{organizationName}</span>
          <ChevronLeft className="identity__chevron" aria-hidden="true" />
        </button>
        <button className="identity" type="button" title={collapsed ? identityName : undefined}>
          <span className="avatar">{initials}</span>
          <span>{identityName}</span>
          <span className={online ? "online-dot" : "online-dot online-dot--offline"} aria-label={online ? "Online" : "Offline"} />
        </button>
        <button
          className="nav-item sidebar__toggle"
          type="button"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggle}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          <span>{collapsed ? "Expand" : "Collapse"}</span>
        </button>
      </div>
    </aside>
  );
}

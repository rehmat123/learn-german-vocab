import { Link, NavLink } from "react-router-dom";
import Icon from "./Icon";
import { NAV_ITEMS } from "./BottomNav";

// Desktop only: a mouse user expects navigation at the top, not a phone tab bar.
export default function TopNav() {
  return (
    <nav aria-label="Main" className="sticky top-0 z-10 hidden border-b border-rule bg-paper lg:block">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-8">
        <Link to="/" className="text-xl font-bold tracking-tight">
          Wortschatz
        </Link>
        <ul className="flex gap-1">
          {NAV_ITEMS.map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to}
                end
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                    isActive ? "bg-brand-soft font-semibold text-brand" : "text-ink-soft hover:bg-ground hover:text-ink"
                  }`
                }
              >
                <Icon name={it.icon} size={20} />
                {it.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

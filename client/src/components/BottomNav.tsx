import { NavLink } from "react-router-dom";
import Icon, { type IconName } from "./Icon";

// Shared with TopNav, so both navs always show the same places.
export const NAV_ITEMS: { to: string; label: string; icon: IconName }[] = [
  { to: "/", label: "Today", icon: "today" },
  { to: "/words", label: "My words", icon: "words" },
  { to: "/words/new", label: "Add word", icon: "add" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

export default function BottomNav() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-md md:max-w-3xl">
        {NAV_ITEMS.map((it) => (
          <li key={it.to} className="flex-1">
            <NavLink
              to={it.to}
              end
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-1 pt-2.5 pb-2 text-xs ${
                  isActive
                    ? "font-semibold text-brand before:absolute before:inset-x-5 before:top-0 before:h-[3px] before:rounded-b before:bg-brand"
                    : "text-ink-soft"
                }`
              }
            >
              <Icon name={it.icon} size={22} />
              {it.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * TypeEase AI - Sidebar navigation (232px, collapsible to a 64px rail).
 */
import { BrandMark } from "../../../shared/ui/BrandMark";
import { KeyCombo } from "../../../shared/ui/Kbd";
import { cn } from "../../../shared/ui/cn";
import { visibleNavItems, type NavItem } from "../navigation";
import { useStore } from "../stores/uiStore";
import { StatusIndicator } from "./StatusIndicator";

const isDev = import.meta.env.DEV;

export function Sidebar() {
  const collapsed = useStore((s) => s.sidebarCollapsed);
  const items = visibleNavItems(isDev);
  const main = items.filter((i) => !i.devOnly);
  const dev = items.filter((i) => i.devOnly);

  return (
    <aside
      className={cn(
        "relative z-10 flex h-full shrink-0 flex-col border-r border-line-subtle bg-surface-1",
        "transition-[width] duration-200 ease-out",
        collapsed ? "w-16" : "w-[232px]",
      )}
      aria-label="Sidebar"
    >
      {/* Brand row doubles as a window drag region, aligned with the title bar. */}
      <div
        className={cn("drag-region flex h-12 items-center gap-2.5", collapsed ? "justify-center" : "px-4")}
      >
        <BrandMark className="size-6" />
        {!collapsed && (
          <span className="truncate text-body font-semibold tracking-[-0.01em] text-fg">TypeEase AI</span>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 pt-3" aria-label="Main">
        <NavGroup label="Workspace" items={main} collapsed={collapsed} />
        {dev.length > 0 && <NavGroup label="Developer" items={dev} collapsed={collapsed} />}
      </nav>

      <div className={cn("p-2.5", collapsed && "flex justify-center")}>
        <StatusIndicator compact={collapsed} />
      </div>
    </aside>
  );
}

function NavGroup({ label, items, collapsed }: { label: string; items: NavItem[]; collapsed: boolean }) {
  return (
    <div>
      {!collapsed ? (
        <p className="mb-1.5 px-2.5 text-caption font-medium uppercase tracking-[0.06em] text-fg-subtle">
          {label}
        </p>
      ) : (
        <div className="mx-auto mb-2 h-px w-6 bg-line-subtle" aria-hidden="true" />
      )}
      <ul className="space-y-0.5">
        {items.map((item) => (
          <li key={item.id}>
            <NavButton item={item} collapsed={collapsed} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function NavButton({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const active = useStore((s) => s.activeScreen === item.id);
  const setActiveScreen = useStore((s) => s.setActiveScreen);
  const Icon = item.icon;

  return (
    <button
      type="button"
      onClick={() => setActiveScreen(item.id)}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      className={cn(
        "group relative flex h-9 w-full items-center gap-2.5 rounded-md text-small font-medium",
        "outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent",
        collapsed ? "justify-center" : "px-2.5",
        active ? "bg-overlay-strong text-fg" : "text-fg-muted hover:bg-overlay hover:text-fg",
      )}
    >
      {active && (
        <span
          className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-accent"
          aria-hidden="true"
        />
      )}
      <Icon
        className={cn(
          "size-[18px] shrink-0",
          active ? "text-accent-fg" : "text-fg-subtle group-hover:text-fg-muted",
        )}
        aria-hidden="true"
      />
      {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
      {!collapsed && item.shortcut && (
        <KeyCombo
          keys={item.shortcut}
          className="opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      )}
    </button>
  );
}

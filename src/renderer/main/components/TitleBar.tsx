/**
 * TypeEase AI - Custom title bar for the frameless window.
 *
 * The whole bar is a drag region. Native caption buttons (minimize / maximize / close)
 * are drawn by Windows via titleBarOverlay on the right; that area is reserved.
 */
import { VoiceTyping } from "../voice/VoiceTyping";
import { ChevronRight, PanelLeft } from "lucide-react";
import { IconButton } from "../../../shared/ui/Button";
import { NAV_ITEMS, SETTINGS_SECTIONS } from "../navigation";
import { useStore } from "../stores/uiStore";

export function TitleBar() {
  const activeScreen = useStore((s) => s.activeScreen);
  const settingsSection = useStore((s) => s.settingsSection);
  const collapsed = useStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useStore((s) => s.toggleSidebar);

  const screen = NAV_ITEMS.find((i) => i.id === activeScreen);
  const section =
    activeScreen === "settings" ? SETTINGS_SECTIONS.find((s) => s.id === settingsSection) : undefined;

  return (
    <header className="drag-region pr-titlebar-controls flex h-12 shrink-0 items-center gap-2 pl-3">
      <IconButton
        label={collapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
        size="icon-sm"
        className="no-drag"
        onClick={toggleSidebar}
      >
        <PanelLeft />
      </IconButton>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-small">
        <span className="text-fg-subtle">TypeEase AI</span>
        <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden="true" />
        <span className={section ? "text-fg-muted" : "font-medium text-fg"}>
          {screen?.label ?? "Dashboard"}
        </span>
        {section && (
          <>
            <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden="true" />
            <span className="truncate font-medium text-fg">{section.label}</span>
          </>
        )}
      </nav>
      <VoiceTyping />
    </header>
  );
}

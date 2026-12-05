/**
 * TypeEase AI - Application shell: sidebar, title bar and scrollable content.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Sidebar } from "../components/Sidebar";
import { TitleBar } from "../components/TitleBar";
import { useStore } from "../stores/uiStore";

export function MainLayout({ children }: { children: ReactNode }) {
  const activeScreen = useStore((s) => s.activeScreen);
  const settingsSection = useStore((s) => s.settingsSection);
  const scrollRef = useRef<HTMLElement>(null);

  // Each screen (and settings section) starts at the top.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [activeScreen, settingsSection]);

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TitleBar />
        <main ref={scrollRef} id="main-content" className="flex-1 overflow-y-auto" tabIndex={-1}>
          {/* Keyed wrapper gives each screen a short, restrained entrance. */}
          <div key={activeScreen} className="mx-auto w-full max-w-[1040px] animate-rise-in px-8 pb-12 pt-4">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

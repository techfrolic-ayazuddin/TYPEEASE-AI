/**
 * TypeEase AI - Settings (two-pane: section list + content).
 */
import { useSettingsStore } from "../../stores/settingsStore";
import { useStore } from "../../stores/uiStore";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "../../navigation";
import { cn } from "../../../../shared/ui/cn";
import { PageHeader } from "../../components/PageHeader";
import { WritingStyleSection } from "./sections/WritingStyleSection";
import { GeneralSection } from "./sections/GeneralSection";
import { LanguageSection } from "./sections/LanguageSection";
import { AiSection } from "./sections/AiSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { AppsSection } from "./sections/AppsSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import { PrivacySection } from "./sections/PrivacySection";
import { AdvancedSection } from "./sections/AdvancedSection";
import { AboutSection } from "./sections/AboutSection";

const SECTION_COMPONENTS: Record<SettingsSectionId, () => JSX.Element> = {
  "writing-style": WritingStyleSection,
  general: GeneralSection,
  language: LanguageSection,
  ai: AiSection,
  shortcuts: ShortcutsSection,
  apps: AppsSection,
  appearance: AppearanceSection,
  privacy: PrivacySection,
  advanced: AdvancedSection,
  about: AboutSection,
};

export function SettingsScreen() {
  const active = useStore((s) => s.settingsSection);
  const setSection = useStore((s) => s.setSettingsSection);
  const error = useSettingsStore((s) => s.error);
  const Section = SECTION_COMPONENTS[active] ?? GeneralSection;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Make TypeEase AI work the way you do." />

      <div className="grid grid-cols-[196px_minmax(0,1fr)] items-start gap-8">
        <nav aria-label="Settings sections" className="sticky top-0 space-y-0.5">
          {SETTINGS_SECTIONS.map((section) => {
            const selected = section.id === active;
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => setSection(section.id)}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "group flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-small font-medium",
                  "outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                  selected ? "bg-overlay-strong text-fg" : "text-fg-muted hover:bg-overlay hover:text-fg",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    selected ? "text-accent-fg" : "text-fg-subtle group-hover:text-fg-muted",
                  )}
                  aria-hidden="true"
                />
                <span className="flex-1">{section.label}</span>
                {section.upcoming ? (
                  <span className="text-caption font-medium text-fg-subtle">Soon</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div key={active} className="min-w-0 animate-fade-in">
          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-2.5 text-small text-danger"
            >
              {error}
            </p>
          ) : null}
          <Section />
        </div>
      </div>
    </div>
  );
}

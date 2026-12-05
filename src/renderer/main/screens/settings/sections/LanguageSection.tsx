import { Check, Globe } from "lucide-react";
import { Badge } from "../../../../../shared/ui/Badge";
import { Card } from "../../../../../shared/ui/Card";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";

const WRITING_LANGUAGES = [
  { name: "English", native: "English", sample: "Write clearly and confidently.", lang: "en" },
  { name: "Hindi", native: "हिन्दी", sample: "साफ़ और आत्मविश्वास से लिखें।", lang: "hi" },
  { name: "Hinglish", native: "Hinglish", sample: "Apni baat clearly aur confidently likho.", lang: "en" },
];

export function LanguageSection() {
  return (
    <div className="space-y-7">
      <SectionIntro
        title="Language"
        description="Choose the interface language and the languages you write in."
      />

      <SettingsGroup title="Interface">
        <SettingRow
          icon={<Globe />}
          title="Display language"
          description="More interface languages will be added in future updates."
          control={
            <span className="inline-flex h-8 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 text-small text-fg">
              <Check className="size-3.5 text-accent-fg" aria-hidden="true" />
              English
            </span>
          }
        />
      </SettingsGroup>

      <section className="space-y-2.5">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-small font-semibold text-fg">Writing languages</h3>
            <Badge variant="accent" size="sm">
              With writing tools
            </Badge>
          </div>
          <p className="mt-0.5 text-small text-fg-subtle">
            The writing assistant is being built for these languages, including mixed Hindi and English.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {WRITING_LANGUAGES.map((language) => (
            <Card key={language.name} padding="sm">
              <div className="flex items-baseline justify-between">
                <p className="text-body font-medium text-fg" lang={language.lang}>
                  {language.native}
                </p>
                {language.native !== language.name ? (
                  <span className="text-label text-fg-subtle">{language.name}</span>
                ) : null}
              </div>
              <p className="mt-2 text-small text-fg-muted" lang={language.lang}>
                {language.sample}
              </p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

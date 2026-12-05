import { Badge } from "../../../../../shared/ui/Badge";
import { BrandMark } from "../../../../../shared/ui/BrandMark";
import { Card } from "../../../../../shared/ui/Card";
import { Skeleton } from "../../../../../shared/ui/Skeleton";
import { useAppStore } from "../../../stores/appStore";
import { SettingsGroup } from "../SettingsPrimitives";

const STAGE_NAMES: Record<number, string> = {
  1: "Desktop foundation",
  2: "Selection capture",
  3: "Selection detection",
  4: "Floating assistant",
  5: "Real AI engine",
  6: "Apply (text replacement)",
  7: "Multi-provider AI",
  8: "Variations & comparison",
  9: "History & analytics",
};

export function AboutSection() {
  const info = useAppStore((s) => s.info);

  const rows: Array<[string, string | undefined]> = [
    ["Version", info?.version],
    ["Build", info ? (info.isPackaged ? "Release" : "Development") : undefined],
    ["Electron", info?.electronVersion],
    ["Chromium", info?.chromeVersion],
    ["Node.js", info?.nodeVersion],
    [
      "Platform",
      info ? `${info.platform === "win32" ? "Windows" : info.platform} · ${info.arch}` : undefined,
    ],
  ];

  return (
    <div className="space-y-7">
      <Card padding="lg" className="flex items-center gap-5">
        <BrandMark className="size-14" />
        <div className="min-w-0 flex-1">
          <h2 className="text-title font-semibold text-fg">TypeEase AI</h2>
          <p className="mt-0.5 text-body text-fg-muted">Write anywhere. Improve everywhere.</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {info ? (
            <Badge variant="accent">Version {info.version}</Badge>
          ) : (
            <Skeleton className="h-6 w-24 rounded-full" />
          )}
          <span className="text-label text-fg-subtle">
            Stage {info?.stage ?? 8} · {STAGE_NAMES[info?.stage ?? 8] ?? "In development"}
          </span>
        </div>
      </Card>

      <SettingsGroup title="System information">
        <dl className="divide-y divide-line-subtle">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between px-5 py-3">
              <dt className="text-small text-fg-muted">{label}</dt>
              <dd className="font-mono text-small text-fg" data-selectable>
                {value ?? <Skeleton className="h-3.5 w-20" />}
              </dd>
            </div>
          ))}
        </dl>
      </SettingsGroup>

      <p className="text-center text-label text-fg-subtle">
        © {new Date().getFullYear()} TypeEase AI. All rights reserved.
      </p>
    </div>
  );
}

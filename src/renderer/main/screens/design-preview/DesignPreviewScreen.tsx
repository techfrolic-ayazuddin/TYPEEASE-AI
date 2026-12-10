/**
 * TypeEase AI - Design Preview (development builds only).
 * Living reference for the shared component library in src/shared/ui.
 */
import { useCallback, useRef, useState, type ReactNode } from "react";
import { MenuPopover } from "../../../../shared/ui/MenuPopover";
import { Bell, Plus, Search, Settings2, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "../../../../shared/ui/Badge";
import { Button, IconButton } from "../../../../shared/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../../../shared/ui/Card";
import { Chip } from "../../../../shared/ui/Chip";
import { Drawer } from "../../../../shared/ui/Drawer";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { Textarea } from "../../../../shared/ui/Textarea";
import { Input } from "../../../../shared/ui/Input";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { SegmentedControl } from "../../../../shared/ui/SegmentedControl";
import { Skeleton, SkeletonCard, SkeletonText } from "../../../../shared/ui/Skeleton";
import { useToast } from "../../../../shared/ui/Toast";
import { Toggle } from "../../../../shared/ui/Toggle";
import { PageHeader } from "../../components/PageHeader";

const COLORS = [
  ["bg", "Background"],
  ["surface-1", "Surface 1"],
  ["surface-2", "Surface 2"],
  ["surface-3", "Surface 3"],
  ["fg", "Primary text"],
  ["fg-muted", "Secondary text"],
  ["fg-subtle", "Tertiary text"],
  ["accent", "Accent"],
  ["accent-soft", "Accent soft"],
  ["accent-fg", "Accent text"],
  ["success", "Success"],
  ["warning", "Warning"],
  ["danger", "Danger"],
] as const;

export function DesignPreviewScreen() {
  const { toast } = useToast();
  const [toggles, setToggles] = useState({ a: true, b: false });
  const [chips, setChips] = useState<string[]>(["Improve"]);
  const [segment, setSegment] = useState("week");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchor = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const toggleChip = (name: string) =>
    setChips((current) => (current.includes(name) ? current.filter((c) => c !== name) : [...current, name]));

  return (
    <div className="space-y-8">
      <Showcase
        title="Anchored menu"
        description="Portaled, viewport-aware menu with independent scrolling and keyboard navigation."
      >
        <Button
          ref={menuAnchor}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          Open menu
        </Button>
        {menuOpen && (
          <MenuPopover anchor={menuAnchor} onClose={closeMenu} label="Preview choices">
            {["Selected choice", "Another choice"].map((label, index) => (
              <button
                key={label}
                role="menuitemradio"
                aria-checked={index === 0}
                className="block w-full rounded-md px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-accent"
                onClick={() => {
                  closeMenu();
                  menuAnchor.current?.focus();
                }}
              >
                {label}
              </button>
            ))}
          </MenuPopover>
        )}
      </Showcase>
      <Textarea aria-label="Writing instructions preview" placeholder="Your writing instructions" rows={3} />
      <PageHeader
        eyebrow="Development only"
        title="Design Preview"
        description="Shared components from src/shared/ui with their variants and states."
      />

      <Showcase
        title="Color tokens"
        description="Defined in src/shared/design/tokens.css and mapped to Tailwind."
      >
        <div className="grid grid-cols-4 gap-3 lg:grid-cols-7">
          {COLORS.map(([token, label]) => (
            <div key={token} className="space-y-1.5">
              <div
                className="h-12 rounded-lg border border-line"
                style={{ background: `var(--color-${token})` }}
                aria-hidden="true"
              />
              <p className="text-label font-medium text-fg">{label}</p>
              <p className="font-mono text-caption text-fg-subtle">{token}</p>
            </div>
          ))}
        </div>
      </Showcase>

      <Showcase
        title="Typography"
        description="Inter with Noto Sans Devanagari for Hindi, Segoe UI Variable fallback."
      >
        <div className="space-y-2">
          <p className="text-display font-semibold">Display: Write anywhere</p>
          <p className="text-title font-semibold">Title: Improve everywhere</p>
          <p className="text-heading font-semibold">Heading: Section heading</p>
          <p className="text-body">Body: The quick brown fox jumps over the lazy dog.</p>
          <p className="text-small text-fg-muted">Small: Supporting description text.</p>
          <p className="text-label text-fg-subtle">Label: Metadata and captions</p>
          <p className="text-body" lang="hi">
            हिन्दी: टाइपईज़ एआई आपकी लेखन में मदद करेगा।
          </p>
        </div>
      </Showcase>

      <Showcase
        title="Buttons"
        description="Primary, secondary, ghost, danger and icon variants with loading and disabled states."
      >
        <div className="space-y-4">
          <Row>
            <Button>
              <Sparkles />
              Primary
            </Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">
              <Trash2 />
              Danger
            </Button>
            <IconButton label="Search">
              <Search />
            </IconButton>
            <IconButton label="Settings" variant="secondary">
              <Settings2 />
            </IconButton>
          </Row>
          <Row>
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
            <Button variant="secondary" disabled>
              Disabled
            </Button>
          </Row>
        </div>
      </Showcase>

      <div className="grid gap-6 lg:grid-cols-2">
        <Showcase title="Badges">
          <Row>
            <Badge variant="success" dot>
              Active
            </Badge>
            <Badge variant="warning" dot>
              Paused
            </Badge>
            <Badge variant="danger">Error</Badge>
            <Badge variant="accent">Planned</Badge>
            <Badge>Neutral</Badge>
            <Badge variant="outline">Outline</Badge>
            <Badge size="sm">Small</Badge>
          </Row>
        </Showcase>

        <Showcase title="Chips">
          <Row>
            {["Improve", "Grammar", "Translate"].map((name) => (
              <Chip key={name} selected={chips.includes(name)} onClick={() => toggleChip(name)}>
                {name}
              </Chip>
            ))}
            <Chip size="sm" count={0}>
              With count
            </Chip>
            <Chip disabled>Disabled</Chip>
          </Row>
        </Showcase>

        <Showcase title="Toggles and segmented control">
          <div className="space-y-4">
            <Row>
              <label className="flex items-center gap-3 text-small">
                <Toggle checked={toggles.a} onCheckedChange={(a) => setToggles((t) => ({ ...t, a }))} />
                Enabled
              </label>
              <label className="flex items-center gap-3 text-small">
                <Toggle checked={toggles.b} onCheckedChange={(b) => setToggles((t) => ({ ...t, b }))} />
                Off
              </label>
              <label className="flex items-center gap-3 text-small text-fg-muted">
                <Toggle disabled checked />
                Disabled
              </label>
              <Toggle size="sm" defaultChecked aria-label="Small toggle" />
            </Row>
            <SegmentedControl
              aria-label="Range"
              value={segment}
              onChange={setSegment}
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
                { value: "month", label: "Month" },
                { value: "year", label: "Year", disabled: true },
              ]}
            />
          </div>
        </Showcase>

        <Showcase title="Toast" description="Radix Toast with an accessible live region.">
          <Row>
            <Button
              variant="secondary"
              onClick={() =>
                toast({
                  variant: "success",
                  title: "Preferences saved",
                  description: "Your changes are live.",
                })
              }
            >
              Success
            </Button>
            <Button
              variant="secondary"
              onClick={() => toast({ title: "Heads up", description: "A neutral message." })}
            >
              <Bell />
              Info
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toast({ variant: "warning", title: "Check this", description: "Something needs attention." })
              }
            >
              Warning
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toast({ variant: "danger", title: "Something failed", description: "Nothing was changed." })
              }
            >
              Error
            </Button>
          </Row>
        </Showcase>
      </div>

      <Showcase title="Inputs and keys">
        <div className="grid gap-4 md:grid-cols-2">
          <Input placeholder="Search…" icon={<Search />} aria-label="Example search" />
          <Input placeholder="Disabled" disabled aria-label="Disabled input" />
          <Row>
            <KeyCombo keys={["Ctrl", "K"]} />
            <KeyCombo keys={["Ctrl", "Shift", "Space"]} />
          </Row>
        </div>
      </Showcase>

      <div className="grid gap-6 lg:grid-cols-2">
        <Showcase title="Skeleton">
          <div className="space-y-4">
            <Skeleton className="h-4 w-1/2" />
            <SkeletonText lines={3} />
            <SkeletonCard />
          </div>
        </Showcase>
        <Showcase title="Card and empty state">
          <Card variant="elevated">
            <CardHeader>
              <div>
                <CardTitle>Elevated card</CardTitle>
                <CardDescription>Header, content and footer slots.</CardDescription>
              </div>
              <Badge variant="accent">New</Badge>
            </CardHeader>
            <CardContent className="text-small text-fg-muted">
              Cards group related content on a surface.
            </CardContent>
            <CardFooter>
              <Button size="sm">Action</Button>
              <Button size="sm" variant="ghost">
                Cancel
              </Button>
            </CardFooter>
          </Card>
          <Card padding="none" className="mt-4">
            <EmptyState
              compact
              icon={<Plus />}
              title="Nothing here yet"
              description="Empty states explain what will appear and how to get started."
            />
          </Card>
        </Showcase>
        <Showcase
          title="Drawer"
          description="Right-side modal sheet: Esc or the backdrop closes it, focus stays inside and returns to the opener."
        >
          <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
            <Settings2 aria-hidden="true" />
            Open drawer
          </Button>
          <Drawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            title="Configure example"
            description="Used by Settings → AI for provider configuration."
            footer={
              <>
                <span className="flex-1" />
                <Button variant="secondary" size="sm" onClick={() => setDrawerOpen(false)}>
                  Done
                </Button>
              </>
            }
          >
            <div className="space-y-3">
              <Input placeholder="A field inside the drawer" aria-label="Example field" />
              <p className="text-small text-fg-muted">
                Content scrolls inside the sheet; the footer stays put.
              </p>
            </div>
          </Drawer>
        </Showcase>
      </div>
    </div>
  );
}

function Showcase({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card padding="lg">
      <div className="mb-5">
        <h2 className="text-heading font-semibold text-fg">{title}</h2>
        {description ? <p className="mt-0.5 text-small text-fg-muted">{description}</p> : null}
      </div>
      {children}
    </Card>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

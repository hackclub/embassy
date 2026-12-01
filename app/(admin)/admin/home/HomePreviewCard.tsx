import { MegaphoneIcon, PinIcon } from "lucide-react";
import MetricTile from "@/components/console/MetricTile";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { BannerRow } from "./BannerFields";
import type { PinnedProjectRow } from "./HomeAdminClient";

const toneClasses: Record<BannerRow["tone"], string> = {
  INFO: "border-status-info-border bg-status-info-bg text-status-info-fg",
  SUCCESS:
    "border-status-success-border bg-status-success-bg text-status-success-fg",
  WARNING:
    "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
  ERROR:
    "border-status-danger-border bg-status-danger-bg text-status-danger-fg",
};

export default function HomePreviewCard({
  banners,
  pinnedProjects,
}: {
  banners: BannerRow[];
  pinnedProjects: PinnedProjectRow[];
}) {
  const activeBanners = banners.filter((banner) => banner.isActive);
  const visiblePins = pinnedProjects.filter((project) => !project.isFlagged);

  return (
    <div className="space-y-3 xl:sticky xl:top-4">
      <div className="grid grid-cols-2 gap-3">
        <MetricTile
          label="Live banners"
          value={activeBanners.length}
          hint={`${banners.length - activeBanners.length} hidden`}
          icon={MegaphoneIcon}
          tone={activeBanners.length > 0 ? "success" : "default"}
        />
        <MetricTile
          label="Pinned projects"
          value={visiblePins.length}
          hint={`${pinnedProjects.length - visiblePins.length} flagged`}
          icon={PinIcon}
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>What makers see</CardTitle>
          <CardDescription>
            Active banners and unflagged pinned projects on the home tab.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {activeBanners.length === 0 && visiblePins.length === 0 && (
            <p className="text-sm text-muted-foreground">
              The home tab shows no banners or pinned projects right now.
            </p>
          )}
          {activeBanners.map((banner) => (
            <div
              key={banner.id}
              className={`rounded-lg border p-3 text-sm ${toneClasses[banner.tone]}`}
            >
              <p className="font-semibold">{banner.title}</p>
              {banner.body && <p className="mt-1">{banner.body}</p>}
              {banner.linkUrl && (
                <p className="mt-1 underline underline-offset-4">
                  {banner.linkLabel || banner.linkUrl}
                </p>
              )}
            </div>
          ))}
          {visiblePins.length > 0 && (
            <ul role="list" className="divide-y rounded-lg border text-sm">
              {visiblePins.map((project) => (
                <li
                  key={project.id}
                  className="flex items-baseline justify-between gap-3 px-3 py-2"
                >
                  <span className="truncate font-medium">{project.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    by {project.makerName ?? "a maker"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { PlusIcon, TrashIcon } from "lucide-react";
import {
  deleteHomeBannerAction,
  upsertHomeBannerAction,
} from "@/app/actions/homePage";
import type { HomePageFormState } from "@/app/actions/homePage";
import PageHeader from "@/components/console/page-header";
import FormAlerts from "@/components/console/form-alerts";
import { StatusPill } from "@/components/console/status-pill";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import BannerFields, { type BannerRow } from "./BannerFields";
import HomePreviewCard from "./HomePreviewCard";
import PinProjectButton from "./PinProjectButton";

export type PinnedProjectRow = {
  id: string;
  title: string;
  makerName: string | null;
  isFlagged: boolean;
};

export default function HomeAdminClient({
  banners,
  pinnedProjects,
}: {
  banners: BannerRow[];
  pinnedProjects: PinnedProjectRow[];
}) {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Home page"
        description="Banners and pinned projects that every maker sees on their home tab."
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-8">
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Banners</h2>
            {banners.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No banners yet. Add the first one below.
              </p>
            )}
            {banners.map((banner) => (
              <BannerEditor key={banner.id} banner={banner} />
            ))}
            <NewBannerForm />
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Pinned projects</h2>
            {pinnedProjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing pinned. Open a project from{" "}
                <Link
                  href="/admin/projects"
                  className="underline underline-offset-4"
                >
                  Projects
                </Link>{" "}
                and choose Pin to home.
              </p>
            ) : (
              <ul role="list" className="space-y-3">
                {pinnedProjects.map((project) => (
                  <li key={project.id}>
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/projects/${project.id}`}
                            className="underline underline-offset-4"
                          >
                            {project.title}
                          </Link>
                          <span className="text-sm font-normal text-muted-foreground">
                            by {project.makerName ?? "a maker"}
                          </span>
                          {project.isFlagged && (
                            <StatusPill tone="warning">
                              Flagged, hidden from home
                            </StatusPill>
                          )}
                        </CardTitle>
                        <CardAction>
                          <PinProjectButton projectId={project.id} isPinned />
                        </CardAction>
                      </CardHeader>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <HomePreviewCard banners={banners} pinnedProjects={pinnedProjects} />
      </div>
    </div>
  );
}

function BannerEditor({ banner }: { banner: BannerRow }) {
  const [state, action, pending] = useActionState<HomePageFormState, FormData>(
    upsertHomeBannerAction,
    undefined,
  );
  const [deleteState, deleteAction, deleting] = useActionState<
    HomePageFormState,
    FormData
  >(deleteHomeBannerAction, undefined);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <h3>{banner.title}</h3>
          <StatusPill tone={banner.isActive ? "success" : "neutral"}>
            {banner.isActive ? "Active" : "Hidden"}
          </StatusPill>
        </CardTitle>
        <CardAction>
          <form action={deleteAction}>
            <input type="hidden" name="bannerId" value={banner.id} />
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={deleting}
            >
              <TrashIcon aria-hidden="true" />
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </form>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        <FormAlerts error={deleteState?.error} />
        <FormAlerts error={state?.error} ok={state?.ok} />
        <form action={action}>
          <input type="hidden" name="bannerId" value={banner.id} />
          <BannerFields banner={banner} idPrefix={`banner-${banner.id}`} />
          <Button type="submit" size="sm" className="mt-3" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function NewBannerForm() {
  const [state, action, pending] = useActionState<HomePageFormState, FormData>(
    upsertHomeBannerAction,
    undefined,
  );
  const [settled, setSettled] = useState(state);
  const [createKey, setCreateKey] = useState(0);
  if (state !== settled) {
    setSettled(state);
    if (state?.ok) setCreateKey((key) => key + 1);
  }

  return (
    <Card className="border-govuk-border border-dashed">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PlusIcon className="size-4" aria-hidden="true" />
          <h3>Add a banner</h3>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <FormAlerts error={state?.error} ok={state?.ok} />
        <form key={createKey} action={action}>
          <BannerFields idPrefix="new-banner" />
          <Button type="submit" size="sm" className="mt-3" disabled={pending}>
            {pending ? "Creating…" : "Create banner"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

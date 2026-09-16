import Image from "next/image";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { isHackatimeConfigured } from "@/lib/hackatime";
import { getBalance } from "@/lib/services/credits.service";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MeTabs from "./MeTabs";
import GliderHero from "./skin/GliderHero";
import PixelButton from "./skin/PixelButton";
import StreakMeter from "./skin/StreakMeter";
import { pickGreeting } from "@/lib/pixel/greeting";
import { getDailyStreak } from "@/lib/streak";
import { toProjectCardData, attachGithubMeta, attachHackatimeStats } from "./projectData";
import { displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import {
  MoonIcon,
  PeopleIcon,
  SparkleIcon,
  GliderIcon,
} from "./skin/PixelIcons";

function TaskRow({
  done,
  href,
  title,
  desc,
  icon,
  iconInk = "text-pix-purple",
}: {
  done: boolean;
  href?: string;
  title: string;
  desc: string;
  icon: React.ReactNode;
  iconInk?: string;
}) {
  const box = (
    <span
      aria-hidden="true"
      className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center border-2 text-[0.55rem] leading-none transition-colors ${
        done
          ? "border-pix-yellow bg-pix-yellow text-pix-void"
          : `border-current ${iconInk}`
      }`}
    >
      {done ? "✓" : icon}
    </span>
  );
  const head = (
    <span
      className={`font-inconsolata text-xs font-bold uppercase tracking-[0.12em] ${
        done
          ? "text-pix-ink/55"
          : "text-pix-ink group-hover:text-pix-yellow"
      }`}
    >
      {title}
    </span>
  );
  const meta = (
    <span className="ml-[28px] mt-1 block text-[0.7rem] leading-snug text-pix-ink/40">
      {desc}
    </span>
  );

  return (
    <li className="py-2 first:pt-1.5 last:pb-0">
      {href && !done ? (
        <Link href={href} className="group block">
          <span className="flex items-center gap-2.5">
            {box}
            {head}
          </span>
          {meta}
        </Link>
      ) : (
        <>
          <span className="flex items-center gap-2.5">
            {box}
            {head}
          </span>
          {meta}
        </>
      )}
    </li>
  );
}

function StatusTag({ status }: { status: string }) {
  const cls =
    status === "ACCEPTED"
      ? "text-pix-yellow"
      : status === "SUBMITTED"
        ? "text-pix-lilac"
        : "text-pix-ink/50";
  return <span className={`pix-tag ${cls}`}>{status}</span>;
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <span className="pix-card inline-flex items-baseline gap-1.5 px-2.5 py-1.5">
      <b className="font-pixel-hackers text-base leading-none text-pix-yellow">
        {value}
      </b>
      <span className="font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.15em] text-pix-ink/60">
        {label}
      </span>
    </span>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default async function MeHome({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime } = await searchParams;

  const configured = isHackatimeConfigured();
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { hackatimeUid: true, name: true },
  });
  const linked = Boolean(dbUser?.hackatimeUid);

  const projects = await prisma.project.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    include: {
      journalEntries: {
        orderBy: { entryDate: "desc" },
        select: { id: true, title: true, content: true, entryDate: true },
      },
      submissions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          status: true,
          reviewReason: true,
          hackatimeHours: true,
          ariPhase: true,
          ariSendError: true,
        },
      },
    },
  });

  const [submissions, balance, streak] = await Promise.all([
    prisma.submission.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        status: true,
        hackatimeHours: true,
        creditsAwarded: true,
        createdAt: true,
      },
    }),
    getBalance(user.id),
    getDailyStreak(user.id),
  ]);

  const projectCount = projects.length;

  const recentEntries = projects
    .flatMap((p) =>
      p.journalEntries.map((e) => ({ ...e, projectTitle: p.title })),
    )
    .sort((a, b) => b.entryDate.getTime() - a.entryDate.getTime())
    .slice(0, 4);

  const journalCount = projects.reduce(
    (n, p) => n + p.journalEntries.length,
    0,
  );

  const projectCards = await attachHackatimeStats(
    await attachGithubMeta(projects.map(toProjectCardData)),
    user.id,
  );

  const hasJournalEntries = projectCards.some((p) => p.journalEntries.length > 0);

  const tasksDone = {
    hackatime: linked,
    project: projectCount > 0,
  };

  const onboardingDone = linked && projectCount > 0 && hasJournalEntries;

  const firstName = dbUser?.name ? (dbUser.name.split(" ")[0] ?? null) : null;

  return (
    <>
      <GliderHero className="px-4 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
        <div className="pix-on-cream mx-auto max-w-6xl">
          <header className="mb-6 flex flex-col items-start gap-3">
          <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-black sm:text-5xl lg:text-6xl">
            {pickGreeting(new Date(), firstName)}
          </h1>
          <StreakMeter linked={streak.linked} days={streak.days} streak={streak.streak} />
            <div className="flex flex-wrap gap-3">
              <Stat value={projectCount} label="projects" />
              <Stat value={journalCount} label="journal entries" />
              <Stat value={balance} label="credits" />
            </div>
          </header>

          <MeTabs tone="cream" />

          {hackatime === "linked" && (
            <div
              className="mb-6 border-2 border-pix-purple bg-pix-purple/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-purple">
                Hackatime linked
              </p>
              <p className="text-sm text-black/70">
                Your credits are ready to spend in the shop.
              </p>
            </div>
          )}
          {hackatime === "unlinked" && (
            <div
              className="mb-6 border-2 border-pix-magenta bg-pix-magenta/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-magenta">
                Hackatime unlinked
              </p>
              <p className="text-sm text-black/70">
                Your Hackatime account has been disconnected.
              </p>
            </div>
          )}

          <section aria-label="Your projects" className="relative mt-2">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <h2 className="font-pixel-hackers text-3xl leading-none text-black sm:text-4xl">
                Your projects
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                {!linked && (
                  <PixelButton
                    href="/api/hackatime/authorize"
                    cols={8}
                    count={28}
                  >
                    link hackatime
                  </PixelButton>
                )}
                <NewProjectButton />
              </div>
            </div>
            <div
              className={`grid items-start gap-5 ${
                onboardingDone ? "" : "lg:grid-cols-[minmax(0,1fr)_320px]"
              }`}
            >
              {projectCount === 0 ? (
                <div className="pix-card flex min-h-[240px] flex-col items-center justify-center px-6 py-14 text-center">
                  <SparkleIcon className="mb-3 h-5 w-5 text-pix-yellow" />
                  <h3 className="font-pixel-hackers text-3xl leading-tight text-pix-ink sm:text-4xl">
                    nothing built yet
                  </h3>
                  <p className="mx-auto mt-4 max-w-sm text-base font-semibold leading-relaxed text-pix-ink/70">
                    This is where everything you make shows up. Hit{" "}
                    <span className="text-pix-yellow">+ new project</span> to
                    start keeping a build journal.
                  </p>
                </div>
              ) : (
                <div className="grid min-w-0 gap-5 sm:grid-cols-2">
                  {projectCards.map((project) => (
                    <ProjectCard key={project.id} project={project} />
                  ))}
                  <NewProjectButton variant="tile" />
                </div>
              )}

              {!onboardingDone && (
              <aside aria-label="Getting started" className="min-w-0">
                <div className="pix-card p-4">
                  <h2 className="mb-1 border-b-2 border-pix-ink/15 pb-2.5 font-polysans text-sm font-semibold uppercase tracking-[0.18em] text-pix-yellow">
                    Getting started
                  </h2>
                  <ul className="divide-y divide-pix-ink/10" role="list">
                    <TaskRow
                      done={tasksDone.hackatime}
                      href={linked ? undefined : "/api/hackatime/authorize"}
                      title="Link Hackatime"
                      desc="Connect your Hackatime account"
                      icon={<GliderIcon className="h-[11px] w-[11px]" />}
                      iconInk="text-[#ffee00]"
                    />
                    <TaskRow
                      done={tasksDone.project}
                      title="Add a project"
                      desc="Start building something"
                      icon={<MoonIcon className="h-[11px] w-[11px]" />}
                      iconInk="text-pix-purple"
                    />
                    <TaskRow
                      done={hasJournalEntries}
                      href={tasksDone.project ? "/me/projects" : undefined}
                      title="Write a journal entry"
                      desc="Document your work"
                      icon={<PeopleIcon className="h-[11px] w-[11px]" />}
                      iconInk="text-pix-magenta"
                    />
                  </ul>
                  {!configured && (
                    <div className="mt-3 border-t-2 border-pix-ink/15 pt-2.5">
                      <p className="font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.18em] text-pix-ink/40">
                        <span aria-hidden="true" className="text-pix-magenta">
                          ●
                        </span>{" "}
                        Hackatime unavailable
                      </p>
                      <p className="mt-1 ml-[0.9em] text-[0.7rem] leading-snug text-pix-ink/45">
                        Linking isn&apos;t available on this deployment.
                      </p>
                    </div>
                  )}
                </div>
              </aside>
              )}
            </div>
          </section>

          <div className="mt-14">
            <div className="min-w-0">
              {recentEntries.length > 0 && (
                <section aria-label="Recent journal entries">
                  <div className="mb-4 flex items-end justify-between gap-4">
                    <h2 className="font-pixel-hackers text-xl leading-tight text-black sm:text-2xl">
                      Recent journal entries
                    </h2>
                    <Link
                      href="/me/journal"
                      className="pix-link font-inconsolata text-sm font-bold uppercase"
                    >
                      View all
                    </Link>
                  </div>
                  <ul className="grid gap-4 sm:grid-cols-2" role="list">
                    {recentEntries.map((entry) => (
                  <li
                    key={entry.id}
                    className="pix-card p-5"
                  >
                    <p className="font-inconsolata text-xs font-bold uppercase tracking-wide text-pix-yellow">
                      {entry.projectTitle}
                    </p>
                    <h3 className="mt-1 text-lg font-extrabold leading-tight">
                      {displayLogTitle(entry.title).title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-pix-ink/60">
                      {previewLog(entry.content, 30).text}
                      {previewLog(entry.content, 30).truncated && (
                        <span className="text-pix-ink/35">…</span>
                      )}
                    </p>
                    <p className="mt-3 font-inconsolata text-[0.62rem] uppercase tracking-[0.14em] text-pix-ink/25">
                      {logDateLabel(entry.entryDate.toISOString())}
                    </p>
                  </li>
                    ))}
                  </ul>
                </section>
              )}

              {submissions.length > 0 && (
                <section className="mt-12">
                  <h2 className="mb-4 font-pixel-hackers text-xl leading-tight text-black sm:text-2xl">
                    Your submissions
                  </h2>
                  <div className="pix-card px-5 py-1">
                    <ul role="list">
                      {submissions.map((s) => (
                        <li
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-3 border-b border-pix-ink/15 py-4 last:border-b-0"
                        >
                          <div>
                            <p className="font-semibold">{s.title}</p>
                            <p className="font-inconsolata text-sm text-pix-ink/50">
                              {dateFmt.format(s.createdAt)}
                              {s.creditsAwarded !== null &&
                                ` · earned ${s.creditsAwarded} credits`}
                            </p>
                          </div>
                          <StatusTag status={s.status} />
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      </GliderHero>

      <section
        id="pix-dark"
        data-header-dark
        aria-label="Personal space"
        className="bg-pix-void"
      >
        <div className="mx-auto grid min-h-[85vh] max-w-6xl items-center gap-x-12 gap-y-10 px-6 py-20 md:grid-cols-[520px_minmax(0,1fr)]">
          <Image
            src="/heidi.png"
            alt="Heidi"
            width={952}
            height={610}
            className="h-auto w-full max-w-[520px] justify-self-start"
          />
          <div className="max-w-lg font-polysans font-semibold text-pix-ink/85 md:justify-self-start">
            <p className="text-lg leading-relaxed">
              Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do
              eiusmod tempor incididunt ut labore et dolore magna aliqua.
            </p>
            <p className="mt-5 text-base leading-relaxed text-pix-ink/60">
              Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris
              nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in
              reprehenderit in voluptate velit esse cillum dolore.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

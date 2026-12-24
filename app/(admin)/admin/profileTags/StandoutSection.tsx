import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { prisma } from '@/lib/prisma';
import { badgePoints } from '@/lib/profile/awardBadges';
import StandoutButton from './StandoutButton';

const resultLimit = 20;
const select = {
  id: true,
  title: true,
  standoutAt: true,
  user: { select: { makerProfile: { select: { username: true } } } }
} as const;

export default async function StandoutSection({ query }: { query: string }) {
  const term = query.trim();
  const [found, standouts] = await Promise.all([
    term.length < 2
      ? []
      : prisma.project.findMany({
          where: {
            deletedAt: null,
            permanentlyRejectedAt: null,
            standoutAt: null,
            submissions: { some: { status: 'ACCEPTED' } },
            OR: [
              { title: { contains: term, mode: 'insensitive' } },
              { user: { makerProfile: { is: { username: { contains: term.toLowerCase() } } } } }
            ]
          },
          orderBy: { createdAt: 'desc' },
          take: resultLimit,
          select
        }),
    prisma.project.findMany({
      where: { standoutAt: { not: null } },
      orderBy: { standoutAt: 'desc' },
      select
    })
  ]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Standout projects</CardTitle>
        <CardDescription>
          Mark projects of really good quality. Each one gives its makers {badgePoints.standout}{' '}
          points, and the top badge needs one.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form method="get" className="flex gap-2">
          <Input
            name="project"
            defaultValue={query}
            aria-label="Approved project or username"
            placeholder="approved project or username"
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        {term && found.length === 0 ? (
          <p className="text-muted-foreground text-sm">No other approved project found.</p>
        ) : null}
        <ul className="divide-y">
          {[...found, ...standouts].map((project) => (
            <li key={project.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 break-words">
                {project.title}{' '}
                <span className="text-muted-foreground">
                  {project.user.makerProfile?.username ?? 'no profile'}
                </span>
              </span>
              <StandoutButton projectId={project.id} isStandout={project.standoutAt !== null} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

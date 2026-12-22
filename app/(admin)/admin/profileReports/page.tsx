import { authorName, slackNamesFor } from '@/app/(site)/me/explore/slackAuthors';
import PageHeader from '@/components/console/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { requireAdminPage } from '@/lib/guards';
import { prisma } from '@/lib/prisma';
import { ClearProfileForm, HidePageForm, ReportButtons } from './ReportControls';

export default async function ProfileReportsPage() {
  await requireAdminPage();
  // usernames and slack names only, never who someone is
  const comments = await prisma.profileComment.findMany({
    where: { reports: { some: { resolvedAt: null } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      body: true,
      deletedAt: true,
      author: { select: { slackId: true, makerProfile: { select: { username: true } } } },
      profileUser: { select: { makerProfile: { select: { username: true } } } },
      _count: { select: { reports: { where: { resolvedAt: null } } } }
    }
  });
  const names = await slackNamesFor(comments.map((comment) => comment.author.slackId));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile reports"
        description="Comments on makers' public pages that someone reported. Only signed-in makers can see comments."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Reported comments</CardTitle>
            <CardDescription>Up to the 100 newest.</CardDescription>
          </CardHeader>
          <CardContent>
            {comments.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing to look at.</p>
            ) : (
              <ul className="divide-y">
                {comments.map((comment) => (
                  <li key={comment.id} className="space-y-2 py-4">
                    <p className="text-muted-foreground text-sm">
                      {comment.author.makerProfile?.username ?? authorName(comment.author, names)} on{' '}
                      {comment.profileUser.makerProfile?.username ?? 'a removed page'} ·{' '}
                      {comment._count.reports} {comment._count.reports === 1 ? 'report' : 'reports'}
                      {comment.deletedAt ? ' · already deleted from the page' : ''}
                    </p>
                    <p className="break-words">{comment.body}</p>
                    <ReportButtons commentId={comment.id} deleted={comment.deletedAt !== null} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Hide a page</CardTitle>
            <CardDescription>
              Takes the whole page down. The maker can&apos;t turn it back on until you unlock it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <HidePageForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Clear a bio and links</CardTitle>
            <CardDescription>Removes both from a maker&apos;s public page.</CardDescription>
          </CardHeader>
          <CardContent>
            <ClearProfileForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

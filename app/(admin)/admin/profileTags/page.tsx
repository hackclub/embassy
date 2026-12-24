import PageHeader from '@/components/console/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { requireAdminPage } from '@/lib/guards';
import { prisma } from '@/lib/prisma';
import BadgeSection from './BadgeSection';
import CreateTagForm from './CreateTagForm';
import EmojiBlocklist from './EmojiBlocklist';
import StandoutSection from './StandoutSection';
import { GiveTagForm, TakeTagButton } from './TagControls';

export default async function ProfileTagsPage({
  searchParams
}: {
  searchParams: Promise<{ maker?: string; project?: string }>;
}) {
  await requireAdminPage();
  const { maker, project } = await searchParams;
  // usernames only: this screen never needs to know who someone is
  const tags = await prisma.profileTag.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      color: true,
      awards: {
        orderBy: { awardedAt: 'desc' },
        select: { user: { select: { makerProfile: { select: { username: true } } } } }
      }
    }
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Badges"
        description="Badges and tags shown on makers' public pages. Anyone can see them, so keep tags kind and never personal."
      />
      <BadgeSection query={typeof maker === 'string' ? maker.slice(0, 200) : ''} />
      <StandoutSection query={typeof project === 'string' ? project.slice(0, 200) : ''} />
      <EmojiBlocklist />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New tag</CardTitle>
            <CardDescription>Names are up to 24 characters.</CardDescription>
          </CardHeader>
          <CardContent>
            <CreateTagForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Tags</CardTitle>
          </CardHeader>
          <CardContent>
            {tags.length === 0 ? (
              <p className="text-muted-foreground text-sm">No tags yet.</p>
            ) : (
              <ul className="divide-y">
                {tags.map((tag) => (
                  <li key={tag.id} className="space-y-3 py-4">
                    <p className="font-bold break-all">
                      {tag.name}{' '}
                      <span className="text-muted-foreground text-sm font-normal">
                        {tag.color}
                      </span>
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {tag.awards.map(({ user }) =>
                        user.makerProfile ? (
                          <li key={user.makerProfile.username}>
                            <TakeTagButton tagId={tag.id} username={user.makerProfile.username} />
                          </li>
                        ) : null
                      )}
                    </ul>
                    <GiveTagForm tagId={tag.id} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

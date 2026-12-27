import { S3Client } from '@aws-sdk/client-s3';
import { beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';

// a real little cache, so a missing expiry would show up as a stale page
const cached = new Map<string, unknown>();
mock.module('next/cache', () => ({
  unstable_cache:
    <Value>(run: (userId: string) => Promise<Value>) =>
    async (userId: string) => {
      if (!cached.has(userId)) cached.set(userId, await run(userId));
      return cached.get(userId) as Value;
    },
  revalidateTag: () => cached.clear()
}));

type Where = Record<string, unknown>;
type Row = {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  userId: string;
  flaggedAt: Date | null;
  deletedAt: Date | null;
  permanentlyRejectedAt: Date | null;
  status: string;
  hidden: boolean;
};

let maker: {
  userId: string;
  isPublic: boolean;
  bio: string | null;
  links: string[];
  accent: string;
  banner: string;
  font: string;
  stickers: unknown;
  user: {
    bannedAt: Date | null;
    image: string | null;
    slackId: string | null;
    profileBadgeAwards: { badge: string }[];
    profileTagAwards: { tag: { name: string; color: string } }[];
  };
} | null;
let rows: Row[] = [];
let lastSelect: Where = {};

const findMany = mock(async (query: { where: Where; select: Where }) => {
  const { where } = query;
  lastSelect = query.select;
  const statuses = (where.submissions as { some: { status: { in: string[] } } }).some.status.in;
  const hides = (where.profileHiddenBy as { none: { userId: string } }).none.userId;
  return rows
    .filter(
      (row) =>
        row.userId === where.userId &&
        (where.flaggedAt !== null || !row.flaggedAt) &&
        (where.deletedAt !== null || !row.deletedAt) &&
        (where.permanentlyRejectedAt !== null || !row.permanentlyRejectedAt) &&
        statuses.includes(row.status) &&
        !(row.hidden && hides === row.userId)
    )
    .map(({ id, title, thumbnailUrl, githubUrl, demoUrl }) => ({
      id,
      title,
      thumbnailUrl,
      githubUrl,
      demoUrl
    }));
});

type Ship = {
	projectId: string;
	ariApprovedHours: number;
	aiProject?: boolean;
	project: { standoutAt: Date | null };
};
let ships: Ship[] = [];
let shipWhere: unknown;
const badgeTables = {
  submission: {
    findMany: async ({ where }: { where: unknown }) => {
      shipWhere = where;
      return ships;
    }
  },
  user: { findUnique: async () => ({ hackatimeUid: '7' }) },
  hackatimeDay: {
    findMany: async () =>
      ['2026-12-20', '2026-12-21', '2026-12-23'].map((day) => ({ day, seconds: 3600 }))
  }
};

mock.module('@/lib/prisma', () => ({
  prisma: {
    makerProfile: {
      findUnique: async ({ where }: { where: { username: string } }) =>
        where.username === 'pixel' ? maker : null
    },
    project: { findMany },
    ...badgeTables,
    profileBadgePicture: {
      findMany: async () => [
        {
          badge: 'consul',
          imageUrl: `https://images.example.test/shop/user_secret/${'a'.repeat(32)}.webp`,
          credit: 'otter'
        }
      ]
    }
  }
}));
mock.module('../prisma', () => ({
  prisma: {
    makerProfile: {
      findUnique: async ({ where }: { where: { username: string } }) =>
        where.username === 'pixel' ? maker : null
    },
    project: { findMany },
    ...badgeTables,
    profileBadgePicture: {
      findMany: async () => [
        {
          badge: 'consul',
          imageUrl: `https://images.example.test/shop/user_secret/${'a'.repeat(32)}.webp`,
          credit: 'otter'
        }
      ]
    }
  }
}));

process.env.R2_PUBLIC_URL = 'https://images.example.test';
for (const key of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
  process.env[key] = 'placeholder';
}

let viewer: { id: string } | null = null;
const activeUser = { getActiveUser: async () => viewer };
mock.module('../active-user', () => activeUser);
mock.module('@/lib/active-user', () => activeUser);

const { getPublicProfile, pictureToken } = await import('./publicProfile');
const { projectSlug } = await import('./projectPath');
const avatarRoute = await import('../../app/u/[username]/avatar/route');
const pictureRoute = await import('../../app/u/[username]/picture/[token]/route');
const avatarLibrary = await import('../avatar');
const { expireExplore } = await import('../exploreCache');

const fileName = `${'a'.repeat(32)}.webp`;
const ownPicture = `https://images.example.test/thumbnails/user_secret/${fileName}`;

function project(title: string, over: Partial<Row> = {}): Row {
  return {
    id: 'project_secret',
    title,
    thumbnailUrl: ownPicture,
    githubUrl: 'https://github.com/example/repo',
    demoUrl: 'https://demo.example.test',
    userId: 'user_secret',
    flaggedAt: null,
    deletedAt: null,
    permanentlyRejectedAt: null,
    status: 'ACCEPTED',
    hidden: false,
    ...over
  };
}

beforeEach(() => {
  ships = [];
  viewer = null;
  cached.clear();
  maker = {
    userId: 'user_secret',
    isPublic: true,
    bio: 'I make robots',
    links: ['https://me.example.test/about', 'javascript:alert(1)'],
    accent: 'blue',
    banner: 'stars',
    font: 'serif',
    stickers: [
      { sticker: 'heidi', x: 5, y: 5, rotate: 10, scale: 1, note: 'extra' },
      { sticker: 'heidi', x: 5, y: 5, rotate: 10, scale: 1 },
      { sticker: 'straightPassport', x: 5, y: 5, rotate: 0, scale: 1 }
    ],
    user: {
      bannedAt: null,
      image: null,
      slackId: 'U123SECRET',
      profileBadgeAwards: [{ badge: 'flake' }, { badge: 'retired' }, { badge: 'consul' }],
      profileTagAwards: [{ tag: { name: 'Helper', color: 'green' } }]
    }
  };
  rows = [project('Shown')];
});

describe('getPublicProfile', () => {
  it('adds the badges earned with approved work to the ones given by hand', async () => {
    const ship = (projectId: string, hours: number, standoutAt: Date | null = null) => ({
      projectId,
      ariApprovedHours: hours,
      project: { standoutAt }
    });
    // 8 hours, one project and a 2 day streak are 15 points
    ships = [ship('robot', 5), ship('robot', 3)];
    const ids = async () => (await getPublicProfile('pixel'))?.badges.map(({ id }) => id);
    expect(await ids()).toEqual(['consul', 'flake']);
    ships = [{ ...ship('robot', 5), aiProject: true }, ship('robot', 3)];
    expect(await ids()).toEqual(['consul', 'flake', 'claude']);
    // a standout and a second project make it 40
    ships = [ship('robot', 5, new Date()), ship('robot', 3, new Date()), ship('game', 0)];
    expect(await ids()).toEqual(['consul', 'envoy', 'attache', 'flake']);
    expect(shipWhere).toEqual({
      userId: 'user_secret',
      status: 'ACCEPTED',
      project: { is: { deletedAt: null, permanentlyRejectedAt: null } }
    });
  });

  it('returns exactly the public fields', async () => {
    expect(await getPublicProfile('Pixel')).toEqual({
      username: 'pixel',
      isPrivate: false,
      avatarUrl: '/u/pixel/avatar',
      bio: 'I make robots',
      accent: 'blue',
      banner: 'stars',
      font: 'serif',
      links: [{ label: 'me.example.test', url: 'https://me.example.test/about' }],
      // highest first, ids we no longer have are dropped
      badges: [
        {
          id: 'consul',
          pictureUrl: `/u/badgePictures/consul?v=${pictureToken(`shop/user_secret/${fileName}`)}`,
          credit: 'otter'
        },
        { id: 'flake', pictureUrl: null, credit: null }
      ],
      tags: [{ name: 'Helper', color: 'green' }],
      // the unknown "note" key is gone and the unearned passport with it
      stickers: [
        { sticker: 'heidi', x: 5, y: 5, rotate: 10, scale: 1 },
        { sticker: 'heidi', x: 5, y: 5, rotate: 10, scale: 1 }
      ],
      projects: [
        {
          name: 'Shown',
          pictureUrl: `/u/pixel/picture/${pictureToken(`thumbnails/user_secret/${fileName}`)}`,
          codeUrl: 'https://github.com/example/repo',
          demoUrl: 'https://demo.example.test',
          pageUrl: `/u/pixel/${projectSlug('Shown', 'project_secret')}`
        }
      ]
    });
    expect(Object.keys(lastSelect).sort()).toEqual([
      'demoUrl',
      'githubUrl',
      'id',
      'thumbnailUrl',
      'title'
    ]);
  });

  it('shows sunset for a stored banner that no longer exists', async () => {
    maker!.banner = 'plasma';
    expect((await getPublicProfile('pixel'))?.banner).toBe('sunset');
  });

  it('leaks no user id or slack id', async () => {
    const payload = JSON.stringify(await getPublicProfile('pixel'));
    expect(payload).not.toContain('user_secret');
    expect(payload).not.toContain('U123SECRET');
    expect(payload).not.toContain('project_secret');
  });

  it('drops hidden, deleted, permanently rejected and unshipped projects', async () => {
    rows = [
      project('Shown'),
      project('Submitted', { status: 'SUBMITTED' }),
      project('Hidden', { hidden: true }),
      project('Deleted', { deletedAt: new Date() }),
      project('Banned for good', { permanentlyRejectedAt: new Date() }),
      project('Draft', { status: 'DRAFT' }),
      project('Rejected', { status: 'REJECTED' }),
      project('Other', { userId: 'someone_else' })
    ];
    const profile = await getPublicProfile('pixel');
    expect(profile?.projects.map((entry) => entry.name)).toEqual(['Shown', 'Submitted']);
  });

  it('looks the same when a project is flagged or in fraud review', async () => {
    rows = [project('Shown')];
    const before = await getPublicProfile('pixel');
    cached.clear();
    rows = [project('Shown', { flaggedAt: new Date(), status: 'FRAUD_REVIEW' })];
    expect(await getPublicProfile('pixel')).toEqual(before!);
  });

  it('serves the cached list until something expires it, but never caches visibility', async () => {
    await getPublicProfile('pixel');
    rows = [project('Shown', { hidden: true })];
    expect((await getPublicProfile('pixel'))?.projects).toHaveLength(1);
    expireExplore();
    expect((await getPublicProfile('pixel'))?.projects).toHaveLength(0);
    maker!.isPublic = false;
    expect(await getPublicProfile('pixel')).toBeNull();
  });

  it('uses a placeholder for outside pictures and drops unsafe links', async () => {
    rows = [
      project('Outside', {
        thumbnailUrl: 'https://evil.example.test/track.png',
        githubUrl: 'javascript:alert(1)',
        demoUrl: ownPicture
      })
    ];
    expect((await getPublicProfile('pixel'))?.projects[0]).toEqual({
      name: 'Outside',
      pictureUrl: null,
      codeUrl: null,
      demoUrl: null,
      pageUrl: `/u/pixel/${projectSlug('Outside', 'project_secret')}`
    });
  });

  it('answers unknown, malformed, switched off and banned identically', async () => {
    expect(await getPublicProfile('nobody')).toBeNull();
    expect(await getPublicProfile('../etc')).toBeNull();
    maker!.isPublic = false;
    expect(await getPublicProfile('pixel')).toBeNull();
    maker!.isPublic = true;
    maker!.user.bannedAt = new Date();
    expect(await getPublicProfile('pixel')).toBeNull();
  });

  it('shows a private page to its own maker and nobody else', async () => {
    maker!.isPublic = false;
    for (const who of [null, { id: 'another_maker' }]) {
      viewer = who;
      expect(await getPublicProfile('pixel')).toBeNull();
    }
    viewer = { id: 'user_secret' };
    expect((await getPublicProfile('pixel'))?.isPrivate).toBe(true);
    maker!.user.bannedAt = new Date();
    expect(await getPublicProfile('pixel')).toBeNull();
  });

  it("sends a private page's images to its maker only, never for a shared cache", async () => {
    // the real proxies, with only the upstream reads faked
    const upstream = spyOn(avatarLibrary, 'fetchPublicImage').mockImplementation(
      async () => new Response('image', { headers: { 'content-type': 'image/png' } })
    );
    const storage = spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({
      Body: { transformToWebStream: () => new Response('image').body }
    }));
    maker!.user.image = 'https://pictures.example.test/me.png';
    const token = pictureToken(`thumbnails/user_secret/${fileName}`);
    const request = new Request('http://localhost/');
    const load = async () => [
      await avatarRoute.GET(request, { params: Promise.resolve({ username: 'pixel' }) }),
      await pictureRoute.GET(request, {
        params: Promise.resolve({ username: 'pixel', token })
      })
    ];
    const caching = (responses: Response[]) =>
      responses.map((response) => [response.status, response.headers.get('cache-control')]);

    expect(caching(await load())).toEqual([
      [200, 'public, max-age=300'],
      [200, 'public, max-age=300']
    ]);

    maker!.isPublic = false;
    upstream.mockClear();
    storage.mockClear();
    for (const who of [null, { id: 'another_maker' }]) {
      viewer = who;
      expect(caching(await load())).toEqual([
        [404, 'no-store'],
        [404, 'no-store']
      ]);
    }
    expect(upstream).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();

    viewer = { id: 'user_secret' };
    expect(caching(await load())).toEqual([
      [200, 'private, no-store'],
      [200, 'private, no-store']
    ]);
    upstream.mockRestore();
    storage.mockRestore();
  });
});

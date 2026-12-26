import type { ReshipDefaults } from "./useReshipEdits";

export type ReshipDraft = {
  hackatimeProjects: string[] | null;
  demoUrl: string | null;
  thumbnailUrl: string | null;
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const noStore: Store = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

// just reading window.localStorage throws in a browser that blocks it
export function browserStore(): Store {
  try {
    return window.localStorage ?? noStore;
  } catch {
    return noStore;
  }
}

const maxProjects = 10;
const keyFor = (projectId: string) => `embassy:reship-draft-v1:${projectId}`;
const textOrNull = (value: unknown) => (typeof value === "string" ? value : null);

// what the draft was made on: once the project itself moves on, the draft is stale
const baseOf = (defaults: ReshipDefaults) =>
  JSON.stringify([
    [...defaults.hackatimeProjects].sort(),
    [...defaults.lockedProjects].sort(),
    defaults.demoUrl,
    defaults.thumbnailUrl,
  ]);

export function saveReshipDraft(
  store: Store,
  projectId: string,
  defaults: ReshipDefaults,
  draft: ReshipDraft,
): void {
  try {
    store.setItem(
      keyFor(projectId),
      JSON.stringify({ ...draft, base: baseOf(defaults) }),
    );
  } catch {
    // storage can be full or blocked, the edits still work in this tab
  }
}

export function readReshipDraft(
  store: Store,
  projectId: string,
  defaults: ReshipDefaults,
): ReshipDraft | null {
  try {
    const raw = store.getItem(keyFor(projectId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Record<string, unknown> | null;
    if (!saved || saved.base !== baseOf(defaults)) {
      store.removeItem(keyFor(projectId));
      return null;
    }
    const names = saved.hackatimeProjects;
    return {
      hackatimeProjects: Array.isArray(names)
        ? names.filter((name): name is string => typeof name === "string").slice(0, maxProjects)
        : null,
      demoUrl: textOrNull(saved.demoUrl),
      thumbnailUrl: textOrNull(saved.thumbnailUrl),
    };
  } catch {
    return null;
  }
}

export function clearReshipDraft(store: Store, projectId: string): void {
  try {
    store.removeItem(keyFor(projectId));
  } catch {
    // nothing was kept
  }
}

export function projectHref(projectId: string): string {
  return `/me/projects/${encodeURIComponent(projectId)}`;
}

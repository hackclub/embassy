// Retired: never issue bearer URLs that allow clients to bypass validation or quotas.
export async function POST() {
  return Response.json(
    { error: "Direct uploads are no longer supported. Refresh the page and try again." },
    { status: 410 },
  );
}

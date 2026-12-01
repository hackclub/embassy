export async function POST() {
  return Response.json(
    { error: "Direct uploads are no longer supported. Refresh the page and try again." },
    { status: 410 },
  );
}

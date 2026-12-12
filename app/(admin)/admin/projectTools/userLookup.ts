export function userLookupWhere(term: string, canLookUpByEmail: boolean) {
  const matches: Array<
    { id: string } | { slackId: string } | { email: string }
  > = [{ id: term }, { slackId: term }];
  if (canLookUpByEmail) matches.push({ email: term });
  return { OR: matches };
}

import { shouldAskForUsername } from '@/lib/profile/claimGate';
import ClaimDialog from './ClaimDialog';

export default async function ClaimGate({ userId }: { userId: string }) {
  return (await shouldAskForUsername(userId)) ? <ClaimDialog /> : null;
}

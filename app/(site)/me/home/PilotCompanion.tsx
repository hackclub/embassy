import { cookies } from "next/headers";
import { loadOnboarding } from "@/lib/onboardingFacts";
import PilotCompanionCard from "./PilotCompanionCard";
import { guideCookie, readGuideMemory } from "./pilotScript";

export default async function PilotCompanion({
  userId,
  currentPath,
}: {
  userId: string;
  currentPath: string;
}) {
  const memory = readGuideMemory((await cookies()).get(guideCookie)?.value);
  if (memory === "hidden") return null;
  const onboarding = await loadOnboarding(userId);
  if (onboarding.complete) return null;
  return <PilotCompanionCard steps={onboarding.steps} currentPath={currentPath} />;
}

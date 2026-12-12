import { prisma } from "@/lib/prisma";
import {
  neutralName,
  personSelect,
  serializePeople,
  type Person,
} from "../../person";

export async function peopleById(
  ids: readonly string[],
  pii: boolean,
): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: personSelect(pii),
  });
  const people = await serializePeople(rows, { pii });
  return new Map(people.map((person) => [person.id, person]));
}

// an audit actor that is not an account: the system, or a hashed thesis actor
export function unknownPerson(actorId: string): Person {
  return {
    id: actorId,
    slack_id: null,
    display_name: actorId === "system" ? "System" : neutralName,
    avatar_url: null,
  };
}

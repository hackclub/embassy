import type { DefaultSession } from "next-auth";
import type { DefaultJWT } from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      slackId?: string | null;
      // Null until the maker answers the welcome question; proxy.ts gates
      // logged-in users without it onto /welcome.
      discoverySource?: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    slackId?: string | null;
    hcaId?: string | null;
    discoverySource?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT extends DefaultJWT {
    id?: string;
    slackId?: string | null;
    discoverySource?: string | null;
    /**
     * True once `discoverySource` has been read from the database at least
     * once for this token. Distinguishes "the maker has not answered" from
     * "we have not looked", which is what lets the jwt callback skip the
     * lookup on ordinary requests.
     */
    discoverySourceChecked?: boolean;
  }
}

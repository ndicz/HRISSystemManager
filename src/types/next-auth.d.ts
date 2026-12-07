import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      pageAccess: string[];
      mbpView: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    role: string;
    pageAccess: string[];
    mbpView?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: string;
    pageAccess: string[];
    mbpView: string | null;
  }
}

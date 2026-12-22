import type { Preferences, Viewer } from "../commerce/preferences.ts";

export type Session = { tokenHash: string; expiresAt: Date };
export type Identity = Viewer & { id: string };
export type Registration = Viewer & { email: string; passwordHash: string };

// Keep the HTTP and credential tests independent of Prisma and Neon.
export type AccountStore = {
  register(account: Registration, session: Session): Promise<boolean>;
  evaluate(profile: Preferences, session: Session): Promise<void>;
  login(email: string): Promise<(Identity & { passwordHash: string | null }) | null>;
  addSession(userId: string, session: Session): Promise<void>;
  resolve(hash: string, evaluation: boolean): Promise<Identity | null>;
  revoke(hash: string): Promise<void>;
  update(userId: string, profile: Preferences): Promise<void>;
};

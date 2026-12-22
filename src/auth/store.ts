import type { Preferences, Viewer } from "../commerce/preferences.ts";

export type TokenKind = "WEB" | "EVALUATION" | "PERSONAL";
export type TokenInfo = { id: string; label: string | null; createdAt: Date; expiresAt: Date };
export type Session = { kind: TokenKind; tokenHash: string; expiresAt: Date };
export type Identity = Viewer & { id: string };
export type Registration = Viewer & { email: string; passwordHash: string };

// Keep the HTTP and credential tests independent of Prisma and Neon.
export type AccountStore = {
  register(account: Registration, session: Session): Promise<boolean>;
  evaluate(profile: Preferences, session: Session): Promise<void>;
  login(email: string): Promise<(Identity & { passwordHash: string | null }) | null>;
  finishLogin(userId: string, verifiedHash: string, session: Session, upgrade?: string): Promise<boolean>;
  createPersonal(userId: string, session: Session, label: string): Promise<TokenInfo>;
  listPersonal(userId: string): Promise<TokenInfo[]>;
  revokePersonal(userId: string, id: string): Promise<boolean>;
  resolve(hash: string, kind: TokenKind): Promise<Identity | null>;
  revokeWeb(hash: string): Promise<void>;
  update(userId: string, profile: Preferences): Promise<void>;
};

import { createContext, useContext } from "react";
import type { User } from "oidc-client-ts";

export type AuthStatus = "unconfigured" | "loading" | "anonymous" | "authenticated" | "error";

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly user: User | null;
  readonly accessToken: string | null;
  readonly organizationId: string | null;
  readonly error: string | null;
  readonly signIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  readonly completeSignIn: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

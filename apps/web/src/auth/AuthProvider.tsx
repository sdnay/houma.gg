import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";

import { webAuthConfig } from "./config";
import { AuthContext, type AuthContextValue, type AuthStatus } from "./authContext";
import { createKeyedSingleFlight } from "./singleFlight";

const userManager = webAuthConfig.oidc
  ? new UserManager({
      ...webAuthConfig.oidc,
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
      stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
    })
  : null;
const signInCallback = createKeyedSingleFlight<User>();

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(userManager ? "loading" : "unconfigured");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userManager) return;
    let active = true;
    const applyUser = (nextUser: User | null) => {
      if (!active) return;
      setUser(nextUser && !nextUser.expired ? nextUser : null);
      setStatus(nextUser && !nextUser.expired ? "authenticated" : "anonymous");
    };
    const handleExpired = () => applyUser(null);

    userManager.events.addUserLoaded(applyUser);
    userManager.events.addUserUnloaded(handleExpired);
    userManager.events.addAccessTokenExpired(handleExpired);
    void userManager.getUser().then(applyUser).catch((cause: unknown) => {
      if (!active) return;
      setError(errorMessage(cause));
      setStatus("error");
    });

    return () => {
      active = false;
      userManager.events.removeUserLoaded(applyUser);
      userManager.events.removeUserUnloaded(handleExpired);
      userManager.events.removeAccessTokenExpired(handleExpired);
    };
  }, []);

  const signIn = useCallback(async () => {
    if (!userManager) return;
    setError(null);
    try {
      await userManager.signinRedirect({ state: { returnTo: window.location.pathname } });
    } catch (cause) {
      setError(errorMessage(cause));
      setStatus("error");
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!userManager) return;
    setError(null);
    try {
      await userManager.signoutRedirect();
    } catch (cause) {
      setError(errorMessage(cause));
      setStatus("error");
    }
  }, []);

  const completeSignIn = useCallback(async () => {
    if (!userManager) throw new Error("OIDC is not configured");
    const callbackUrl = window.location.href;
    const signedInUser = await signInCallback.run(
      callbackUrl,
      () => userManager.signinRedirectCallback(callbackUrl),
    );
    setUser(signedInUser);
    setStatus("authenticated");
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    user,
    accessToken: user && !user.expired ? user.access_token : null,
    organizationId: webAuthConfig.organizationId,
    error,
    signIn,
    signOut,
    completeSignIn,
  }), [completeSignIn, error, signIn, signOut, status, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Identity service request failed";
}

import { useEffect, useState } from "react";
import { LoaderCircle, ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router";

import { useAuth } from "./authContext";

export function AuthCallback() {
  const { completeSignIn } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void completeSignIn().then(() => {
      if (active) navigate("/draft", { replace: true });
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Authentication callback failed");
    });
    return () => { active = false; };
  }, [completeSignIn, navigate]);

  return (
    <main className="auth-callback" aria-live="polite">
      {error ? <ShieldAlert aria-hidden="true" /> : <LoaderCircle className="spin" aria-hidden="true" />}
      <h1>{error ? "Sign-in failed" : "Completing sign-in"}</h1>
      <p>{error ?? "The secure workspace is being prepared."}</p>
    </main>
  );
}

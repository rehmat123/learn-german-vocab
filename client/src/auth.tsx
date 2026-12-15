import { useCallback, useEffect } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isUnauthorized, setOnUnauthorized, type AuthUser } from "./api";

/** The logged-in user. A 401 here means "not logged in" and never triggers the logged-out redirect itself. */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: api.me, staleTime: 5 * 60 * 1000 });
}

/**
 * Call after login, register or password reset: drops every cached query (they may belong to another
 * account) and stores the new user, so RequireAuth lets the next page through without a round trip.
 */
export function useSignedIn() {
  const queryClient = useQueryClient();
  return useCallback(
    (user: AuthUser) => {
      queryClient.clear();
      queryClient.setQueryData(["me"], user);
    },
    [queryClient],
  );
}

/** Lives inside the router: when any normal API call gets a 401, clear the cache and go to the login page. */
export function AuthBoundary() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useEffect(() => {
    setOnUnauthorized(() => {
      queryClient.clear();
      navigate("/login", { replace: true });
    });
    return () => setOnUnauthorized(null);
  }, [navigate, queryClient]);
  return null;
}

/** Layout route for every page that needs an account. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <p className="pt-20 text-center text-ink-soft">Loading…</p>;
  if (me.isError) {
    if (isUnauthorized(me.error)) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    return (
      <div className="space-y-4 pt-20 text-center md:mx-auto md:max-w-md">
        <p>
          Can't reach the server ({me.error.message}).
          <br />
          <span className="text-ink-soft">Check that it's running, then try again.</span>
        </p>
        <button className="btn-primary" onClick={() => me.refetch()}>
          Try again
        </button>
      </div>
    );
  }
  return <Outlet />;
}

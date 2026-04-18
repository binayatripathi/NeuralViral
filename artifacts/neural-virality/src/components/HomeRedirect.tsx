import React from "react";
import { useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { Loader2 } from "lucide-react";
import { useListSimulations, getListSimulationsQueryKey } from "@/hooks/use-api-facade";
import Simulate from "@/pages/Simulate";

/**
 * Home (`/`) router:
 *   - anonymous → render Simulate (so visitors see the upload screen)
 *   - signed in with at least one review → redirect to /dashboard
 *   - signed in with no reviews → render Simulate (encourages first run)
 */
export default function HomeRedirect() {
  const { isAuthenticated, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  const params = { limit: 1, offset: 0, status: "all" as const };
  const { data, isLoading: listLoading } = useListSimulations(params, {
    query: { enabled: isAuthenticated, queryKey: getListSimulationsQueryKey(params) },
  });

  const totalReviews = data?.summary?.totalReviews ?? 0;
  const shouldRedirect = isAuthenticated && totalReviews > 0;

  React.useEffect(() => {
    if (shouldRedirect) setLocation("/dashboard");
  }, [shouldRedirect, setLocation]);

  if (isLoading || (isAuthenticated && listLoading)) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (shouldRedirect) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return <Simulate />;
}

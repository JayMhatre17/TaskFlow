"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import InitialSetupForm from "@/components/login/InitialSetupForm";
import LoginForm from "@/components/login/LoginForm";
import LoadingState from "@/components/states/LoadingState";
import { Button } from "@/components/ui/button";
import { authQueryKeys, useInitialSetupStatus } from "@/hooks/queries/useAuth";
import { useQueryClient } from "@tanstack/react-query";

type InitialSetupGateProps = {
  page: "login" | "setup";
};

const InitialSetupGate = ({ page }: InitialSetupGateProps) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const statusQuery = useInitialSetupStatus();

  useEffect(() => {
    if (statusQuery.isSuccess) {
      if (page === "setup" && statusQuery.data.setupRequired) {
        // A true empty-database result makes any cached identity stale.
        queryClient.removeQueries({ queryKey: authQueryKeys.currentUser });
      } else if (page === "login" && statusQuery.data.setupRequired) {
        router.replace("/setup");
      } else if (page === "setup" && !statusQuery.data.setupRequired) {
        router.replace("/login");
      }
    }
  }, [page, queryClient, router, statusQuery.data, statusQuery.isSuccess]);

  if (statusQuery.isPending || statusQuery.isFetching) {
    return <LoadingState message="Checking initial setup..." />;
  }

  if (statusQuery.isError) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-destructive" role="alert">
          Unable to check TaskFlow setup status. Please try again.
        </p>
        <Button type="button" variant="outline" onClick={() => void statusQuery.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  if (
    (page === "login" && statusQuery.data.setupRequired) ||
    (page === "setup" && !statusQuery.data.setupRequired)
  ) {
    return <LoadingState message="Opening the right sign-in page..." />;
  }

  return page === "setup" ? <InitialSetupForm /> : <LoginForm />;
};

export default InitialSetupGate;

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authQueryKeys } from "@/hooks/queries/useAuth";
import {
  createInitialSetup,
  getInitialSetupStatus,
} from "@/lib/api/auth.api";
import { useQueryClient } from "@tanstack/react-query";
import {
  InitialSetupFormValues,
  initialSetupSchema,
} from "./initial-setup.schema";

const InitialSetupForm = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [bootstrapSecret, setBootstrapSecret] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InitialSetupFormValues>({
    resolver: zodResolver(initialSetupSchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  const onSubmit = async (values: InitialSetupFormValues) => {
    if (!bootstrapSecret) {
      setSubmitError("Enter the bootstrap secret to continue.");
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const response = await createInitialSetup(values, bootstrapSecret);
      setBootstrapSecret("");
      reset();
      queryClient.setQueryData(authQueryKeys.currentUser, {
        user: response.user,
      });
      queryClient.setQueryData(authQueryKeys.initialSetupStatus, {
        setupRequired: false,
      });
      router.replace("/dashboard");
      router.refresh();
    } catch (error) {
      setBootstrapSecret("");
      setSubmitError(
        error instanceof Error ? error.message : "Initial setup failed.",
      );

      // Recheck even on a network error: the transaction may have committed
      // while its response was lost. Never retain the secret in query state.
      try {
        const refreshed = await queryClient.fetchQuery({
          queryKey: authQueryKeys.initialSetupStatus,
          queryFn: getInitialSetupStatus,
          staleTime: 0,
        });
        if (refreshed.setupRequired === false) {
          queryClient.removeQueries({ queryKey: authQueryKeys.currentUser });
          router.replace("/login");
        }
      } catch {
        // Keep the safe setup error visible if status cannot be refreshed.
      }
    } finally {
      setBootstrapSecret("");
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div>
        <label htmlFor="setup-name" className="mb-2 block text-sm font-medium text-foreground">
          Name
        </label>
        <Input
          id="setup-name"
          autoComplete="name"
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? "setup-name-error" : undefined}
          {...register("name")}
        />
        {errors.name && (
          <p id="setup-name-error" className="mt-1 text-sm text-destructive" role="alert">
            {errors.name.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="setup-email" className="mb-2 block text-sm font-medium text-foreground">
          Email
        </label>
        <Input
          id="setup-email"
          type="email"
          autoComplete="email"
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "setup-email-error" : undefined}
          {...register("email")}
        />
        {errors.email && (
          <p id="setup-email-error" className="mt-1 text-sm text-destructive" role="alert">
            {errors.email.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="setup-password" className="mb-2 block text-sm font-medium text-foreground">
          Password
        </label>
        <div className="relative">
          <Input
            id="setup-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            className="pr-10"
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? "setup-password-error" : undefined}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((visible) => !visible)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {errors.password && (
          <p id="setup-password-error" className="mt-1 text-sm text-destructive" role="alert">
            {errors.password.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="setup-bootstrap-secret" className="mb-2 block text-sm font-medium text-foreground">
          Bootstrap secret
        </label>
        <Input
          id="setup-bootstrap-secret"
          name="bootstrap-secret"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={bootstrapSecret}
          onChange={(event) => {
            setBootstrapSecret(event.target.value);
            setSubmitError(null);
          }}
          aria-describedby="setup-bootstrap-help"
        />
        <p id="setup-bootstrap-help" className="mt-1 text-xs text-muted-foreground">
          Enter the one-time secret configured for the TaskFlow API.
        </p>
      </div>

      {submitError && (
        <p className="text-sm text-destructive" role="alert">
          {submitError}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Creating administrator..." : "Create Master Admin"}
      </Button>
    </form>
  );
};

export default InitialSetupForm;

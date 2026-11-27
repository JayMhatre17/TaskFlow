import InitialSetupGate from "@/components/login/InitialSetupGate";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-foreground">TaskFlow</h1>

          <p className="mt-2 text-sm text-muted-foreground">
            Manage your workspace with ease.
          </p>
        </div>

        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-foreground">
              Welcome back
            </h2>

            <p className="mt-1 text-sm text-muted-foreground">
              Sign in to your account to continue.
            </p>
          </div>

          <InitialSetupGate page="login" />
        </div>
      </div>
    </main>
  );
}

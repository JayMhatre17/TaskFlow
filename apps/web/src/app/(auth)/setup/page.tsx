import InitialSetupGate from "@/components/login/InitialSetupGate";

export default function InitialSetupPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-foreground">TaskFlow</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Set up your workspace administrator.
          </p>
        </div>

        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-foreground">
              Initial setup
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Create the protected Master Admin account to get started.
            </p>
          </div>
          <InitialSetupGate page="setup" />
        </div>
      </div>
    </main>
  );
}

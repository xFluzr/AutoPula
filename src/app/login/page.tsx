import { Suspense } from "react";
import { LoginForm } from "@/components/layout/login-form";
import { Skeleton } from "@/components/ui/skeleton";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4">
          <Skeleton className="h-80 w-full max-w-md rounded-xl" />
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

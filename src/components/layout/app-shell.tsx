"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MobileHeader } from "@/components/layout/mobile-header";
import { Sidebar } from "@/components/layout/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, isAdmin } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, user, router, pathname]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-zinc-50">
        <div className="w-full max-w-sm space-y-3 px-6">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  if (!user) return null;

  // Pracownik: jeden ekran jak w aplikacji mobilnej, także na desktopie (kolumna szerokości telefonu).
  if (!isAdmin) {
    return (
      <div className="min-h-dvh bg-zinc-100">
        <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-white md:border-x md:border-zinc-200">
          <MobileHeader minimal />
          <main className="flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-1">
            {children}
          </main>
          <BottomNav minimal />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh bg-zinc-50">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileHeader />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 md:px-8 md:pb-12 md:pt-10">
          {children}
        </main>
        <BottomNav />
      </div>
    </div>
  );
}

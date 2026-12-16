"use client";

import { Toaster } from "@/components/ui/sonner";
import { useAuth } from "@/contexts/auth-context";
import { useMediaQuery } from "@/hooks/use-media-query";

/**
 * Dymki obok dzwonka, a nie na środku ekranu. Admin na komputerze ma dzwonek w bocznym menu
 * (16rem), więc dymki są tuż przy nim; wszędzie indziej dzwonek jest w prawym górnym rogu.
 */
export function AppToaster() {
  const { isAdmin } = useAuth();
  const desktop = useMediaQuery("(min-width: 768px)");
  const bySidebar = isAdmin && desktop;

  return (
    <Toaster
      richColors
      closeButton
      position={bySidebar ? "top-left" : "top-right"}
      offset={bySidebar ? { top: "1rem", left: "17rem" } : { top: "4.5rem", right: "1rem" }}
      mobileOffset={{ top: "calc(4rem + env(safe-area-inset-top))", left: "1rem", right: "1rem" }}
    />
  );
}

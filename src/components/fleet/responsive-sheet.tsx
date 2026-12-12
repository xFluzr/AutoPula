"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useVisualViewportHeight } from "@/hooks/use-visual-viewport";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
};

export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: Props) {
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const vvHeight = useVisualViewportHeight();

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={className ?? "sm:max-w-md"}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : null}
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
    );
  }

  // Na telefonie: scroll wewnątrz drawera + wysokość = visualViewport (klawiatura nie
  // wypycha pól poza ekran).
  const maxBody =
    vvHeight != null
      ? Math.max(220, Math.floor(vvHeight * 0.72))
      : undefined;

  return (
    <Drawer open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <DrawerContent className="flex max-h-[100dvh] flex-col">
        <DrawerHeader className="shrink-0 text-left">
          <DrawerTitle>{title}</DrawerTitle>
          {description ? (
            <DrawerDescription>{description}</DrawerDescription>
          ) : null}
        </DrawerHeader>
        <div
          className={cn(
            "overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]",
            className,
          )}
          style={maxBody != null ? { maxHeight: maxBody } : { maxHeight: "70dvh" }}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

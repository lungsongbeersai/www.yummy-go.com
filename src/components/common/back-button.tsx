"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface BackButtonProps {
  fallbackHref: Route;
  label?: string;
  className?: string;
  onClick?: () => void;
}

export function BackButton({ fallbackHref, label, className, onClick }: BackButtonProps) {
  const router = useRouter();
  const { t } = useTranslation();

  function handleClick() {
    if (onClick) {
      onClick();
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push(fallbackHref);
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleClick}
      className={cn(
        "h-auto min-h-11 gap-2 px-2 py-1 text-sm font-bold text-primary-text hover:bg-primary/10 hover:text-primary-text sm:pointer-fine:min-h-8",
        className,
      )}
    >
      <ArrowLeft data-icon="inline-start" />
      {label ?? t("common.back")}
    </Button>
  );
}

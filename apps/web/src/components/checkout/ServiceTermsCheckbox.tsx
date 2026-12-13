"use client";

import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";

interface ServiceTermsCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

export function ServiceTermsCheckbox({
  checked,
  onChange,
  className,
}: ServiceTermsCheckboxProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <div className={cn("pt-1", className)}>
      <label className="flex items-start gap-2.5 cursor-pointer group select-none">
        <div className="relative flex items-center justify-center mt-0.5 shrink-0">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className={cn(
              "w-4 h-4 rounded border cursor-pointer appearance-none transition-all",
              isDark
                ? "border-white/[0.2] bg-white/[0.02] checked:bg-cyan-400 checked:border-cyan-400"
                : "border-slate-300 bg-white checked:bg-cyan-600 checked:border-cyan-600"
            )}
          />
          <ShieldCheck
            className={cn(
              "absolute w-3 h-3 text-slate-950 pointer-events-none transition-opacity",
              checked ? "opacity-100" : "opacity-0"
            )}
          />
        </div>
        <span
          className={cn(
            "text-xs leading-relaxed transition-colors",
            isDark
              ? "text-zinc-400 group-hover:text-zinc-300"
              : "text-slate-500 group-hover:text-slate-700"
          )}
        >
          I agree to the{" "}
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "hover:underline font-medium",
              isDark ? "text-cyan-400" : "text-cyan-600"
            )}
          >
            Terms of Service
          </a>{" "}
          and{" "}
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "hover:underline font-medium",
              isDark ? "text-cyan-400" : "text-cyan-600"
            )}
          >
            Privacy Policy
          </a>
          .
        </span>
      </label>
    </div>
  );
}

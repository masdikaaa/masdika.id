"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import { cn } from "@/lib/utils";

export interface WaGroupItem {
  id: string;
  name: string;
  participantCount?: number;
  avatarUrl?: string | null;
  pictureUrl?: string | null;
  profilePicUrl?: string | null;
}

const AVATAR_TONES = [
  "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  "bg-sky-500/20 text-sky-400 border-sky-500/30",
  "bg-indigo-500/20 text-indigo-400 border-indigo-500/30",
  "bg-teal-500/20 text-teal-400 border-teal-500/30",
  "bg-amber-500/20 text-amber-400 border-amber-500/30",
];

function getGroupInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function getToneClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function WaGroupAvatar({
  group,
  size = "md",
}: {
  group: WaGroupItem;
  size?: "sm" | "md";
}) {
  const [imgError, setImgError] = useState(false);
  const photoUrl = group.avatarUrl || group.pictureUrl || group.profilePicUrl || "";
  const initials = getGroupInitials(group.name || "");
  const toneClass = getToneClass(group.id || group.name || "wa-group");
  const sizeClass = size === "sm" ? "w-7 h-7 text-[10px]" : "w-9 h-9 text-xs";

  if (photoUrl && !imgError) {
    return (
      <img
        src={photoUrl}
        alt={group.name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={cn(
          sizeClass,
          "rounded-full object-cover shrink-0 border border-white/10 bg-black/20"
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        sizeClass,
        toneClass,
        "rounded-full border font-bold flex items-center justify-center shrink-0 select-none"
      )}
      aria-hidden="true"
    >
      {initials || <Users className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />}
    </div>
  );
}

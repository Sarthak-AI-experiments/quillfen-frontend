"use client";

const PALETTE = [
  "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-400",
  "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400",
  "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400",
  "bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-400",
  "bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-400",
  "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-400",
  "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-400",
  "bg-fuchsia-100 dark:bg-fuchsia-900/40 text-fuchsia-700 dark:text-fuchsia-400",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export interface AvatarProps {
  name?: string | null;
  email?: string | null;
  src?: string | null;
  size?: number;
  className?: string;
  ring?: boolean;
}

export function Avatar({ name, email, src, size = 32, className, ring }: AvatarProps) {
  const seed = (name || email || "?").toString();
  const color = PALETTE[hash(seed) % PALETTE.length];
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.4) };
  const ringClass = ring ? "ring-2 ring-white" : "";
  if (src) {
    return (
      <img
        src={src}
        alt={seed}
        style={style}
        className={`rounded-full object-cover ${ringClass} ${className ?? ""}`}
      />
    );
  }
  return (
    <span
      style={style}
      className={`inline-flex items-center justify-center rounded-full font-semibold ${color} ${ringClass} ${className ?? ""}`}
    >
      {initials(seed)}
    </span>
  );
}

export function AvatarStack({
  users, max = 4, size = 26,
}: { users: Array<{ name?: string | null; email?: string | null; src?: string | null }>; max?: number; size?: number }) {
  const shown = users.slice(0, max);
  const overflow = users.length - shown.length;
  return (
    <span className="inline-flex items-center -space-x-2">
      {shown.map((u, i) => (
        <Avatar key={i} {...u} size={size} ring />
      ))}
      {overflow > 0 && (
        <span
          style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
          className="inline-flex items-center justify-center rounded-full bg-surface-2 text-ink-2 font-semibold ring-2 ring-white"
        >
          +{overflow}
        </span>
      )}
    </span>
  );
}

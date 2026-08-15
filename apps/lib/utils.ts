import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joining classes so that a later Tailwind class beats an earlier one. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Trims a string on a word boundary and adds an ellipsis. */
export function truncate(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > limit * 0.6 ? lastSpace : limit).trimEnd()}…`;
}

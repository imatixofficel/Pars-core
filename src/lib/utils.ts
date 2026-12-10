import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...i: ClassValue[]) => twMerge(clsx(i));
export const mediaUrl = (p: string) => "pars-media://f/" + p.split(/[\\/]/).map(encodeURIComponent).join("/");
export const fmtBytes = (n: number) => (n > 2 ** 30 ? (n / 2 ** 30).toFixed(1) + " GB" : n > 2 ** 20 ? (n / 2 ** 20).toFixed(0) + " MB" : (n / 1024).toFixed(0) + " KB");
export const isFa = (s: string) => /[\u0600-\u06FF]/.test(s);
export const toFa = (n: number | string) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);

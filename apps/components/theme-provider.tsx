"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "forum-theme";

/**
 * Тема без сторонней библиотеки и без скрипта внутри дерева React: React 19 не
 * исполняет теги script при клиентском рендере, из-за чего такой скрипт ломает
 * гидратацию всей страницы. Здесь скрипт живёт в разметке документа (см.
 * ThemeScript), а этот хук отвечает только за переключение после монтирования.
 */
export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("system");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY) as Theme | null;
    setThemeState(stored ?? "system");
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    window.localStorage.setItem(STORAGE_KEY, next);
    applyTheme(next);
  }, []);

  // Системная тема может смениться, пока страница открыта.
  useEffect(() => {
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  return { theme, setTheme };
}

function applyTheme(theme: Theme) {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.classList.toggle("dark", dark);
}

/**
 * Выполняется до первой отрисовки, поэтому выбранная тема не мигает. Вставляется
 * как обычная разметка документа и не участвует в гидратации.
 */
export const THEME_BOOTSTRAP = `(function(){try{
var t=localStorage.getItem('${STORAGE_KEY}')||'system';
var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.classList.toggle('dark',d);
}catch(e){}})();`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

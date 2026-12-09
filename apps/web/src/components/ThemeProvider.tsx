"use client";

import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { flushSync } from "react-dom";

type Theme = "light" | "dark";

interface ThemeToggleOrigin {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
}

interface ThemeContextType {
  theme: Theme;
  toggleTheme: (event?: ThemeToggleOrigin) => void;
  setTheme: (theme: Theme, event?: ThemeToggleOrigin) => void;
}

function applyThemeToDom(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
}

function persistTheme(theme: Theme) {
  try {
    localStorage.setItem("masdika-theme", theme);
  } catch {}
  document.cookie = `masdika-theme=${theme}; path=/; max-age=31536000; SameSite=Lax`;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children, initialTheme = "light" }: { children: React.ReactNode, initialTheme?: Theme }) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // If client localStorage differs from cookie/server initialTheme, sync them
    const stored = localStorage.getItem("masdika-theme") as Theme | null;
    if (stored && stored !== initialTheme && (stored === "light" || stored === "dark")) {
      setThemeState(stored);
      document.cookie = `masdika-theme=${stored}; path=/; max-age=31536000; SameSite=Lax`;
    }
    setMounted(true);
  }, [initialTheme]);

  useEffect(() => {
    if (!mounted) return;
    applyThemeToDom(theme);
    persistTheme(theme);
  }, [theme, mounted]);

  const themeRef = useRef<Theme>(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  const switchTheme = useCallback((next: Theme, origin?: ThemeToggleOrigin) => {
    if (next === themeRef.current) return;
    themeRef.current = next;

    const root = document.documentElement;
    // Disable every CSS transition/animation-driven colour change while the
    // theme flips, so the browser only has to animate a single GPU clip-path reveal.
    root.classList.add("theme-switching");
    root.dataset.themeTransition = next === "dark" ? "to-dark" : "to-light";

    const commit = () => {
      // Apply the class synchronously so the "new" snapshot is the new theme.
      applyThemeToDom(next);
      flushSync(() => setThemeState(next));
      persistTheme(next);
    };

    const done = () => {
      // Wait two frames so no transition runs after the class is removed.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          root.classList.remove("theme-switching");
          delete root.dataset.themeTransition;
        })
      );
    };

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) {
      commit();
      done();
      return;
    }

    // Resolve click origin from button bounding box center or pointer coordinates
    let x = window.innerWidth - 40;
    let y = 32;
    if (origin?.currentTarget && origin.currentTarget instanceof Element) {
      const rect = origin.currentTarget.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
    } else if (typeof origin?.clientX === "number" && typeof origin?.clientY === "number" && (origin.clientX > 0 || origin.clientY > 0)) {
      x = origin.clientX;
      y = origin.clientY;
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = document.startViewTransition(commit);
    transition.ready
      .then(() => {
        const clipPath = [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${endRadius}px at ${x}px ${y}px)`,
        ];

        const goingDark = next === "dark";
        document.documentElement.animate(
          {
            clipPath: goingDark ? clipPath : [...clipPath].reverse(),
          },
          {
            duration: 550,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "both",
            pseudoElement: goingDark
              ? "::view-transition-new(root)"
              : "::view-transition-old(root)",
          }
        );
      })
      .catch(() => {
        // Fallback silently if transition is interrupted
      });
    transition.finished.then(done, done);
  }, []);

  const toggleTheme = useCallback((event?: ThemeToggleOrigin) => {
    switchTheme(themeRef.current === "dark" ? "light" : "dark", event);
  }, [switchTheme]);

  const setTheme = useCallback((t: Theme, event?: ThemeToggleOrigin) => {
    switchTheme(t, event);
  }, [switchTheme]);

  // Prevent flash by rendering nothing until mounted
  // Actually, we should still render children to avoid layout shift
  // The CSS will handle the flash prevention

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}

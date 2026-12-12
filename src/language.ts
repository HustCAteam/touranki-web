import { useLayoutEffect, useState } from "react";

type Language = "zh-Hans" | "zh-Hant";
const key = "touranki.language";

function preference(): Language {
  try { return localStorage.getItem(key) === "zh-Hant" ? "zh-Hant" : "zh-Hans"; }
  catch { return "zh-Hans"; }
}

export function useGameLanguage() {
  const [language, setLanguage] = useState(preference);
  const [languageError, setLanguageError] = useState(false);
  useLayoutEffect(() => {
    document.documentElement.lang = "zh-Hans";
    if (language === "zh-Hans") return;
    let active = true;
    let restore: (() => void) | undefined;
    void import("./language-hant.ts").then(({ showTraditional }) => {
      if (!active) return;
      restore = showTraditional();
      document.documentElement.lang = "zh-Hant";
    }, () => {
      if (!active) return;
      setLanguage("zh-Hans");
      setLanguageError(true);
    });
    return () => {
      active = false;
      restore?.();
    };
  }, [language]);

  function chooseLanguage(value: string) {
    const next = value === "zh-Hant" ? "zh-Hant" : "zh-Hans";
    setLanguageError(false);
    setLanguage(next);
    try { localStorage.setItem(key, next); }
    catch { /* Keep the choice for this page if storage is disabled. */ }
  }
  return { language, setLanguage: chooseLanguage, languageError };
}

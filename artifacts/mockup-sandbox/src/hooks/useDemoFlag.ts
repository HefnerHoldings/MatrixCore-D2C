import { useEffect, useState } from "react";

function readDemoFlag(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("demo");
  return value === "1" || value === "true";
}

export function useDemoFlag(): boolean {
  const [demo, setDemo] = useState<boolean>(readDemoFlag);
  useEffect(() => {
    const handler = () => setDemo(readDemoFlag());
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, []);
  return demo;
}

export function buildDemoToggleHref(enable: boolean): string {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  if (enable) {
    url.searchParams.set("demo", "1");
  } else {
    url.searchParams.delete("demo");
  }
  return url.pathname + url.search + url.hash;
}

import { boot } from "./core.js";

const script = document.currentScript as HTMLScriptElement | null;
const api = boot(script?.src ? new URL(".", script.src).href : "/windre/");
if (api) (window as any).windre = api;

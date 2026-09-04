/// <reference types="vite/client" />

interface Window {
  readonly tourankiDesktop?: {
    readonly platform: string;
    readonly electronVersion: string;
  };
}

/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface Window {
  deeperTrackEvent?: (eventName: string, params?: Record<string, unknown>) => void;
  /** Call after a contact/inquiry form succeeds (server-confirmed). */
  deeperGa4GenerateLead?: () => void;
  __deeperGa4KeyEventsBound?: boolean;
}

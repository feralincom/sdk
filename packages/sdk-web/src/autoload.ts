// Feralin Web SDK — piksel modülünün kendiliğinden yüklenmesi. Yalnız feralin.com'dan sunulan `/sdk/feralin.iife.js` dosyasının sonuna eklenir
// (apps/marketing/scripts/copy-sdk.mjs); npm paketinin çekirdeğine girmez. Böylece kod parçasını daha önce ekleyen site de yeni bir şey
// yapmadan panele verdiği pikselleri saydırır.
//
// İş: `feralin.initialize` çağrılınca analitik izni beklenir, projenin piksel listesi okunur (5 dakika önbellek) ve yalnız liste doluysa
// aynı klasördeki `feralin-tags.iife.js` eklenir. Piksel tanımlamayan projede ek betik inmez. `initialize({ …, tags: false })` kapatır.
import { addScript, loadPixelConfig } from "./pixel-config";
import type { Consent, FeralinListener } from "./index";

interface Core {
  initialize(options: { projectKey: string; tags?: boolean }): { subscribe(l: FeralinListener): () => void; getStatus(): { consent: Consent } | null };
}
type Win = Window & { feralin?: Core; feralinTags?: { mountTags(o: unknown): { stop(): void } } };

export function install(w: Win, scriptUrl: string | undefined): void {
  const core = w.feralin;
  if (!core || !scriptUrl) return;
  const base = scriptUrl.replace(/[^/]*$/, "");
  const apiUrl = `${new URL(scriptUrl).origin}/api`;
  let stop: (() => void) | null = null;
  w.feralin = {
    ...core,
    initialize(options) {
      stop?.();
      const client = core.initialize(options);
      if (options.tags === false) return client;
      let started = false;
      let active = true;
      let handle: { stop(): void } | undefined;
      const projectKey = options.projectKey;
      const begin = () => {
        if (started || client.getStatus()?.consent.analytics !== true) return;
        started = true;
        void loadPixelConfig({ apiUrl, projectKey }).then((config) => {
          if (!active || (config.pixels.length === 0 && config.sitePixels.length === 0)) return;
          const mount = () => { if (active) handle = w.feralinTags?.mountTags({ client, apiUrl, projectKey }); };
          if (w.feralinTags) mount();
          else addScript(`${base}feralin-tags.iife.js`).onload = mount;
        });
      };
      const unsubscribe = client.subscribe(begin);
      stop = () => { active = false; unsubscribe(); handle?.stop(); };
      begin();
      return client;
    },
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined") install(window as Win, (document.currentScript as HTMLScriptElement | null)?.src);

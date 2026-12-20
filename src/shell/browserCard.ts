import { useEffect, useRef, useState } from 'react';

import { agentPageOf } from '../browser/agentPages';
import { cardPlacement, type Placement } from '../browser/placement';
import { appBrowser, useBrowser, type BrowserPage, type BrowserState, type BrowserStore } from '../browser/store';
import type { MachineView } from '../machines/fleet';
import type { MessageSource } from './hosts';

export interface BrowserCardInput {
  /** The browser's pages (the app's own by default); read once, as the shell mounts. */
  store?: BrowserStore;
  source: MessageSource;
  machines: readonly MachineView[];
  /** The connected machines' ids, joined: their events are listened to again as it changes. */
  connected: string;
  window: { width: number; height: number };
  /** The width the docked sidebars take in this window. */
  beside: number;
}

export interface BrowserCard {
  browser: BrowserStore;
  pages: BrowserState;
  /** The page the card shows, or null (no card). */
  page: BrowserPage | null;
  placement: Placement;
  /** The shown page's id while its card floats over the conversation (Back's card step), else null. */
  floating: number | null;
  machine: { name: string; host: string } | null;
}

export function useBrowserCard({ store, source, machines, connected, window, beside }: BrowserCardInput): BrowserCard {
  const [browser] = useState(() => store ?? appBrowser());
  const pages = useBrowser(browser);

  // Pages agents open, from the live events of every connected machine (the sessions its client is attached to).
  const machinesNow = useRef(machines);
  useEffect(() => {
    machinesNow.current = machines;
  });
  useEffect(() => {
    if (!connected) return;
    const stops = connected.split(',').flatMap((machineId) => {
      const client = source.client(machineId);
      if (!client) return [];
      return [
        client.subscribe((message) => {
          if (message.type !== 'event') return;
          const found = agentPageOf(message.record);
          if (!found) return;
          const view = machinesNow.current.find((m) => m.machine.id === machineId);
          const source = view?.sessions.find((s) => s.id === message.session)?.title.trim() || view?.machine.name || '';
          if (found.kind === 'web') browser.agentWeb(found.url, machineId, source);
          else browser.canvas(found.notice, machineId, source);
        }),
      ];
    });
    return () => stops.forEach((stopListening) => stopListening());
  }, [connected, source, browser]);

  const page = pages.pages.find((p) => p.id === pages.shown) ?? null;
  const placement = cardPlacement(window, pages.docked, beside);
  const on = page?.machineId ? machines.find((m) => m.machine.id === page.machineId)?.machine : undefined;
  return {
    browser,
    pages,
    page,
    placement,
    floating: page && placement.kind !== 'docked' ? page.id : null,
    machine: on ? { name: on.name, host: on.host } : null,
  };
}

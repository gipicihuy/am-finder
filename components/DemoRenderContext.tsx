"use client";

import { createContext, useContext } from "react";
import type { PresetLink } from "@/lib/types";

export interface DemoRenderTarget {
  preset: PresetLink;
  creatorHandle?: string;
  fallbackAudioUrl?: string;
}

export interface DemoRenderContextValue {
  openWebRenderer: (target: DemoRenderTarget) => void;
}

const DemoRenderContext = createContext<DemoRenderContextValue | null>(null);

export const DemoRenderProvider = DemoRenderContext.Provider;

export function useDemoRender(): DemoRenderContextValue | null {
  return useContext(DemoRenderContext);
}

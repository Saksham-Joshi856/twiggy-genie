"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPromptDraft } from "./prompt-draft";

const PromptContext = createContext<ReturnType<typeof createPromptDraft> | null>(null);

export function PromptProvider({ children }: { children: ReactNode }) {
  const [draft] = useState(createPromptDraft);
  return <PromptContext.Provider value={draft}>{children}</PromptContext.Provider>;
}

export function usePromptDraft() {
  const draft = useContext(PromptContext);
  if (!draft) throw new Error("Missing prompt provider");
  return draft;
}

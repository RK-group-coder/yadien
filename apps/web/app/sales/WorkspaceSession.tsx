"use client";
import { createContext, useContext, useRef } from "react";
import type { ReactNode } from "react";
import type { ContractPreview, Strokes, Workspace } from "./types";
export type WorkspaceSession = {
  data?: Workspace;
  leadId?: string;
  planId?: string;
  offerId?: string;
  customerId?: string;
  publicView?: "plans" | "sign";
  internalView?: string;
  signature?: Strokes;
  consent?: boolean;
  signer?: string;
  signatureKey?: string;
  createdAgreement?: string;
  contractPreview?: ContractPreview | null;
};
const Context = createContext<Map<string, WorkspaceSession> | null>(null);
/** Memory only: persists during same-tab route changes, never localStorage or a server global. */
export default function WorkspaceSessionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const sessions = useRef(new Map<string, WorkspaceSession>());
  return (
    <Context.Provider value={sessions.current}>{children}</Context.Provider>
  );
}
export function useWorkspaceSessions() {
  const sessions = useContext(Context);
  if (!sessions) throw new Error("WorkspaceSessionProvider missing");
  return sessions;
}

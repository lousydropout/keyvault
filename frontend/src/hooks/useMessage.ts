import { wireText, type WireEntry } from "../../../shared/wire";
import { useCallback, useEffect, useRef, useState } from "react";

export type Encrypted = WireEntry;

export type Context = {
  address: string;
  chainId: number;
  encrypted: Encrypted;
  numEntries: number;
  overwrite?: boolean;
  publicationId?: string;
  resumeOnly?: boolean;
};

/**
 * Batch message format from extension (new format).
 */
type BatchData = {
  encrypteds: Encrypted[];
  publicationId?: string;
  resumeOnly?: boolean;
  address: string;
  startIndex: number;
  chainId: number;
};

/**
 * Result type for useMessage hook with batch support.
 */
export type MessageResult = {
  requestId: number;
  /** Full queue of entries to process */
  queue: Context[];
  /** Total entries in current batch */
  total: number;
  /** Number of entries remaining (including current) */
  remaining: number;
  /** Advance queue by count after successful batch submission */
  advance: (count: number) => void;
};

export function isEncrypted(obj: any): obj is Encrypted {
  if (!obj || typeof obj.iv !== "string" || typeof obj.ciphertext !== "string") return false;
  try { return !!wireText(obj); } catch { return false; }
}

function isBatchData(obj: any): obj is BatchData {
  return (
    typeof obj === "object" &&
    obj !== null &&
    Array.isArray(obj.encrypteds) &&
    (obj.publicationId === undefined || (typeof obj.publicationId === "string" &&
      /^[a-f0-9-]{36}$/.test(obj.publicationId) && obj.encrypteds.length <= 20)) &&
    obj.encrypteds.every(isEncrypted) &&
    typeof obj.address === "string" &&
    typeof obj.startIndex === "number" &&
    typeof obj.chainId === "number"
  );
}

export function isContext(obj: any): obj is Context {
  return (
    typeof obj === "object" &&
    obj !== null &&
    typeof obj.address === "string" &&
    typeof obj.chainId === "number" &&
    typeof obj.encrypted === "object" &&
    obj.encrypted !== null &&
    isEncrypted(obj.encrypted) &&
    typeof obj.numEntries === "number" &&
    (obj.overwrite === undefined || typeof obj.overwrite === "boolean")
  );
}

export const useMessage = (): MessageResult => {
  // Queue of entries to process
  const [requests, setRequests] = useState<{ id: number; queue: Context[]; total: number }[]>([]);
  const nextId = useRef(0);
  const queue = requests[0]?.queue ?? [];
  const total = requests[0]?.total ?? 0;

  const remaining = queue.length;

  // Advance queue by count after successful batch submission
  const advance = useCallback((count: number) => {
    setRequests((previous) => {
      if (!previous.length || count <= 0) return previous;
      const [head, ...rest] = previous;
      const queue = head.queue.slice(count);
      return queue.length ? [{ ...head, queue }, ...rest] : rest;
    });
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const { data: message } = event;

      if (typeof message === "object" && message?.type === "FROM_EXTENSION") {
        const data = message.data;

        if (message.action === "publicationProbe" && typeof data?.publicationId === "string") {
          window.postMessage({ type: "KEYVAULT_READY", publicationId: data.publicationId }, window.location.origin);
          return;
        }

        // Handle new batch format
        if (isBatchData(data)) {
          const entries: Context[] = data.encrypteds.map((encrypted, i) => ({
            address: data.address,
            chainId: data.chainId,
            encrypted,
            numEntries: data.startIndex + i,
            overwrite: true,
            ...(data.publicationId ? { publicationId: data.publicationId, resumeOnly: data.resumeOnly === true } : {}),
          }));
          if (!entries.length) return;
          const id = ++nextId.current;
          setRequests((previous) => [...previous, { id, queue: entries, total: entries.length }]);
          return;
        }

        // Handle legacy single-entry format
        if (isContext(data)) {
          const id = ++nextId.current;
          setRequests((previous) => [...previous, { id, queue: [data], total: 1 }]);
          return;
        }

      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return { queue, total, remaining, advance, requestId: requests[0]?.id ?? 0 };
};

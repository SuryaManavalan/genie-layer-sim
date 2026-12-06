// Trace context: every request runs inside an AsyncLocalStorage scope holding its trace id,
// and tracedFetch forwards it as x-trace-id so one id follows a request across services.
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";

type TraceCtx = { traceId: string };
const als = new AsyncLocalStorage<TraceCtx>();

export const newTraceId = () => `trc_${crypto.randomBytes(6).toString("hex")}`;
export const currentTrace = () => als.getStore();
export const runWithTrace = <T>(traceId: string, fn: () => T) => als.run({ traceId }, fn);
export const enterTrace = (traceId: string) => als.enterWith({ traceId });

export function tracedFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const headers = new Headers(init.headers);
  const traceId = currentTrace()?.traceId;
  if (traceId) headers.set("x-trace-id", traceId);
  const signal = init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : init.signal;
  return fetch(url, { ...init, headers, signal });
}

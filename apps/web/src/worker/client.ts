import {
  isEngineResponseMessage,
  type EngineRequestMessage,
  type EngineRequestPayload,
  type EngineResponseMessage,
  type EngineResultByKind,
} from "./protocol";

interface PendingRequest {
  readonly resolve: (response: EngineResponseMessage) => void;
  readonly reject: (err: Error) => void;
}

export class EngineWorkerClient {
  private readonly worker: Worker;
  private readonly pending = new Map<string, PendingRequest>();
  private nextSeq = 1;
  private disposed = false;

  public constructor() {
    this.worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });

    this.worker.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (!isEngineResponseMessage(event.data)) {
        return;
      }
      const response = event.data;
      const entry = this.pending.get(response.id);
      if (entry === undefined) {
        return;
      }
      this.pending.delete(response.id);
      entry.resolve(response);
    });

    this.worker.addEventListener("error", (event: ErrorEvent) => {
      const error = new Error(event.message || "Web Worker runtime error");
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
    });
  }

  private async send(payload: EngineRequestPayload): Promise<EngineResponseMessage> {
    if (this.disposed) {
      throw new Error("EngineWorkerClient has been disposed");
    }

    const id = `req_${this.nextSeq}`;
    this.nextSeq += 1;

    const response = await new Promise<EngineResponseMessage>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const message: EngineRequestMessage = { ...payload, id };
      this.worker.postMessage(message);
    });

    if (!response.ok) {
      throw new Error(response.error);
    }

    return response;
  }

  public async parseCsvBundle(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "parse_csv_bundle" }>, "kind">,
  ): Promise<EngineResultByKind["parse_csv_bundle"]> {
    const res = await this.send({ kind: "parse_csv_bundle", ...payload });
    if (res.ok && res.kind === "parse_csv_bundle") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async parseTable(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "parse_table" }>, "kind">,
  ): Promise<EngineResultByKind["parse_table"]> {
    const res = await this.send({ kind: "parse_table", ...payload });
    if (res.ok && res.kind === "parse_table") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async parseNotes(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "parse_notes" }>, "kind">,
  ): Promise<EngineResultByKind["parse_notes"]> {
    const res = await this.send({ kind: "parse_notes", ...payload });
    if (res.ok && res.kind === "parse_notes") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async runDiscovery(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "run_discovery" }>, "kind">,
  ): Promise<EngineResultByKind["run_discovery"]> {
    const res = await this.send({ kind: "run_discovery", ...payload });
    if (res.ok && res.kind === "run_discovery") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async flipSensitivity(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "flip_sensitivity" }>, "kind">,
  ): Promise<EngineResultByKind["flip_sensitivity"]> {
    const res = await this.send({ kind: "flip_sensitivity", ...payload });
    if (res.ok && res.kind === "flip_sensitivity") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async applyClarification(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "apply_clarification" }>, "kind">,
  ): Promise<EngineResultByKind["apply_clarification"]> {
    const res = await this.send({ kind: "apply_clarification", ...payload });
    if (res.ok && res.kind === "apply_clarification") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async executeNextCycle(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "execute_next_cycle" }>, "kind">,
  ): Promise<EngineResultByKind["execute_next_cycle"]> {
    const res = await this.send({ kind: "execute_next_cycle", ...payload });
    if (res.ok && res.kind === "execute_next_cycle") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async evaluateHoldout(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "evaluate_holdout" }>, "kind">,
  ): Promise<EngineResultByKind["evaluate_holdout"]> {
    const res = await this.send({ kind: "evaluate_holdout", ...payload });
    if (res.ok && res.kind === "evaluate_holdout") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public async exportSql(
    payload: Omit<Extract<EngineRequestPayload, { readonly kind: "export_sql" }>, "kind">,
  ): Promise<EngineResultByKind["export_sql"]> {
    const res = await this.send({ kind: "export_sql", ...payload });
    if (res.ok && res.kind === "export_sql") return res.result;
    throw new Error(`Unexpected worker response kind "${res.kind}"`);
  }

  public dispose(): void {
    this.disposed = true;
    for (const entry of this.pending.values()) {
      entry.reject(new Error("EngineWorkerClient disposed"));
    }
    this.pending.clear();
    this.worker.terminate();
  }
}

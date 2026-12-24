/** Servidor de rascunhos para os testes: guarda e confere a versão, como o de verdade. */
export class FakeDrafts {
  /** "sem resposta" grava e perde a resposta, uma vez. */
  network: "ok" | "offline" | "sem resposta" = "ok";
  readonly stored = new Map<string, { content: string; version: string }>();
  readonly saves: string[] = [];
  /** Turmas que recusam mudanças, com o motivo. */
  readonly refusals = new Map<string, { status: number; detail: string }>();
  private clock = 0;

  /** Grava como se fosse outro aparelho. */
  write(slot: string, work: unknown, classroomId = "c") {
    const version = new Date(Date.UTC(2026, 11, 24, 12, 0, (this.clock += 1))).toISOString();
    this.stored.set(`${classroomId}/${slot}`, { content: JSON.stringify(work), version });
    return version;
  }

  work = (slot: string, classroomId = "c"): unknown =>
    JSON.parse(this.stored.get(`${classroomId}/${slot}`)?.content ?? "null");

  /** Responde se o pedido for de rascunho. */
  answer(input: string, init: RequestInit = {}): Response | null {
    const [, classroomId, slot] = /\/classrooms\/([^/]+)\/drafts\/([^/]+)$/.exec(input) ?? [];
    if (!classroomId || !slot) return null;
    if (this.network === "offline") throw new TypeError("sem rede");
    const key = `${classroomId}/${slot}`;
    const current = this.stored.get(key);
    if (init.method !== "PUT") {
      return Response.json(current ?? { content: null, version: null });
    }
    const refusal = this.refusals.get(classroomId);
    if (refusal) return Response.json({ detail: refusal.detail }, { status: refusal.status });
    const { content, base } = JSON.parse(String(init.body)) as {
      content: string | null;
      base: string | null;
    };
    if (base !== (current?.version ?? null)) {
      return Response.json({ detail: "Mudou em outra aba." }, { status: 409 });
    }
    this.saves.push(key);
    let version: string | null = null;
    if (content === null) this.stored.delete(key);
    else version = this.write(slot, JSON.parse(content), classroomId);
    if (this.network === "sem resposta") {
      this.network = "ok";
      throw new TypeError("a conexão caiu depois de gravar");
    }
    return Response.json({ version });
  }
}

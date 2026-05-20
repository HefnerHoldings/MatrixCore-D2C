// Task #2445 — Helpdesk macros: text-template substitution + side-effects.
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskTicketMacros, helpdeskTickets, customers } from "@shared/schema";
import type { HelpdeskTicket, TicketMacro } from "@shared/schema";

export interface MacroAction {
  type: "set_status" | "set_priority" | "add_tag" | "assign_to";
  value: string;
}

export function renderMacro(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

export async function buildMacroVars(ticket: HelpdeskTicket): Promise<Record<string, string>> {
  const vars: Record<string, string> = {
    "ticket.number": String(ticket.ticketNumber),
    "ticket.subject": ticket.subject,
    "customer.name": ticket.contactName ?? "",
    "customer.firstName": (ticket.contactName ?? "").split(/\s+/)[0] ?? "",
    "customer.email": ticket.contactEmail ?? "",
  };
  if (ticket.customerId) {
    const rows = await db.select({
      firstName: customers.firstName,
      lastName: customers.lastName,
      email: customers.email,
    }).from(customers).where(eq(customers.id, ticket.customerId)).limit(1);
    const c = rows[0];
    if (c) {
      const fn = c.firstName ?? "";
      const ln = c.lastName ?? "";
      if (fn) vars["customer.firstName"] = fn;
      vars["customer.name"] = `${fn} ${ln}`.trim() || vars["customer.name"];
      vars["customer.email"] = c.email ?? vars["customer.email"];
    }
  }
  return vars;
}

// Task #2925 — Preview macro: render body med variabler uten å bumpe
// usage-count, append meldinger eller kjøre side-effekter. Brukes av
// takeover-formen for å vise agenten hva kunden faktisk vil få.
export async function previewMacro(ticketId: string, macroId: string, tenantId: string): Promise<{
  body: string;
}> {
  const macroRows = await db.select().from(helpdeskTicketMacros)
    .where(and(eq(helpdeskTicketMacros.id, macroId), eq(helpdeskTicketMacros.tenantId, tenantId))).limit(1);
  const macro = macroRows[0];
  if (!macro) throw new Error("macro not found");
  const ticketRows = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.id, ticketId), eq(helpdeskTickets.tenantId, tenantId))).limit(1);
  const ticket = ticketRows[0];
  if (!ticket) throw new Error("ticket not found");
  const vars = await buildMacroVars(ticket);
  return { body: renderMacro(macro.bodyTemplate, vars) };
}

export async function applyMacro(ticketId: string, macroId: string, tenantId: string): Promise<{
  body: string;
  appliedActions: MacroAction[];
}> {
  const macroRows = await db.select().from(helpdeskTicketMacros)
    .where(and(eq(helpdeskTicketMacros.id, macroId), eq(helpdeskTicketMacros.tenantId, tenantId))).limit(1);
  const macro: HelpdeskTicketMacro | undefined = macroRows[0];
  if (!macro) throw new Error("macro not found");
  const ticketRows = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.id, ticketId), eq(helpdeskTickets.tenantId, tenantId))).limit(1);
  const ticket = ticketRows[0];
  if (!ticket) throw new Error("ticket not found");

  const vars = await buildMacroVars(ticket);
  const body = renderMacro(macro.bodyTemplate, vars);

  const actions = (macro.actions as MacroAction[] | null) ?? [];
  const updates: Partial<HelpdeskTicket> = {};
  for (const a of actions) {
    if (a.type === "set_status") updates.status = a.value;
    else if (a.type === "set_priority") updates.priority = a.value;
    else if (a.type === "assign_to") {
      updates.assigneeUserId = a.value;
      updates.assignedAt = new Date();
    } else if (a.type === "add_tag") {
      const cur = (ticket.tags ?? []) as string[];
      if (!cur.includes(a.value)) updates.tags = [...cur, a.value];
    }
  }
  if (Object.keys(updates).length > 0) {
    updates.updatedAt = new Date();
    await db.update(helpdeskTickets).set(updates).where(eq(helpdeskTickets.id, ticketId));
  }
  await db.update(helpdeskTicketMacros).set({ usageCount: (macro.usageCount ?? 0) + 1 }).where(eq(helpdeskTicketMacros.id, macro.id));
  return { body, appliedActions: actions };
}

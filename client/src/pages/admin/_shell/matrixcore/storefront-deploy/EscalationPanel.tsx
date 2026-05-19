// Task #2266 — EscalationPanel: redigerer mottakerlisten for SMS/e-post-varsler.
// Validerer at e-post-domener matcher en verifisert Resend-avsender (Task #2266).
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bell,
  Loader2,
  Mail,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "../../shared/_shell";
import type { StorefrontEscalationContact } from "./types";
import { makeContactId } from "./helpers";

interface DraftContact {
  id: string;
  name: string;
  email: string;
  phone: string;
}

interface Props {
  contacts: StorefrontEscalationContact[];
  onSave: (contacts: StorefrontEscalationContact[]) => void;
  savePending: boolean;
  verifiedDomains: Set<string>;
}

export function EscalationPanel({
  contacts,
  onSave,
  savePending,
  verifiedDomains,
}: Props) {
  const { t } = useTranslation();
  const savedContacts = useMemo<DraftContact[]>(
    () =>
      contacts.map((c) => ({
        id: c.id,
        name: c.name ?? "",
        email: c.email ?? "",
        phone: c.phone ?? "",
      })),
    [contacts],
  );
  const [draft, setDraft] = useState<DraftContact[] | null>(null);
  const formContacts: DraftContact[] = draft ?? savedContacts;

  const dirty =
    draft !== null &&
    (formContacts.length !== savedContacts.length ||
      formContacts.some((c, i) => {
        const s = savedContacts[i];
        return !s || s.id !== c.id || s.name !== c.name || s.email !== c.email || s.phone !== c.phone;
      }));
  const valid = formContacts.every(
    (c) => (c.email ?? "").trim() !== "" || (c.phone ?? "").trim() !== "",
  );

  return (
    <Card
      title="Eskalerings-mottakere"
      subtitle="Får SMS/e-post når storefronten krysser feil-terskelen, og en closing-melding når den svarer igjen."
    >
      <div className="space-y-3">
        <div className="flex items-start gap-2">
          <Bell size={14} className="text-stone-500 mt-0.5" />
          <p className="text-[11px] text-stone-500">
            Hver rad må ha minst e-post eller telefon. Logges i kommunikasjons-historikken.
          </p>
        </div>

        {formContacts.length === 0 ? (
          <div
            className="text-[11px] text-stone-500 border border-dashed border-stone-200 p-3 bg-stone-50"
            data-testid="text-no-escalation-contacts"
          >
            Ingen mottakere konfigurert. Drift får ikke SMS/e-post — kun varsel i admin-innboksen.
          </div>
        ) : (
          <div className="space-y-2" data-testid="list-escalation-contacts">
            {formContacts.map((contact, idx) => {
              const rowInvalid = contact.email.trim() === "" && contact.phone.trim() === "";
              const updateField = (field: keyof DraftContact, value: string) => {
                const next = [...formContacts];
                next[idx] = { ...next[idx]!, [field]: value };
                setDraft(next);
              };
              const emailDomain = contact.email.includes("@")
                ? contact.email.split("@")[1]?.trim().toLowerCase() ?? ""
                : "";
              const domainUnverified =
                emailDomain !== "" &&
                verifiedDomains.size > 0 &&
                !verifiedDomains.has(emailDomain);
              const domainOk = emailDomain !== "" && verifiedDomains.has(emailDomain);
              return (
                <div
                  key={contact.id}
                  className={`grid grid-cols-1 md:grid-cols-[1fr_1.2fr_1fr_auto] gap-2 items-start border p-2 ${
                    rowInvalid ? "border-red-200 bg-red-50" : "border-stone-200 bg-white"
                  }`}
                  data-testid={`row-escalation-contact-${contact.id}`}
                >
                  <Input
                    value={contact.name}
                    onChange={(e) => updateField("name", e.target.value)}
                    placeholder="Navn (valgfri)"
                    className="text-xs"
                    data-testid={`input-contact-name-${contact.id}`}
                  />
                  <div className="relative">
                    <Mail
                      size={12}
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                    />
                    <Input
                      type="email"
                      value={contact.email}
                      onChange={(e) => updateField("email", e.target.value)}
                      placeholder="navn@firma.no"
                      className="text-xs font-mono pl-7"
                      data-testid={`input-contact-email-${contact.id}`}
                    />
                  </div>
                  <div className="relative">
                    <Phone
                      size={12}
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                    />
                    <Input
                      type="tel"
                      value={contact.phone}
                      onChange={(e) => updateField("phone", e.target.value)}
                      placeholder="+47 …"
                      className="text-xs font-mono pl-7"
                      data-testid={`input-contact-phone-${contact.id}`}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const next = formContacts.filter((_, i) => i !== idx);
                      setDraft(next);
                    }}
                    className="text-red-700 hover:bg-red-50"
                    data-testid={`button-remove-contact-${contact.id}`}
                  >
                    <Trash2 size={14} />
                  </Button>
                  {domainUnverified && (
                    <div
                      className="md:col-span-4 flex items-center gap-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1"
                      data-testid={`warn-domain-${contact.id}`}
                    >
                      <AlertTriangle size={12} />
                      <span>
                        {t("storefrontDeploy.eskaleringDomeneIkkeVerifisert", {
                          domain: emailDomain,
                        })}
                      </span>
                    </div>
                  )}
                  {domainOk && (
                    <div
                      className="md:col-span-4 flex items-center gap-1.5 text-[11px] text-emerald-700"
                      data-testid={`ok-domain-${contact.id}`}
                    >
                      <ShieldCheck size={12} />
                      <span>{t("storefrontDeploy.eskaleringDomeneOk")}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const next = [
                ...formContacts,
                { id: makeContactId(), name: "", email: "", phone: "" },
              ];
              setDraft(next);
            }}
            disabled={formContacts.length >= 20 || savePending}
            data-testid="button-add-escalation-contact"
          >
            <Plus size={14} className="mr-2" />
            Legg til mottaker
          </Button>
          {!valid && (
            <span className="text-[11px] text-red-700" data-testid="text-escalation-invalid">
              Hver mottaker må ha minst e-post eller telefon.
            </span>
          )}
          <div className="flex-1" />
          <Button
            size="sm"
            onClick={() => {
              onSave(
                formContacts.map((c) => ({
                  id: c.id,
                  name: c.name.trim(),
                  email: c.email.trim(),
                  phone: c.phone.trim(),
                })),
              );
              setDraft(null);
            }}
            disabled={!dirty || !valid || savePending}
            className="bg-cyan-700 hover:bg-cyan-800 text-white"
            data-testid="button-save-escalation"
          >
            {savePending ? (
              <Loader2 size={14} className="animate-spin mr-2" />
            ) : (
              <Save size={14} className="mr-2" />
            )}
            Lagre mottakere
          </Button>
          {dirty && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setDraft(null)}
              disabled={savePending}
              className="text-stone-500"
              data-testid="button-discard-escalation"
            >
              Forkast
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

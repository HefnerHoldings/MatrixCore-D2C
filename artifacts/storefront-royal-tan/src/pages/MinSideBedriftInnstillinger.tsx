// Task #2874 — Selvbetjent bedrifts-admin-side for leverings-adresser
// og kostnadssteder. Speiler mønsteret fra MinSideBedriftMedlemmer:
// alle medlemmer kan lese, kun admin kan endre. Default-flagging på
// adresser er per "kind" (shipping eller billing).

import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { portalFetch } from "@/lib/portalFetch";

type AddressKind = "shipping" | "billing";

interface Address {
  id: string;
  label: string;
  kind: AddressKind;
  recipientName: string | null;
  contactPhone: string | null;
  street1: string;
  street2: string | null;
  postalCode: string;
  city: string;
  countryCode: string;
  reference: string | null;
  notes: string | null;
  isDefault: boolean;
  isActive: boolean;
}

interface CostCenter {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

interface AddrResp { addresses: Address[]; viewerRole: string }
interface CcResp { costCenters: CostCenter[]; viewerRole: string }

const EMPTY_ADDR = {
  label: "",
  kind: "shipping" as AddressKind,
  recipientName: "",
  contactPhone: "",
  street1: "",
  street2: "",
  postalCode: "",
  city: "",
  countryCode: "NO",
  reference: "",
  notes: "",
  isDefault: false,
};

const EMPTY_CC = { code: "", name: "", description: "" };

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rt-card" style={{ marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function MinSideBedriftInnstillinger() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [viewerRole, setViewerRole] = useState<string>("viewer");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const isAdmin = viewerRole === "admin";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [a, c] = await Promise.all([
        portalFetch<AddrResp>("/api/storefront/b2b/addresses"),
        portalFetch<CcResp>("/api/storefront/b2b/cost-centers"),
      ]);
      setAddresses(a.addresses);
      setCostCenters(c.costCenters);
      setViewerRole(a.viewerRole);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Klarte ikke å laste data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // ----- Addresses -----
  const [addrDraft, setAddrDraft] = useState(EMPTY_ADDR);
  const [addrEditingId, setAddrEditingId] = useState<string | null>(null);
  const [addrSaving, setAddrSaving] = useState(false);

  const startEditAddr = (a: Address) => {
    setAddrEditingId(a.id);
    setAddrDraft({
      label: a.label,
      kind: a.kind,
      recipientName: a.recipientName ?? "",
      contactPhone: a.contactPhone ?? "",
      street1: a.street1,
      street2: a.street2 ?? "",
      postalCode: a.postalCode,
      city: a.city,
      countryCode: a.countryCode,
      reference: a.reference ?? "",
      notes: a.notes ?? "",
      isDefault: a.isDefault,
    });
  };
  const cancelAddr = () => { setAddrEditingId(null); setAddrDraft(EMPTY_ADDR); };

  const saveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrSaving(true);
    setMsg(null);
    try {
      const body = {
        ...addrDraft,
        recipientName: addrDraft.recipientName || null,
        contactPhone: addrDraft.contactPhone || null,
        street2: addrDraft.street2 || null,
        reference: addrDraft.reference || null,
        notes: addrDraft.notes || null,
      };
      if (addrEditingId) {
        await portalFetch(`/api/storefront/b2b/addresses/${addrEditingId}`, { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await portalFetch(`/api/storefront/b2b/addresses`, { method: "POST", body: JSON.stringify(body) });
      }
      setMsg(addrEditingId ? "Adresse oppdatert" : "Adresse lagt til");
      cancelAddr();
      await load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Klarte ikke å lagre adresse");
    } finally {
      setAddrSaving(false);
    }
  };

  const deleteAddress = async (id: string) => {
    if (!confirm("Slette adressen?")) return;
    try {
      await portalFetch(`/api/storefront/b2b/addresses/${id}`, { method: "DELETE" });
      await load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Klarte ikke å slette");
    }
  };

  // ----- Cost centers -----
  const [ccDraft, setCcDraft] = useState(EMPTY_CC);
  const [ccEditingId, setCcEditingId] = useState<string | null>(null);
  const [ccSaving, setCcSaving] = useState(false);

  const startEditCc = (c: CostCenter) => {
    setCcEditingId(c.id);
    setCcDraft({ code: c.code, name: c.name, description: c.description ?? "" });
  };
  const cancelCc = () => { setCcEditingId(null); setCcDraft(EMPTY_CC); };

  const saveCc = async (e: React.FormEvent) => {
    e.preventDefault();
    setCcSaving(true);
    setMsg(null);
    try {
      const body = { ...ccDraft, description: ccDraft.description || null };
      if (ccEditingId) {
        await portalFetch(`/api/storefront/b2b/cost-centers/${ccEditingId}`, { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await portalFetch(`/api/storefront/b2b/cost-centers`, { method: "POST", body: JSON.stringify(body) });
      }
      setMsg(ccEditingId ? "Kostnadssted oppdatert" : "Kostnadssted lagt til");
      cancelCc();
      await load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Klarte ikke å lagre kostnadssted");
    } finally {
      setCcSaving(false);
    }
  };

  const deleteCc = async (id: string) => {
    if (!confirm("Slette kostnadsstedet?")) return;
    try {
      await portalFetch(`/api/storefront/b2b/cost-centers/${id}`, { method: "DELETE" });
      await load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Klarte ikke å slette");
    }
  };

  if (loading) return <div className="rt-card">Laster …</div>;
  if (error) return <div className="rt-card" style={{ color: "#991b1b" }}>{error}</div>;

  const inputStyle: React.CSSProperties = { padding: 8, border: "1px solid #d1d5db", borderRadius: 6, width: "100%" };
  const fieldRow: React.CSSProperties = { display: "grid", gap: 8, gridTemplateColumns: "1fr 1fr", marginBottom: 8 };

  return (
    <div data-testid="page-min-side-bedrift-innstillinger" style={{ maxWidth: 880, margin: "0 auto", padding: 16 }}>
      <p style={{ marginBottom: 16 }}>
        <Link href="/min-side" data-testid="link-back-min-side">← Tilbake til Min side</Link>
        {" · "}
        <Link href="/min-side/bedrift/medlemmer" data-testid="link-medlemmer">Kolleger</Link>
      </p>
      <h1>Bedriftsinnstillinger</h1>
      {!isAdmin && (
        <p style={{ color: "#6b7280", fontStyle: "italic" }}>
          Du har lese-tilgang. Be en bedrifts-admin om å gjøre endringer.
        </p>
      )}
      {msg && <div data-testid="text-msg" style={{ padding: 8, background: "#eef2ff", color: "#3730a3", borderRadius: 6, marginBottom: 12 }}>{msg}</div>}

      <Section title="Leverings-adresser">
        {addresses.length === 0 ? (
          <p style={{ color: "#6b7280" }}>Ingen adresser lagret enda.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {addresses.map((a) => (
              <li key={a.id} data-testid={`row-address-${a.id}`} style={{ padding: 12, border: "1px solid #e5e7eb", borderRadius: 6, marginBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
                  <div>
                    <strong>{a.label}</strong>{" "}
                    <span style={{ fontSize: 12, color: "#6b7280" }}>({a.kind === "shipping" ? "Levering" : "Faktura"})</span>
                    {a.isDefault && <span style={{ marginLeft: 8, padding: "2px 6px", background: "#e6f4ea", color: "#1e6b32", borderRadius: 4, fontSize: 11 }}>Standard</span>}
                    <div style={{ fontSize: 14, color: "#374151", marginTop: 4 }}>
                      {a.recipientName && <div>{a.recipientName}</div>}
                      <div>{a.street1}{a.street2 ? `, ${a.street2}` : ""}</div>
                      <div>{a.postalCode} {a.city}, {a.countryCode}</div>
                      {a.reference && <div style={{ color: "#6b7280" }}>Ref: {a.reference}</div>}
                    </div>
                  </div>
                  {isAdmin && (
                    <div style={{ display: "flex", gap: 8 }}>
                      <button data-testid={`button-edit-address-${a.id}`} type="button" onClick={() => startEditAddr(a)}>Rediger</button>
                      <button data-testid={`button-delete-address-${a.id}`} type="button" onClick={() => deleteAddress(a.id)}>Slett</button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {isAdmin && (
          <form onSubmit={saveAddress} style={{ marginTop: 16, padding: 12, background: "#f9fafb", borderRadius: 6 }}>
            <h3 style={{ marginTop: 0 }}>{addrEditingId ? "Rediger adresse" : "Ny adresse"}</h3>
            <div style={fieldRow}>
              <input data-testid="input-address-label" required placeholder="Navn på adresse (f.eks. Hovedlager)" style={inputStyle}
                value={addrDraft.label} onChange={(e) => setAddrDraft({ ...addrDraft, label: e.target.value })} />
              <select data-testid="select-address-kind" style={inputStyle} value={addrDraft.kind}
                onChange={(e) => setAddrDraft({ ...addrDraft, kind: e.target.value as AddressKind })}>
                <option value="shipping">Levering</option>
                <option value="billing">Faktura</option>
              </select>
            </div>
            <div style={fieldRow}>
              <input data-testid="input-address-recipient" placeholder="Mottaker" style={inputStyle}
                value={addrDraft.recipientName} onChange={(e) => setAddrDraft({ ...addrDraft, recipientName: e.target.value })} />
              <input data-testid="input-address-phone" placeholder="Telefon" style={inputStyle}
                value={addrDraft.contactPhone} onChange={(e) => setAddrDraft({ ...addrDraft, contactPhone: e.target.value })} />
            </div>
            <div style={{ marginBottom: 8 }}>
              <input data-testid="input-address-street1" required placeholder="Gateadresse" style={inputStyle}
                value={addrDraft.street1} onChange={(e) => setAddrDraft({ ...addrDraft, street1: e.target.value })} />
            </div>
            <div style={fieldRow}>
              <input data-testid="input-address-postal" required placeholder="Postnr" style={inputStyle}
                value={addrDraft.postalCode} onChange={(e) => setAddrDraft({ ...addrDraft, postalCode: e.target.value })} />
              <input data-testid="input-address-city" required placeholder="Sted" style={inputStyle}
                value={addrDraft.city} onChange={(e) => setAddrDraft({ ...addrDraft, city: e.target.value })} />
            </div>
            <div style={fieldRow}>
              <input data-testid="input-address-reference" placeholder="Referanse (PO-nr o.l.)" style={inputStyle}
                value={addrDraft.reference} onChange={(e) => setAddrDraft({ ...addrDraft, reference: e.target.value })} />
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input data-testid="checkbox-address-default" type="checkbox" checked={addrDraft.isDefault}
                  onChange={(e) => setAddrDraft({ ...addrDraft, isDefault: e.target.checked })} />
                Standard for valgt type
              </label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button data-testid="button-save-address" type="submit" disabled={addrSaving}>
                {addrSaving ? "Lagrer …" : (addrEditingId ? "Lagre endringer" : "Legg til")}
              </button>
              {addrEditingId && <button type="button" onClick={cancelAddr}>Avbryt</button>}
            </div>
          </form>
        )}
      </Section>

      <Section title="Kostnadssteder">
        {costCenters.length === 0 ? (
          <p style={{ color: "#6b7280" }}>Ingen kostnadssteder lagret enda.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>
                <th style={{ padding: 8 }}>Kode</th>
                <th style={{ padding: 8 }}>Navn</th>
                <th style={{ padding: 8 }}>Beskrivelse</th>
                <th style={{ padding: 8 }}>Aktiv</th>
                {isAdmin && <th style={{ padding: 8 }} />}
              </tr>
            </thead>
            <tbody>
              {costCenters.map((c) => (
                <tr key={c.id} data-testid={`row-cost-center-${c.id}`} style={{ borderBottom: "1px solid #f3f4f6" }}>
                  <td style={{ padding: 8, fontFamily: "monospace" }}>{c.code}</td>
                  <td style={{ padding: 8 }}>{c.name}</td>
                  <td style={{ padding: 8, color: "#6b7280" }}>{c.description ?? ""}</td>
                  <td style={{ padding: 8 }}>{c.isActive ? "Ja" : "Nei"}</td>
                  {isAdmin && (
                    <td style={{ padding: 8, display: "flex", gap: 8 }}>
                      <button data-testid={`button-edit-cost-center-${c.id}`} type="button" onClick={() => startEditCc(c)}>Rediger</button>
                      <button data-testid={`button-delete-cost-center-${c.id}`} type="button" onClick={() => deleteCc(c.id)}>Slett</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {isAdmin && (
          <form onSubmit={saveCc} style={{ marginTop: 16, padding: 12, background: "#f9fafb", borderRadius: 6 }}>
            <h3 style={{ marginTop: 0 }}>{ccEditingId ? "Rediger kostnadssted" : "Nytt kostnadssted"}</h3>
            <div style={fieldRow}>
              <input data-testid="input-cc-code" required placeholder="Kode (f.eks. AVD-1001)" style={inputStyle}
                value={ccDraft.code} onChange={(e) => setCcDraft({ ...ccDraft, code: e.target.value })} />
              <input data-testid="input-cc-name" required placeholder="Navn" style={inputStyle}
                value={ccDraft.name} onChange={(e) => setCcDraft({ ...ccDraft, name: e.target.value })} />
            </div>
            <div style={{ marginBottom: 8 }}>
              <input data-testid="input-cc-description" placeholder="Beskrivelse" style={inputStyle}
                value={ccDraft.description} onChange={(e) => setCcDraft({ ...ccDraft, description: e.target.value })} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button data-testid="button-save-cost-center" type="submit" disabled={ccSaving}>
                {ccSaving ? "Lagrer …" : (ccEditingId ? "Lagre endringer" : "Legg til")}
              </button>
              {ccEditingId && <button type="button" onClick={cancelCc}>Avbryt</button>}
            </div>
          </form>
        )}
      </Section>
    </div>
  );
}

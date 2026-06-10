import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { HubTabs, ORG_HUB_TABS } from "../shared/HubTabs";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.cyan;

const PROVIDERS: Array<{ slug: "google" | "microsoft" | "okta" | "saml-generic"; navn: string }> = [
  { slug: "google", navn: "Google Workspace" },
  { slug: "microsoft", navn: "Microsoft Entra ID" },
  { slug: "okta", navn: "Okta" },
  { slug: "saml-generic", navn: "Generisk SAML 2.0" },
];

interface SsoConfig {
  id: string;
  organizationId: string | null;
  provider: "google" | "microsoft" | "okta" | "saml-generic";
  displayName: string;
  domain: string;
  ssoUrl: string | null;
  certificatePem: string | null;
  attributeMapping: Record<string, string>;
  securitySettings: {
    force2fa?: boolean;
    maxSessionHours?: number;
    ipAllowlist?: string[];
    autoProvision?: boolean;
  };
  isActive: boolean;
  linkedUserCount: number;
  lastTestedAt: string | null;
  lastTestStatus: "ok" | "error" | null;
  lastSyncAt: string | null;
}

interface ConfigsResponse {
  configs: SsoConfig[];
  organizationId: string | null;
}

interface SpMetadata {
  entityId: string;
  acsUrl: string;
  metadataUrl: string;
  certificatePem: string;
  createdAt: string;
}

export default function SsoKonfig() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast } = useToast();

  const list = useQuery<ConfigsResponse>({
    queryKey: ["/api/admin/sso/configs"],
    queryFn: () => apiRequest("GET", "/api/admin/sso/configs").then((r) => r.json()),
  });

  const spMetadata = useQuery<SpMetadata>({
    queryKey: ["/api/admin/sso/sp-metadata.json"],
    queryFn: () => apiRequest("GET", "/api/admin/sso/sp-metadata.json").then((r) => r.json()),
  });

  function copyToClipboard(value: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(value).then(
        () => toast({ title: "Kopiert til utklippstavlen" }),
        () => toast({ title: "Klarte ikke å kopiere" }),
      );
    }
  }

  const configs = list.data?.configs ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const active = useMemo(
    () => configs.find((c) => c.id === selectedId) ?? configs[0] ?? null,
    [configs, selectedId],
  );
  useEffect(() => {
    if (!selectedId && configs[0]) setSelectedId(configs[0].id);
  }, [configs, selectedId]);

  const [draft, setDraft] = useState<SsoConfig | null>(null);
  useEffect(() => {
    setDraft(active ? { ...active } : null);
  }, [active?.id]);

  const createMut = useMutation({
    mutationFn: async (input: {
      provider: SsoConfig["provider"];
      displayName: string;
      domain: string;
    }) => {
      const res = await apiRequest("POST", "/api/admin/sso/configs", input);
      return res.json() as Promise<SsoConfig>;
    },
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/sso/configs"] });
      setSelectedId(row.id);
      toast({ title: "SSO-leverandør lagt til" });
    },
    onError: (err: Error) => toast({ title: "Klarte ikke å opprette", description: err.message }),
  });

  const saveMut = useMutation({
    mutationFn: async (patch: Partial<SsoConfig> & { id: string }) => {
      const { id, ...rest } = patch;
      const res = await apiRequest("PATCH", `/api/admin/sso/configs/${id}`, rest);
      return res.json() as Promise<SsoConfig>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/sso/configs"] });
      toast({ title: "SSO-konfigurasjon lagret" });
    },
    onError: (err: Error) => toast({ title: "Klarte ikke å lagre", description: err.message }),
  });

  const testMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/sso/configs/${id}/test`, {});
      return res.json() as Promise<{ ok: boolean; status: string; errors: string[] }>;
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/sso/configs"] });
      toast({
        title: r.ok ? "SSO-test ok" : "SSO-test feilet",
        description: r.ok ? undefined : r.errors.join(", "),
      });
    },
  });

  function patchDraft(patch: Partial<SsoConfig>) {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function patchSecurity(patch: Partial<SsoConfig["securitySettings"]>) {
    setDraft((prev) =>
      prev ? { ...prev, securitySettings: { ...prev.securitySettings, ...patch } } : prev,
    );
  }

  function saveActive() {
    if (!draft) return;
    saveMut.mutate({
      id: draft.id,
      displayName: draft.displayName,
      domain: draft.domain,
      ssoUrl: draft.ssoUrl,
      certificatePem: draft.certificatePem,
      attributeMapping: draft.attributeMapping,
      securitySettings: draft.securitySettings,
      isActive: draft.isActive,
    });
  }

  function setActive(provider: SsoConfig["provider"]) {
    const existing = configs.find((c) => c.provider === provider);
    if (existing) {
      setSelectedId(existing.id);
      return;
    }
    const meta = PROVIDERS.find((p) => p.slug === provider);
    const domain = window.prompt("E-post-domene for denne SSO-konfigurasjonen", "")?.trim() ?? "";
    if (!domain) return;
    createMut.mutate({
      provider,
      displayName: meta?.navn ?? provider,
      domain: domain.toLowerCase(),
    });
  }

  const totalUsers = useMemo(
    () => configs.reduce((acc, c) => acc + (c.linkedUserCount ?? 0), 0),
    [configs],
  );
  const anyActive = configs.some((c) => c.isActive);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "SSO og pålogging"]}
      pageTitle={t("security.sso.title")}
      pageSubtitle={t("security.sso.subtitle")}
      nav={matrixcoreNav("sso")}
      accent={accent}
      headerActions={
        <button
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          data-testid="btn-vis-dokumentasjon"
        >
          ▤ Dokumentasjon
        </button>
      }
    >
      <HubTabs activeId="sso" tabs={ORG_HUB_TABS} />

      <div>
        <div className="text-[22px] font-semibold text-slate-900">SSO og pålogging</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-sso-summary">
          {totalUsers} brukere logger inn via SSO — {configs.length} leverandør(er) konfigurert.
        </div>
      </div>

      {list.isLoading && (
        <div className="text-sm text-slate-500 py-6" data-testid="text-sso-loading">
          Laster SSO-konfigurasjon…
        </div>
      )}

      {!list.isLoading && (
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-8 space-y-4">
            <Card title="Identitetsleverandør (IdP)" subtitle="Velg én leverandør per organisasjon">
              <div className="grid grid-cols-3 gap-3">
                {PROVIDERS.map((p) => {
                  const cfg = configs.find((c) => c.provider === p.slug);
                  const isSelected = active?.provider === p.slug;
                  return (
                    <button
                      key={p.slug}
                      onClick={() => setActive(p.slug)}
                      className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition ${
                        isSelected
                          ? "border-cyan-500 bg-cyan-50/60 ring-1 ring-cyan-500"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                      data-testid={`btn-idp-${p.slug}`}
                    >
                      <span
                        className={`w-8 h-8 rounded-md grid place-items-center text-base ${
                          isSelected ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500"
                        }`}
                        aria-hidden
                      >
                        ◉
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-slate-800 truncate">{p.navn}</div>
                        <div className="text-[10px] tracking-wider uppercase text-slate-500 mt-0.5 flex items-center gap-1">
                          <span>{cfg ? "●" : "◯"}</span>
                          <span>{cfg ? (cfg.isActive ? "Aktiv" : "Lagret") : "Ikke konfigurert"}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card
              title="SP-metadata"
              subtitle="Last ned og last opp til IdP-konfigurasjonen for å støtte krypterte assertions"
            >
              {spMetadata.isLoading && (
                <div className="text-sm text-slate-500" data-testid="text-sp-metadata-loading">
                  Henter SP-metadata…
                </div>
              )}
              {spMetadata.data && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] tracking-wider uppercase text-slate-500">EntityID</label>
                    <div
                      className="mt-1 flex items-center gap-2 text-[12px] font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
                      data-testid="text-sp-entity-id"
                    >
                      <span className="flex-1 truncate">{spMetadata.data.entityId}</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(spMetadata.data!.entityId)}
                        className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-white"
                        data-testid="btn-copy-entity-id"
                      >
                        Kopier
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] tracking-wider uppercase text-slate-500">
                      ACS (Assertion Consumer Service) URL
                    </label>
                    <div
                      className="mt-1 flex items-center gap-2 text-[12px] font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
                      data-testid="text-sp-acs-url"
                    >
                      <span className="flex-1 truncate">{spMetadata.data.acsUrl}</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(spMetadata.data!.acsUrl)}
                        className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-white"
                        data-testid="btn-copy-acs-url"
                      >
                        Kopier
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] tracking-wider uppercase text-slate-500">
                      Metadata-URL (for IdP-er som henter dynamisk)
                    </label>
                    <div
                      className="mt-1 flex items-center gap-2 text-[12px] font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
                      data-testid="text-sp-metadata-url"
                    >
                      <span className="flex-1 truncate">{spMetadata.data.metadataUrl}</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(spMetadata.data!.metadataUrl)}
                        className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-white"
                        data-testid="btn-copy-metadata-url"
                      >
                        Kopier
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <a
                      href="/api/admin/sso/sp-metadata?download=1"
                      className={`text-sm ${accent.bg} text-white rounded-md px-3 py-2`}
                      data-testid="btn-last-ned-sp-metadata"
                    >
                      Last ned metadata-XML
                    </a>
                    <a
                      href="/api/admin/sso/sp-metadata"
                      target="_blank"
                      rel="noopener"
                      className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50"
                      data-testid="btn-vis-sp-metadata"
                    >
                      Vis XML
                    </a>
                  </div>
                  <details className="text-[12px]">
                    <summary className="cursor-pointer text-slate-600 hover:text-slate-900">
                      Vis SP X.509-sertifikat
                    </summary>
                    <pre
                      className="mt-2 max-h-48 overflow-auto bg-slate-50 border border-slate-200 rounded-md p-3 font-mono text-[11px] whitespace-pre-wrap break-all"
                      data-testid="text-sp-certificate"
                    >
                      {spMetadata.data.certificatePem}
                    </pre>
                  </details>
                </div>
              )}
            </Card>

            {draft && (
              <Card
                title={`Konfigurasjon — ${draft.displayName}`}
                subtitle="Domene-bundet SAML 2.0"
              >
                <div className="space-y-4">
                  <div>
                    <label className="text-[12px] font-medium text-slate-700">Domene</label>
                    <input
                      type="text"
                      value={draft.domain}
                      onChange={(e) => patchDraft({ domain: e.target.value })}
                      className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid="input-domene"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-medium text-slate-700">SSO URL</label>
                    <input
                      type="text"
                      value={draft.ssoUrl ?? ""}
                      onChange={(e) => patchDraft({ ssoUrl: e.target.value })}
                      placeholder="https://accounts.example.com/o/saml2/idp?idpid=..."
                      className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid="input-sso-url"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-medium text-slate-700">Sertifikat (X.509 PEM)</label>
                    <textarea
                      rows={5}
                      value={draft.certificatePem ?? ""}
                      onChange={(e) => patchDraft({ certificatePem: e.target.value })}
                      placeholder={"-----BEGIN CERTIFICATE-----\nMIIDdTCCAl2gAwIBAgI...\n-----END CERTIFICATE-----"}
                      className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid="textarea-sertifikat"
                    />
                  </div>

                  <div>
                    <div className="text-[12px] font-medium text-slate-700 mb-1.5">Attributt-mapping</div>
                    <table className="w-full text-sm border border-slate-200 rounded-md overflow-hidden">
                      <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50">
                        <tr>
                          <th className="text-left px-3 py-2">MatrixCORE-felt</th>
                          <th className="text-center w-10"></th>
                          <th className="text-left px-3 py-2">SAML-attributt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(["email", "name", "role"] as const).map((field, i) => (
                          <tr key={field} className="border-t border-slate-200" data-testid={`row-mapping-${i}`}>
                            <td className="px-3 py-2 font-medium text-slate-800">{field}</td>
                            <td className="text-center text-slate-400">→</td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={draft.attributeMapping[field] ?? ""}
                                onChange={(e) =>
                                  patchDraft({
                                    attributeMapping: {
                                      ...draft.attributeMapping,
                                      [field]: e.target.value,
                                    },
                                  })
                                }
                                placeholder={field === "role" ? "groups" : field}
                                className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                                data-testid={`input-mapping-${field}`}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center gap-3 pt-2">
                    <button
                      onClick={() => testMut.mutate(draft.id)}
                      disabled={testMut.isPending}
                      className="text-sm border border-slate-300 rounded-md px-3.5 py-2 hover:bg-slate-50 disabled:opacity-50"
                      data-testid="btn-test-sso"
                    >
                      {testMut.isPending ? "Tester…" : "Test SSO"}
                    </button>
                    {draft.lastTestedAt && (
                      <div
                        className={`flex items-center gap-2 text-[12px] ${
                          draft.lastTestStatus === "ok" ? "text-emerald-700" : "text-rose-700"
                        }`}
                        data-testid="status-sist-test"
                      >
                        <span
                          className={`w-5 h-5 rounded-full grid place-items-center text-[10px] ${
                            draft.lastTestStatus === "ok" ? "bg-emerald-100" : "bg-rose-100"
                          }`}
                        >
                          {draft.lastTestStatus === "ok" ? "✓" : "!"}
                        </span>
                        <span>
                          Sist test{" "}
                          <span className="font-mono tabular-nums">
                            {new Date(draft.lastTestedAt).toLocaleString("nb-NO")}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            )}

            {!draft && (
              <Card title="Ingen leverandør valgt">
                <p className="text-sm text-slate-600">
                  Velg en leverandør over for å konfigurere SSO. Du blir bedt om å oppgi e-post-domenet
                  som skal rute brukerne til denne leverandøren.
                </p>
              </Card>
            )}
          </div>

          <aside className="col-span-4 space-y-4" style={{ width: 320, marginLeft: "auto" }}>
            <Card title="Tilstand">
              <ul className="text-[12px] space-y-2.5">
                <li className="flex items-center justify-between">
                  <span className="text-slate-500">SSO</span>
                  <StatusPill tone={anyActive ? "ok" : "warn"}>{anyActive ? "Aktiv" : "Inaktiv"}</StatusPill>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-slate-500">Brukere via SSO</span>
                  <span className="font-semibold text-slate-800 tabular-nums" data-testid="text-brukere-sso">
                    {totalUsers}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-slate-500">Leverandører</span>
                  <span className="font-semibold text-slate-800 tabular-nums">{configs.length}</span>
                </li>
                {draft?.lastSyncAt && (
                  <li className="flex items-center justify-between">
                    <span className="text-slate-500">Sist sync</span>
                    <span className="text-slate-700 font-mono">
                      {new Date(draft.lastSyncAt).toLocaleString("nb-NO")}
                    </span>
                  </li>
                )}
              </ul>
            </Card>

            {draft && (
              <Card title="Sikkerhetsinnstillinger">
                <ul className="text-[12px] space-y-3">
                  <li className="flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-800">Tving 2FA</div>
                      <div className="text-[11px] text-slate-500">For alle SSO-brukere</div>
                    </div>
                    <button
                      onClick={() => patchSecurity({ force2fa: !draft.securitySettings.force2fa })}
                      className={`w-9 h-5 rounded-full relative ${
                        draft.securitySettings.force2fa ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                      data-testid="toggle-tving-2fa"
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                          draft.securitySettings.force2fa ? "right-0.5" : "left-0.5"
                        }`}
                      />
                    </button>
                  </li>
                  <li className="flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-800">Maks sesjonstid</div>
                      <div className="text-[11px] text-slate-500">Auto-utlogging etter inaktivitet</div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={draft.securitySettings.maxSessionHours ?? 8}
                      onChange={(e) => patchSecurity({ maxSessionHours: parseInt(e.target.value, 10) })}
                      className="w-16 text-[12px] border border-slate-200 rounded px-2 py-1 font-mono tabular-nums text-right"
                      data-testid="input-max-session-hours"
                    />
                  </li>
                  <li className="flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-800">Auto-provisjonering</div>
                      <div className="text-[11px] text-slate-500">Opprett bruker ved første pålogging</div>
                    </div>
                    <button
                      onClick={() =>
                        patchSecurity({ autoProvision: !draft.securitySettings.autoProvision })
                      }
                      className={`w-9 h-5 rounded-full relative ${
                        draft.securitySettings.autoProvision ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                      data-testid="toggle-auto-provision"
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                          draft.securitySettings.autoProvision ? "right-0.5" : "left-0.5"
                        }`}
                      />
                    </button>
                  </li>
                </ul>
              </Card>
            )}

            {draft && (
              <div className="space-y-2">
                <button
                  onClick={() => {
                    patchDraft({ isActive: false });
                    saveMut.mutate({ id: draft.id, isActive: false });
                  }}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 text-slate-700"
                  data-testid="btn-lagre-deaktiver"
                >
                  Lagre og deaktiver
                </button>
                <button
                  onClick={() => {
                    patchDraft({ isActive: true });
                    saveMut.mutate({
                      id: draft.id,
                      displayName: draft.displayName,
                      domain: draft.domain,
                      ssoUrl: draft.ssoUrl,
                      certificatePem: draft.certificatePem,
                      attributeMapping: draft.attributeMapping,
                      securitySettings: draft.securitySettings,
                      isActive: true,
                    });
                  }}
                  disabled={saveMut.isPending}
                  className={`w-full text-sm ${accent.bg} text-white rounded-md px-3 py-2 disabled:opacity-50`}
                  data-testid="btn-lagre-konfigurasjon"
                >
                  {saveMut.isPending ? "Lagrer…" : "Lagre konfigurasjon"}
                </button>
                <button
                  onClick={saveActive}
                  disabled={saveMut.isPending}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                  data-testid="btn-lagre-utkast"
                >
                  Lagre utkast (uten å aktivere)
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </NerveShell>
  );
}

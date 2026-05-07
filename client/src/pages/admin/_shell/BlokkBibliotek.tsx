// Blokk-bibliotek-side — Task #482.
//
// Viser alle blokk-typer fra `block_definitions` (data-drevet, ikke
// hardkodet i React). Admin kan opprette egne varianter av en eksisterende
// blokk (kopier + endre standardverdier).
import { Fragment, useMemo, useState } from "react";
import { ACCENTS, Card, NerveShell, StatusPill, innholdNav } from "./_shell";
import { HubTabs, INNHOLD_BLOKKER_HUB_TABS } from "./HubTabs";
import {
  useBlockDefinitions,
  useBlockVariants,
  useCreateBlockVariant,
  useDeleteBlockVariant,
  useUpdateBlockDefinition,
  type BlockDefinitionRow,
  type BlockVariantRow,
} from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function VariantDialog({
  base, onClose, onCreated,
}: {
  base: BlockDefinitionRow;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { toast } = useToast();
  const createM = useCreateBlockVariant();
  const [name, setName] = useState(`${base.label} — variant`);
  const [description, setDescription] = useState("");
  const [props, setProps] = useState<Record<string, unknown>>({ ...base.defaultProps });

  function setProp(key: string, value: unknown) {
    setProps((p) => ({ ...p, [key]: value }));
  }

  async function handleCreate() {
    try {
      await createM.mutateAsync({
        baseBlockId: base.id,
        name,
        description: description || null,
        overrides: { defaultProps: props, defaultStyling: {} },
        isActive: true,
      });
      toast({ title: "Variant opprettet", description: `${name} er lagt til i biblioteket.` });
      onCreated();
      onClose();
    } catch (e) {
      toast({ title: "Klarte ikke opprette", description: String(e), variant: "destructive" });
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6" data-testid="dialog-create-variant">
      <div className="bg-white rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <div className="font-semibold text-slate-800 text-sm">Ny variant av «{base.label}»</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{"Endre standardverdier og lagre som ny variant. Base-blokken er uendret."}</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Lukk" data-testid="btn-close-variant">✕</button>
        </div>
        <div className="p-5 space-y-4">
          <label className="block">
            <span className="text-[11px] text-slate-600 block mb-1">Variant-navn</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
              data-testid="input-variant-name"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-600 block mb-1">Beskrivelse (valgfritt)</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
              data-testid="input-variant-description"
            />
          </label>
          <div className="border-t border-slate-100 pt-3">
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Standard-verdier for variant</div>
            <div className="grid grid-cols-2 gap-3">
              {base.schema.map((field) => {
                const v = (props[field.key] ?? "") as string;
                if (field.type === "textarea") {
                  return (
                    <label key={field.key} className="block col-span-2">
                      <span className="text-[11px] text-slate-600 block mb-1">{field.label}</span>
                      <textarea
                        value={String(v)}
                        onChange={(e) => setProp(field.key, e.target.value)}
                        rows={3}
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                        data-testid={`input-variant-${field.key}`}
                      />
                    </label>
                  );
                }
                if (field.type === "boolean") {
                  return (
                    <label key={field.key} className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600">{field.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(props[field.key])}
                        onChange={(e) => setProp(field.key, e.target.checked)}
                        data-testid={`input-variant-${field.key}`}
                      />
                    </label>
                  );
                }
                if (field.type === "color") {
                  return (
                    <label key={field.key} className="block">
                      <span className="text-[11px] text-slate-600 block mb-1">{field.label}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={String(v).startsWith("#") ? String(v) : "#000000"}
                          onChange={(e) => setProp(field.key, e.target.value)}
                          className="w-9 h-9 rounded border border-slate-200 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={String(v)}
                          onChange={(e) => setProp(field.key, e.target.value)}
                          className="flex-1 text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5"
                          data-testid={`input-variant-${field.key}`}
                        />
                      </div>
                    </label>
                  );
                }
                if (field.type === "select" && field.options) {
                  return (
                    <label key={field.key} className="block">
                      <span className="text-[11px] text-slate-600 block mb-1">{field.label}</span>
                      <select
                        value={String(v)}
                        onChange={(e) => setProp(field.key, e.target.value)}
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                        data-testid={`input-variant-${field.key}`}
                      >
                        {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                  );
                }
                return (
                  <label key={field.key} className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">{field.label}</span>
                    <input
                      type={field.type === "number" ? "number" : field.type === "url" ? "url" : "text"}
                      value={String(v)}
                      onChange={(e) => setProp(field.key, field.type === "number" ? Number(e.target.value) : e.target.value)}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                      data-testid={`input-variant-${field.key}`}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onClose} className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel-variant">{"Avbryt"}</button>
          <button
            onClick={handleCreate}
            disabled={!name || createM.isPending}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-40`}
            data-testid="btn-save-variant"
          >
            {"Lagre variant"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function BlokkBibliotek() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const blocksQ = useBlockDefinitions();
  const variantsQ = useBlockVariants();
  const updateBlockM = useUpdateBlockDefinition();
  const deleteVariantM = useDeleteBlockVariant();

  const [variantOf, setVariantOf] = useState<BlockDefinitionRow | null>(null);

  const blocks = blocksQ.data ?? [];
  const variants = variantsQ.data ?? [];

  const variantsByBase = useMemo(() => {
    const map = new Map<string, BlockVariantRow[]>();
    for (const v of variants) {
      const arr = map.get(v.baseBlockId) ?? [];
      arr.push(v);
      map.set(v.baseBlockId, arr);
    }
    return map;
  }, [variants]);

  async function toggleActive(b: BlockDefinitionRow) {
    try {
      await updateBlockM.mutateAsync({ id: b.id, body: { isActive: !b.isActive } });
      toast({ title: b.isActive ? "Blokk deaktivert" : "Blokk aktivert" });
    } catch (e) {
      toast({ title: "Klarte ikke endre", description: String(e), variant: "destructive" });
    }
  }

  async function handleDeleteVariant(v: BlockVariantRow) {
    if (!confirm(`Slette varianten "${v.name}"?`)) return;
    try {
      await deleteVariantM.mutateAsync(v.id);
      toast({ title: "Variant slettet" });
    } catch (e) {
      toast({ title: "Klarte ikke slette", description: String(e), variant: "destructive" });
    }
  }

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Blokker", "Bibliotek"]}
      pageTitle="Blokk-bibliotek"
      pageSubtitle="Alle blokk-typer som kan brukes i landings-byggeren — dataopprettet, ikke hardkodet"
      nav={innholdNav("blokker")}
      accent={accent}
    >
      <HubTabs activeId="blokker" tabs={INNHOLD_BLOKKER_HUB_TABS} ariaLabel="Blokker-faner" />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-blokker-heading">Blokk-bibliotek</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-blokker-sub">
          {blocksQ.isSuccess
            ? t("blokkBibliotek:blockslengthBlokkTyperVariantslengthEgendefinerte", { blockslength: blocks.length, variantslength: variants.length, blocksfilterbbisActi: blocks.filter((b) => b.isActive).length })
            : "Henter blokk-typer…"}
        </div>
      </div>

      <Card title="Alle blokk-typer" subtitle={"Klikk «Lag variant» for å opprette en kopi med justerte standardverdier"}>
        {blocksQ.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-blocks-loading">Henter…</div>}
        {blocksQ.isError && <div className="text-[12px] text-rose-600">Klarte ikke hente blokk-typer.</div>}
        {blocksQ.isSuccess && blocks.length === 0 && (
          <AdminEmptyState />
        )}
        {blocksQ.isSuccess && blocks.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Blokk</th>
                <th className="text-left py-2 font-medium">Kind / version</th>
                <th className="text-left py-2 font-medium">Felt</th>
                <th className="text-left py-2 font-medium">Varianter</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-right py-2 font-medium">Handling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {blocks.map((b) => {
                const vs = variantsByBase.get(b.id) ?? [];
                return (
                  <Fragment key={b.id}>
                    <tr className="hover:bg-slate-50" data-testid={`row-block-${b.kind}`}>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded bg-slate-100 grid place-items-center text-slate-600 text-[14px]">{b.icon}</div>
                          <div>
                            <div className="font-medium text-slate-800">{b.label}</div>
                            <div className="text-[10px] text-slate-500">{b.description}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 text-[12px] font-mono text-slate-600">{b.kind} · v{b.version}</td>
                      <td className="py-2.5 text-[12px] text-slate-600">{b.schema.length} felt</td>
                      <td className="py-2.5 text-[12px] text-slate-600">{vs.length}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <StatusPill tone={b.isActive ? "ok" : "neutral"}>
                            {b.isActive ? "Aktiv" : "Av"}
                          </StatusPill>
                          {b.isCore && <StatusPill tone="info">Core</StatusPill>}
                        </div>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                            onClick={() => toggleActive(b)}
                            data-testid={`btn-toggle-block-${b.kind}`}
                          >
                            {b.isActive ? "Deaktiver" : "Aktiver"}
                          </button>
                          <button
                            className={`text-[11px] ${accent.bg} text-white rounded px-2 py-1`}
                            onClick={() => setVariantOf(b)}
                            data-testid={`btn-create-variant-${b.kind}`}
                          >
                            + Lag variant
                          </button>
                        </div>
                      </td>
                    </tr>
                    {vs.map((v) => (
                      <tr key={`v-${v.id}`} className="bg-slate-50/40" data-testid={`row-variant-${v.id}`}>
                        <td className="py-2 pl-10 text-[12px] text-slate-700">↳ {v.name}</td>
                        <td className="py-2 text-[10px] font-mono text-slate-400">variant</td>
                        <td className="py-2 text-[12px] text-slate-500">
                          {v.description || <span className="italic">Ingen beskrivelse</span>}
                        </td>
                        <td className="py-2"></td>
                        <td className="py-2">
                          <StatusPill tone="neutral">Custom</StatusPill>
                        </td>
                        <td className="py-2 text-right">
                          <button
                            className="text-[11px] text-rose-600 hover:bg-rose-50 px-2 py-1 rounded"
                            onClick={() => handleDeleteVariant(v)}
                            data-testid={`btn-delete-variant-${v.id}`}
                          >
                            {"Slett"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {variantOf && (
        <VariantDialog
          base={variantOf}
          onClose={() => setVariantOf(null)}
          onCreated={() => { /* react-query refetcher i mutation */ }}
        />
      )}
    </NerveShell>
  );
}

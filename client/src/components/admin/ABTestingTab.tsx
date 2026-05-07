import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  FlaskConical,
  Play,
  Pause,
  Trophy,
  Plus,
  Trash2,
  BarChart3,
  ArrowLeft,
  Square,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { apiRequest } from "@/lib/queryClient";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

import { useTranslation } from "react-i18next";
interface AbTest {
  id: string;
  name: string;
  page: string;
  element: string;
  status: string;
  variants: string;
  trafficSplit: number | null;
  winnerVariant: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

interface VariantStats {
  variant: string;
  impressions: number;
  conversions: number;
  conversionRate: number;
}

interface VariantDef {
  id: string;
  name: string;
  content: string;
}

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  draft: { label: "Utkast", className: "bg-stone-100 text-stone-700" },
  running: { label: "Aktiv", className: "bg-stone-100 text-stone-700" },
  paused: { label: "Pauset", className: "bg-stone-100 text-stone-600" },
  completed: { label: t("aBTestingTab:fullfoert"), className: "bg-stone-200 text-stone-800" },
};

const PAGES = [
  { value: "/", label: "/" },
  { value: "/fordeler", label: "/fordeler" },
  { value: "/slik-fungerer-det", label: "/slik-fungerer-det" },
  { value: "/historier", label: "/historier" },
  { value: "/kundeservice", label: "/kundeservice" },
];

const ELEMENTS = [
  { value: "Overskrift", label: "Overskrift" },
  { value: "Undertittel", label: "Undertittel" },
  { value: "CTA-knapp", label: "CTA-knapp" },
  { value: "Beskrivelse", label: "Beskrivelse" },
  { value: "Hero-tekst", label: "Hero-tekst" },
];

function parseVariants(variants: string): VariantDef[] {
  try {
    return JSON.parse(variants);
  } catch {
    return [];
  }
}

interface ABTestingTabProps {
  onBack?: () => void;
}

export function ABTestingTab({ onBack }: ABTestingTabProps = {}) {
  const queryClient = useQueryClient();
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: "",
    page: "/",
    element: "Overskrift",
    variantA: "",
    variantB: "",
    trafficSplit: 50,
  });

  const { data: tests = [], isLoading } = useQuery<AbTest[]>({
    queryKey: ["/api/admin/ab-tests"],
  });

  const selectedTest = tests.find((t) => t.id === selectedTestId);

  const { data: statsData } = useQuery<{ variants: VariantStats[] }>({
    queryKey: ["/api/admin/ab-tests", selectedTestId, "stats"],
    enabled: !!selectedTestId,
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const variants = JSON.stringify([
        { id: "a", name: "Original", content: data.variantA },
        { id: "b", name: "Variant B", content: data.variantB },
      ]);
      await apiRequest("POST", "/api/admin/ab-tests", {
        name: data.name,
        page: data.page,
        element: data.element,
        variants,
        trafficSplit: data.trafficSplit,
        status: "draft",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ab-tests"] });
      setShowNewDialog(false);
      resetForm();
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await apiRequest("PUT", `/api/admin/ab-tests/${id}/status`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ab-tests"] });
    },
  });

  const winnerMutation = useMutation({
    mutationFn: async ({ id, variant }: { id: string; variant: string }) => {
      await apiRequest("PUT", `/api/admin/ab-tests/${id}/winner`, { winnerVariant: variant });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ab-tests"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/ab-tests/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ab-tests"] });
      if (selectedTestId) setSelectedTestId(null);
    },
  });

  function resetForm() {
    setFormData({
      name: "",
      page: "/",
      element: "Overskrift",
      variantA: "",
      variantB: "",
      trafficSplit: 50,
    });
  }

  if (selectedTest) {
    return (
      <TestDetailView
        test={selectedTest}
        stats={statsData?.variants || []}
        onBack={() => setSelectedTestId(null)}
        onSetStatus={(status) => statusMutation.mutate({ id: selectedTest.id, status })}
        onSelectWinner={(variant) => winnerMutation.mutate({ id: selectedTest.id, variant })}
        onDelete={() => deleteMutation.mutate(selectedTest.id)}
        isUpdating={statusMutation.isPending || winnerMutation.isPending}
      />
    );
  }

  return (
    <div data-testid="ab-testing-tab">
      {onBack && (
        <FullScreenHeader
          title="A/B-testing"
          icon={<FlaskConical size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2" data-testid="text-ab-testing-title">
            <FlaskConical className="w-6 h-6" style={{ color: "#D4AF37" }} />
            A/B-testing
          </h2>
          <p className="text-stone-500 mt-1" data-testid="text-ab-testing-subtitle">
            Test innholdsvarianter for bedre konvertering
          </p>
        </div>
        <Button
          data-testid="button-new-test"
          onClick={() => setShowNewDialog(true)}
          style={{ backgroundColor: "#D4AF37", borderColor: "#D4AF37" }}
          className="text-[#1C1C1C]"
        >
          <Plus className="w-4 h-4 mr-1" />
          Ny test
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-stone-500">Laster tester...</div>
      ) : tests.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center py-16"
          data-testid="text-no-tests"
        >
          <FlaskConical className="w-12 h-12 mx-auto text-stone-300 mb-4" />
          <p className="text-stone-500 text-lg">{t("aBTestingTab:ingenABTesterEnnaa")}</p>
          <p className="text-stone-500 mt-1">{t("aBTestingTab:opprettDinFoersteTestFor")}</p>
        </motion.div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence>
            {tests.map((test, index) => (
              <TestCard
                key={test.id}
                test={test}
                index={index}
                onClick={() => setSelectedTestId(test.id)}
                onSetStatus={(status) => statusMutation.mutate({ id: test.id, status })}
                onDelete={() => deleteMutation.mutate(test.id)}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      <Dialog open={showNewDialog} onOpenChange={setShowNewDialog}>
        <DialogContent className="max-w-lg" data-testid="dialog-new-test">
          <DialogHeader>
            <DialogTitle>{t("aBTestingTab:opprettNyAbTest")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate(formData);
            }}
            className="space-y-4"
          >
            <div>
              <label className="text-sm font-medium mb-1 block">Testnavn</label>
              <Input
                data-testid="input-test-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="F.eks. Hero overskrift test"
                required
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Side</label>
              <Select
                value={formData.page}
                onValueChange={(v) => setFormData({ ...formData, page: v })}
              >
                <SelectTrigger data-testid="select-page">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Element</label>
              <Select
                value={formData.element}
                onValueChange={(v) => setFormData({ ...formData, element: v })}
              >
                <SelectTrigger data-testid="select-element">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ELEMENTS.map((el) => (
                    <SelectItem key={el.value} value={el.value}>
                      {el.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Variant A (Original)</label>
              <Textarea
                data-testid="input-variant-a"
                value={formData.variantA}
                onChange={(e) => setFormData({ ...formData, variantA: e.target.value })}
                placeholder="Original innhold..."
                rows={3}
                required
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Variant B</label>
              <Textarea
                data-testid="input-variant-b"
                value={formData.variantB}
                onChange={(e) => setFormData({ ...formData, variantB: e.target.value })}
                placeholder="Alternativt innhold..."
                rows={3}
                required
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">
                Trafikkfordeling: A: {formData.trafficSplit}% / B: {100 - formData.trafficSplit}%
              </label>
              <Slider
                data-testid="slider-traffic-split"
                min={10}
                max={90}
                step={5}
                value={[formData.trafficSplit]}
                onValueChange={([v]) => setFormData({ ...formData, trafficSplit: v })}
                className="mt-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowNewDialog(false)}
                data-testid="button-cancel-test"
              >
                {t("aBTestingTab:avbryt")}
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                data-testid="button-create-test"
                style={{ backgroundColor: "#D4AF37", borderColor: "#D4AF37" }}
                className="text-[#1C1C1C]"
              >
                {createMutation.isPending ? "Oppretter..." : "Opprett test"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TestCard({
  test,
  index,
  onClick,
  onSetStatus,
  onDelete,
}: {
  test: AbTest;
  index: number;
  onClick: () => void;
  onSetStatus: (status: string) => void;
  onDelete: () => void;
}) {
  const variants = parseVariants(test.variants);
  const badge = STATUS_BADGES[test.status] || STATUS_BADGES.draft;

  const { data: statsData } = useQuery<{ variants: VariantStats[] }>({
    queryKey: ["/api/admin/ab-tests", test.id, "stats"],
    enabled: test.status === "running" || test.status === "completed",
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ delay: index * 0.05 }}
      className="bg-white border border-stone-200 p-4 cursor-pointer hover:bg-stone-50 transition-colors"
      onClick={onClick}
      data-testid={`card-test-${test.id}`}
    >
      <div className="flex items-start justify-between mb-2">
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-sm truncate" data-testid={`text-test-name-${test.id}`}>
            {test.name}
          </h3>
          <p className="text-xs text-stone-500 mt-0.5">
            {test.page} · {test.element}
          </p>
        </div>
        <span
          className={`text-xs px-2 py-0.5 font-medium ${badge.className}`}
          data-testid={`badge-status-${test.id}`}
        >
          {badge.label}
        </span>
      </div>

      {variants.length > 0 && (
        <div className="text-xs text-stone-500 mt-2 space-y-1">
          {variants.map((v) => {
            const stat = statsData?.variants?.find((s) => s.variant === v.id);
            return (
              <div key={v.id} className="flex justify-between">
                <span className="truncate mr-2">{v.name}</span>
                {stat ? (
                  <span className="text-stone-600 whitespace-nowrap">
                    {stat.impressions} vis. · {(stat.conversionRate * 100).toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-stone-300">—</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1 mt-3 pt-3 border-t" onClick={(e) => e.stopPropagation()}>
        {test.status === "draft" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onSetStatus("running")}
            data-testid={`button-start-${test.id}`}
          >
            <Play className="w-3 h-3 mr-1" />
            Start
          </Button>
        )}
        {test.status === "running" && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onSetStatus("paused")}
              data-testid={`button-pause-${test.id}`}
            >
              <Pause className="w-3 h-3 mr-1" />
              Pause
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onSetStatus("completed")}
              data-testid={`button-stop-${test.id}`}
            >
              <Square className="w-3 h-3 mr-1" />
              Stopp
            </Button>
          </>
        )}
        {test.status === "paused" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onSetStatus("running")}
            data-testid={`button-resume-${test.id}`}
          >
            <Play className="w-3 h-3 mr-1" />
            Fortsett
          </Button>
        )}
        <div className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          className="text-stone-500 hover:text-stone-600"
          onClick={() => onDelete()}
          data-testid={`button-delete-${test.id}`}
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
    </motion.div>
  );
}

function TestDetailView({
  test,
  stats,
  onBack,
  onSetStatus,
  onSelectWinner,
  onDelete,
  isUpdating,
}: {
  test: AbTest;
  stats: VariantStats[];
  onBack: () => void;
  onSetStatus: (status: string) => void;
  onSelectWinner: (variant: string) => void;
  onDelete: () => void;
  isUpdating: boolean;
}) {
  const variants = parseVariants(test.variants);
  const badge = STATUS_BADGES[test.status] || STATUS_BADGES.draft;
  const maxRate = Math.max(...stats.map((s) => s.conversionRate), 0.001);

  const timeline: { label: string; date: string | null }[] = [
    { label: "Opprettet", date: test.createdAt },
    { label: "Startet", date: test.startedAt },
    { label: "Avsluttet", date: test.endedAt },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      data-testid={`detail-test-${test.id}`}
    >
      <button
        onClick={onBack}
        className="flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800 mb-4"
        data-testid="button-back"
      >
        <ArrowLeft className="w-4 h-4" />
        {t("aBTestingTab:tilbakeTilOversikt")}
      </button>

      <div className="bg-white border border-stone-200 p-6">
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2" data-testid={`text-detail-name-${test.id}`}>
              <BarChart3 className="w-5 h-5" style={{ color: "#D4AF37" }} />
              {test.name}
            </h2>
            <p className="text-sm text-stone-500 mt-1">
              {test.page} · {test.element}
            </p>
          </div>
          <span className={`text-xs px-2 py-0.5 font-medium ${badge.className}`}>
            {badge.label}
          </span>
        </div>

        <div className="mb-6">
          <h3 className="text-sm font-semibold mb-3">Resultater</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-stats">
              <thead>
                <tr className="border-b text-left text-stone-500">
                  <th className="pb-2 font-medium">Variant</th>
                  <th className="pb-2 font-medium text-right">Visninger</th>
                  <th className="pb-2 font-medium text-right">Konverteringer</th>
                  <th className="pb-2 font-medium text-right">Rate</th>
                </tr>
              </thead>
              <tbody>
                {stats.length > 0 ? (
                  stats.map((s) => {
                    const isWinner = test.winnerVariant === s.variant;
                    const variantDef = variants.find((v) => v.id === s.variant);
                    return (
                      <tr
                        key={s.variant}
                        className={`border-b last:border-0 ${isWinner ? "bg-stone-50" : ""}`}
                        data-testid={`row-stat-${s.variant}`}
                      >
                        <td className="py-2 flex items-center gap-1">
                          {isWinner && <Trophy className="w-3 h-3" style={{ color: "#D4AF37" }} />}
                          {variantDef?.name || s.variant}
                        </td>
                        <td className="py-2 text-right">{s.impressions}</td>
                        <td className="py-2 text-right">{s.conversions}</td>
                        <td className="py-2 text-right font-medium">
                          {(s.conversionRate * 100).toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-stone-500">
                      {t("aBTestingTab:ingenDataEnnaa")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {stats.length > 0 && (
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-3">Konverteringsrate</h3>
            <div className="space-y-2">
              {stats.map((s) => {
                const variantDef = variants.find((v) => v.id === s.variant);
                const widthPct = maxRate > 0 ? (s.conversionRate / maxRate) * 100 : 0;
                const isWinner = test.winnerVariant === s.variant;
                return (
                  <div key={s.variant} className="flex items-center gap-3" data-testid={`bar-rate-${s.variant}`}>
                    <span className="text-xs w-20 text-right text-stone-600">
                      {variantDef?.name || s.variant}
                    </span>
                    <div className="flex-1 h-6 bg-stone-100 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${widthPct}%` }}
                        transition={{ duration: 0.6, ease: "easeOut" }}
                        className="h-full"
                        style={{
                          backgroundColor: isWinner ? "#D4AF37" : s.variant === "a" ? "#78716c" : "#a8a29e",
                        }}
                      />
                    </div>
                    <span className="text-xs w-14 text-stone-700 font-medium">
                      {(s.conversionRate * 100).toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 mb-6">
          {test.status === "draft" && (
            <Button
              size="sm"
              onClick={() => onSetStatus("running")}
              disabled={isUpdating}
              data-testid="button-detail-start"
              style={{ backgroundColor: "#D4AF37", borderColor: "#D4AF37" }}
              className="text-[#1C1C1C]"
            >
              <Play className="w-3 h-3 mr-1" />
              Start test
            </Button>
          )}
          {test.status === "running" && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onSetStatus("paused")}
                disabled={isUpdating}
                data-testid="button-detail-pause"
              >
                <Pause className="w-3 h-3 mr-1" />
                Pause
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onSetStatus("completed")}
                disabled={isUpdating}
                data-testid="button-detail-stop"
              >
                <Square className="w-3 h-3 mr-1" />
                Stopp
              </Button>
            </>
          )}
          {test.status === "paused" && (
            <Button
              size="sm"
              onClick={() => onSetStatus("running")}
              disabled={isUpdating}
              data-testid="button-detail-resume"
              style={{ backgroundColor: "#D4AF37", borderColor: "#D4AF37" }}
              className="text-[#1C1C1C]"
            >
              <Play className="w-3 h-3 mr-1" />
              Fortsett
            </Button>
          )}
          {(test.status === "running" || test.status === "paused" || test.status === "completed") &&
            !test.winnerVariant && (
              <div className="flex gap-1 ml-2">
                {variants.map((v) => (
                  <Button
                    key={v.id}
                    size="sm"
                    variant="outline"
                    onClick={() => onSelectWinner(v.id)}
                    disabled={isUpdating}
                    data-testid={`button-winner-${v.id}`}
                  >
                    <Trophy className="w-3 h-3 mr-1" style={{ color: "#D4AF37" }} />
                    Velg {v.name}
                  </Button>
                ))}
              </div>
            )}
          <div className="flex-1" />
          <Button
            size="sm"
            variant="ghost"
            className="text-stone-500 hover:text-stone-600"
            onClick={onDelete}
            data-testid="button-detail-delete"
          >
            <Trash2 className="w-3 h-3 mr-1" />
            {t("aBTestingTab:slett")}
          </Button>
        </div>

        <div className="border-t pt-4">
          <h3 className="text-sm font-semibold mb-3">Statushistorikk</h3>
          <div className="flex items-start gap-4" data-testid="timeline-status">
            {timeline.map((item, i) => (
              <div key={item.label} className="flex items-center gap-2">
                <div
                  className={`w-2 h-2 rounded-full ${item.date ? "bg-[#D4AF37]" : "bg-stone-300"}`}
                />
                <div className="text-xs">
                  <p className="font-medium text-stone-700">{item.label}</p>
                  <p className="text-stone-500">
                    {item.date
                      ? new Date(item.date).toLocaleDateString("nb-NO", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </p>
                </div>
                {i < timeline.length - 1 && (
                  <div className="w-8 h-px bg-stone-200 mx-1" />
                )}
              </div>
            ))}
          </div>
        </div>

        {test.winnerVariant && (
          <div
            className="mt-4 p-3 border flex items-center gap-2"
            style={{ backgroundColor: "#FDF6E3", borderColor: "#D4AF37" }}
            data-testid="text-winner-banner"
          >
            <Trophy className="w-4 h-4" style={{ color: "#D4AF37" }} />
            <span className="text-sm font-medium">
              Vinner: {variants.find((v) => v.id === test.winnerVariant)?.name || test.winnerVariant}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
}

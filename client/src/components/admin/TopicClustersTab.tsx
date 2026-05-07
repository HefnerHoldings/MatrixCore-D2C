import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Network, Plus, Pencil, Trash2, Sparkles, ExternalLink, Search } from "lucide-react";

import { useTranslation } from "react-i18next";
interface TopicClusterListItem {
  id: string;
  name: string;
  primaryKeyword: string;
  description: string | null;
  pillarArticleId: string | null;
  pillarTitle: string | null;
  pillarSlug: string | null;
  spokeCount: number;
  totalViews: number;
  statusMix: Record<string, number>;
  updatedAt: string;
}

interface TopicClusterDetail extends TopicClusterListItem {
  pillar: { id: string; title: string; slug: string; status: string; views: number } | null;
  spokes: Array<{ id: string; title: string; slug: string; status: string; views: number; clusterRole: string | null }>;
}

interface ArticleLite {
  id: string;
  title: string;
  slug: string;
  status: string | null;
  clusterRole?: string | null;
  pillarArticleId?: string | null;
}

interface GapSuggestion {
  title: string;
  primaryKeyword: string;
  intent: string;
  reason: string;
}

const emptyForm = { name: "", primaryKeyword: "", description: "", pillarArticleId: "" as string | "" };

export function TopicClustersTab() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<TopicClusterListItem | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gapOpenId, setGapOpenId] = useState<string | null>(null);
  const [articleSearch, setArticleSearch] = useState("");

  const { data: clusters = [], isLoading } = useQuery<TopicClusterListItem[]>({
    queryKey: ["/api/admin/topic-clusters"],
  });

  const { data: detail } = useQuery<TopicClusterDetail>({
    queryKey: ["/api/admin/topic-clusters", selectedId],
    enabled: !!selectedId,
    queryFn: async () => {
      const res = await fetch(`/api/admin/topic-clusters/${selectedId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Kunne ikke hente cluster");
      return res.json();
    },
  });

  const { data: allArticles = [] } = useQuery<ArticleLite[]>({
    queryKey: ["/api/admin/articles", { lite: "clusters" }],
    queryFn: async () => {
      const res = await fetch(`/api/admin/articles`, { credentials: "include" });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : (data.articles || []);
    },
  });

  const createMut = useMutation({
    mutationFn: async (payload: typeof emptyForm) => {
      const res = await apiRequest("POST", "/api/admin/topic-clusters", {
        name: payload.name,
        primaryKeyword: payload.primaryKeyword,
        description: payload.description || null,
        pillarArticleId: payload.pillarArticleId || null,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
      toast({ title: "Cluster opprettet" });
      setShowForm(false);
      setForm(emptyForm);
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const updateMut = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: typeof emptyForm }) => {
      const res = await apiRequest("PATCH", `/api/admin/topic-clusters/${id}`, {
        name: payload.name,
        primaryKeyword: payload.primaryKeyword,
        description: payload.description || null,
        pillarArticleId: payload.pillarArticleId || null,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
      if (selectedId) qc.invalidateQueries({ queryKey: ["/api/admin/topic-clusters", selectedId] });
      toast({ title: "Cluster oppdatert" });
      setEditing(null);
      setShowForm(false);
      setForm(emptyForm);
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/topic-clusters/${id}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/articles"] });
      toast({ title: "Cluster slettet" });
      if (selectedId) setSelectedId(null);
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const gapMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/topic-clusters/${id}/gap-analysis`, {});
      return res.json() as Promise<{ suggestions: GapSuggestion[] }>;
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const filteredArticleOptions = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    return allArticles
      .filter(a => !q || a.title.toLowerCase().includes(q))
      .slice(0, 200);
  }, [allArticles, articleSearch]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (c: TopicClusterListItem) => {
    setEditing(c);
    setForm({
      name: c.name,
      primaryKeyword: c.primaryKeyword,
      description: c.description || "",
      pillarArticleId: c.pillarArticleId || "",
    });
    setShowForm(true);
  };

  const submitForm = () => {
    if (!form.name || !form.primaryKeyword) {
      toast({ title: "Mangler felt", description: t("topicClustersTab:navnOgPrimaertSoekeordEr"), variant: "destructive" });
      return;
    }
    if (editing) {
      updateMut.mutate({ id: editing.id, payload: form });
    } else {
      createMut.mutate(form);
    }
  };

  return (
    <div className="space-y-6 p-4" data-testid="panel-topic-clusters">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2"><Network className="h-6 w-6" /> Topic Clusters</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Strukturer innholdet i pillar/spoke-clustere for sterkere SEO og konsekvent intern lenking.
          </p>
        </div>
        <Button onClick={openCreate} data-testid="button-new-cluster">
          <Plus className="h-4 w-4 mr-2" /> Nytt cluster
        </Button>
      </div>

      {isLoading && <div className="text-muted-foreground">Laster clustere…</div>}

      {!isLoading && clusters.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            <Network className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p>{t("topicClustersTab:ingenTopicClustereEnnaaLag")}</p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {clusters.map(c => (
          <Card
            key={c.id}
            className={`cursor-pointer transition ${selectedId === c.id ? "ring-2 ring-primary" : "hover:bg-accent/30"}`}
            onClick={() => setSelectedId(c.id)}
            data-testid={`card-cluster-${c.id}`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="text-base truncate" data-testid={`text-cluster-name-${c.id}`}>{c.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">{t("topicClustersTab:soekeord")} <span className="font-medium">{c.primaryKeyword}</span></p>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); openEdit(c); }} data-testid={`button-edit-cluster-${c.id}`}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm( t("topicClustersTab:sletteCnameSpokeArtiklerBeholdes", { cname: c.name }))) deleteMut.mutate(c.id);
                    }}
                    data-testid={`button-delete-cluster-${c.id}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-0 space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Badge variant={c.pillarTitle ? "default" : "outline"}>
                  {c.pillarTitle ? `Pillar: ${c.pillarTitle}` : "Ingen pillar"}
                </Badge>
                <Badge variant="secondary" data-testid={`badge-spoke-count-${c.id}`}>{c.spokeCount} spokes</Badge>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span>👁 {c.totalViews.toLocaleString("no-NO")} visninger</span>
                {Object.entries(c.statusMix).slice(0, 3).map(([k, v]) => (
                  <span key={k}>{k}: {v}</span>
                ))}
              </div>
              <div className="flex gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(e) => { e.stopPropagation(); setGapOpenId(c.id); gapMut.mutate(c.id); }}
                  data-testid={`button-gap-analysis-${c.id}`}
                >
                  <Sparkles className="h-3 w-3 mr-1" /> Gap-analyse
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {detail && (
        <Card data-testid="card-cluster-detail">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>{detail.name}</span>
              <Button variant="ghost" size="sm" onClick={() => setSelectedId(null)} data-testid="button-close-detail">Lukk</Button>
            </CardTitle>
            {detail.description && <p className="text-sm text-muted-foreground">{detail.description}</p>}
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center gap-6">
              {detail.pillar ? (
                <div className="rounded-lg border-2 border-primary p-4 bg-primary/5 text-center w-full md:w-2/3">
                  <Badge className="mb-2">PILLAR</Badge>
                  <h3 className="font-bold text-lg">{detail.pillar.title}</h3>
                  <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground mt-2">
                    <span>Status: {detail.pillar.status}</span>
                    <span>👁 {detail.pillar.views.toLocaleString("no-NO")}</span>
                    <a href={`/blogg/${detail.pillar.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                      Vis <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed p-4 text-center text-muted-foreground w-full md:w-2/3">
                  {t("topicClustersTab:ingenPillarValgtRedigerClusteret")}
                </div>
              )}

              {detail.spokes.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
                  {detail.spokes.map(s => (
                    <div key={s.id} className="rounded border p-3 text-sm bg-card" data-testid={`row-spoke-${s.id}`}>
                      <Badge variant="outline" className="mb-1">SPOKE</Badge>
                      <div className="font-medium line-clamp-2">{s.title}</div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                        <span>{s.status}</span>
                        <span>👁 {s.views.toLocaleString("no-NO")}</span>
                        <a href={`/blogg/${s.slug}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 hover:underline">
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detail.spokes.length === 0 && detail.pillar && (
                <div className="text-sm text-muted-foreground">
                  {t("topicClustersTab:ingenSpokesEnnaaKnyttArtikler")}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={showForm} onOpenChange={(o) => { if (!o) { setShowForm(false); setEditing(null); } }}>
        <DialogContent className="max-w-lg" data-testid="dialog-cluster-form">
          <DialogHeader>
            <DialogTitle>{editing ? t("topicClustersTab:redigerCluster") : "Nytt topic cluster"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Navn</Label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="input-cluster-name" />
            </div>
            <div>
              <Label>{t("topicClustersTab:primaertSoekeord")}</Label>
              <Input value={form.primaryKeyword} onChange={e => setForm({ ...form, primaryKeyword: e.target.value })} data-testid="input-cluster-keyword" />
            </div>
            <div>
              <Label>Beskrivelse</Label>
              <Textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={3} data-testid="input-cluster-description" />
            </div>
            <div>
              <Label>Pillar-artikkel</Label>
              <div className="relative mb-2">
                <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={t("topicClustersTab:soekEtterArtikkel")}
                  value={articleSearch}
                  onChange={e => setArticleSearch(e.target.value)}
                  className="pl-7 h-8"
                  data-testid="input-search-pillar"
                />
              </div>
              <Select value={form.pillarArticleId || "__none__"} onValueChange={v => setForm({ ...form, pillarArticleId: v === "__none__" ? "" : v })}>
                <SelectTrigger data-testid="select-pillar-article">
                  <SelectValue placeholder={t("topicClustersTab:velgPillarArtikkelValgfritt")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Ingen pillar enda</SelectItem>
                  {filteredArticleOptions.map(a => (
                    <SelectItem key={a.id} value={a.id}>{a.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowForm(false); setEditing(null); }}>{t("topicClustersTab:avbryt")}<//Button>
            <Button onClick={submitForm} disabled={createMut.isPending || updateMut.isPending} data-testid="button-save-cluster">
              {editing ? t("topicClustersTab:lagre") : "Opprett"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!gapOpenId} onOpenChange={(o) => { if (!o) setGapOpenId(null); }}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto" data-testid="dialog-gap-analysis">
          <DialogHeader>
            <DialogTitle>Gap-analyse</DialogTitle>
          </DialogHeader>
          {gapMut.isPending && <div className="text-muted-foreground py-8 text-center">AI analyserer hull i clusteret…</div>}
          {gapMut.data && (
            <div className="space-y-3">
              {gapMut.data.suggestions.length === 0 && (
                <div className="text-muted-foreground">Ingen forslag returnert.</div>
              )}
              {gapMut.data.suggestions.map((s, i) => (
                <div key={i} className="rounded border p-3" data-testid={`row-gap-suggestion-${i}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium">{s.title}</div>
                    <Badge variant="outline">{s.intent}</Badge>
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">{t("topicClustersTab:soekeord")}: {s.primaryKeyword}</div>
                  <div className="text-xs text-muted-foreground mt-1">{s.reason}</div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setGapOpenId(null)}>Lukk</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

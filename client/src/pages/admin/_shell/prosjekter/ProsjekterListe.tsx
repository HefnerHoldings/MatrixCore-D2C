// Task #2965 — Prosjekter-liste + ny-prosjekt-modal.
//
// MVP: tabell over prosjekter brukeren har tilgang til + en enkel modal
// for å lage et nytt tomt prosjekt. Detalj-side er en stub (kommer i
// neste task). Multi-view-renderere er ute av scope.
import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  color: string | null;
  ownerUserId: string;
  createdAt: string;
};

const accent = ACCENTS.amber;
const QUERY_KEY = ["/api/admin/projects"] as const;

export default function ProsjekterListe() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const projectsQ = useQuery<{ projects: ProjectRow[] }>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/projects");
      return res.json();
    },
    staleTime: 10_000,
  });

  const createMut = useMutation({
    mutationFn: async (body: { name: string; description: string | null }) => {
      const res = await apiRequest("POST", "/api/admin/projects", body);
      return res.json() as Promise<{ project: ProjectRow }>;
    },
    onSuccess: ({ project }) => {
      qc.invalidateQueries({ queryKey: QUERY_KEY });
      setOpen(false);
      setName("");
      setDescription("");
      setLocation(`/admin/prosjekter/detalj?p=${encodeURIComponent(project.id)}`);
    },
    onError: (err: Error) =>
      toast({ title: "Kunne ikke opprette prosjekt", description: err.message, variant: "destructive" }),
  });

  const projects = projectsQ.data?.projects ?? [];

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter"]}
      pageTitle="Prosjekter"
      pageSubtitle="Team-arbeid og initiativ — du ser dine egne og prosjekter du er medlem av"
      nav={prosjekterNav({ id: "start" })}
      accent={accent}
      headerActions={
        <Button onClick={() => setOpen(true)} data-testid="button-new-project">
          Nytt prosjekt
        </Button>
      }
    >
      <div className="space-y-4" data-testid="page-prosjekter">
        {projectsQ.isLoading && (
          <p className="text-sm text-slate-500" data-testid="status-loading">Laster prosjekter…</p>
        )}
        {projectsQ.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste: {(projectsQ.error as Error).message}
          </p>
        )}
        {!projectsQ.isLoading && projects.length === 0 && (
          <Card className="p-8 text-center" data-testid="empty-projects">
            <h2 className="text-lg font-semibold text-slate-700">Ingen prosjekter enda</h2>
            <p className="mt-1 text-sm text-slate-500">
              Start et prosjekt for å samle relaterte oppgaver, medlemmer og dokumenter.
            </p>
            <Button className="mt-4" onClick={() => setOpen(true)} data-testid="button-new-project-empty">
              Opprett ditt første prosjekt
            </Button>
          </Card>
        )}
        {projects.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <Card
                key={p.id}
                className="cursor-pointer p-4 transition hover:border-amber-400"
                onClick={() => setLocation(`/admin/prosjekter/detalj?p=${encodeURIComponent(p.id)}`)}
                data-testid={`card-project-${p.id}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800" data-testid={`text-project-name-${p.id}`}>
                      {p.name}
                    </h3>
                    {p.description && (
                      <p className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</p>
                    )}
                  </div>
                  <Badge variant="secondary" className="text-[10px]" data-testid={`status-project-${p.id}`}>
                    {p.status}
                  </Badge>
                </div>
                <p className="mt-3 text-[11px] text-slate-400">
                  Opprettet {new Date(p.createdAt).toLocaleDateString("nb-NO")}
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="dialog-new-project">
          <DialogHeader>
            <DialogTitle>Nytt prosjekt</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-600">Navn</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="F.eks. «Q3 lanseringsplan»"
                autoFocus
                data-testid="input-new-project-name"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Beskrivelse (valgfri)</label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                data-testid="input-new-project-description"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} data-testid="button-cancel-new-project">
              Avbryt
            </Button>
            <Button
              onClick={() =>
                createMut.mutate({
                  name: name.trim(),
                  description: description.trim() || null,
                })
              }
              disabled={!name.trim() || createMut.isPending}
              data-testid="button-create-new-project"
            >
              {createMut.isPending ? "Oppretter…" : "Opprett"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </NerveShell>
  );
}

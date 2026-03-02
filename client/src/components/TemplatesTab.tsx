import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { sanitizeHtml } from "@/lib/sanitize";
import { FileStack, Plus, Edit, Trash2, Copy, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

interface ArticleTemplate {
  id: string;
  name: string;
  description: string | null;
  content: string;
  categoryId: string | null;
  isDefault: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export function TemplatesTab() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ArticleTemplate | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<ArticleTemplate | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: templates = [] } = useQuery<ArticleTemplate[]>({
    queryKey: ["/api/templates"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: { name: string; description: string; content: string }) => {
      const response = await apiRequest("POST", "/api/templates", data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      toast({ title: "Mal opprettet" });
      resetForm();
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<ArticleTemplate> }) => {
      const response = await apiRequest("PUT", `/api/templates/${id}`, data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      toast({ title: "Mal oppdatert" });
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/templates/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      toast({ title: "Mal slettet" });
    },
  });

  const resetForm = () => {
    setName("");
    setDescription("");
    setContent("");
    setEditingTemplate(null);
    setIsDialogOpen(false);
  };

  const openEditDialog = (template: ArticleTemplate) => {
    setEditingTemplate(template);
    setName(template.name);
    setDescription(template.description || "");
    setContent(template.content);
    setIsDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!name || !content) {
      toast({ title: "Feil", description: "Navn og innhold er påkrevd", variant: "destructive" });
      return;
    }

    if (editingTemplate) {
      updateMutation.mutate({ id: editingTemplate.id, data: { name, description, content } });
    } else {
      createMutation.mutate({ name, description, content });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Kopiert til utklippstavlen" });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Artikkelmaler</h2>
        <Dialog open={isDialogOpen} onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) resetForm();
        }}>
          <DialogTrigger asChild>
            <Button
              className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white"
              data-testid="button-create-template"
            >
              <Plus className="h-4 w-4 mr-2" />
              Ny mal
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingTemplate ? "Rediger mal" : "Opprett ny mal"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="template-name">Navn</Label>
                <Input
                  id="template-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="F.eks. Standard blogginnlegg"
                  data-testid="input-template-name"
                />
              </div>
              <div>
                <Label htmlFor="template-description">Beskrivelse (valgfritt)</Label>
                <Input
                  id="template-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Kort beskrivelse av malen"
                  data-testid="input-template-description"
                />
              </div>
              <div>
                <Label htmlFor="template-content">Innhold (HTML)</Label>
                <Textarea
                  id="template-content"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="<h2>Introduksjon</h2><p>...</p>"
                  rows={15}
                  className="font-mono text-sm"
                  data-testid="input-template-content"
                />
                <p className="text-xs text-stone-500 mt-1">
                  Bruk HTML-formatering. Du kan inkludere plassholdere som [TITTEL], [DATO], osv.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={resetForm}>
                  Avbryt
                </Button>
                <Button
                  onClick={handleSubmit}
                  className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  data-testid="button-save-template"
                >
                  {editingTemplate ? "Lagre endringer" : "Opprett mal"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="bg-white border border-stone-200 p-6">
        <div className="flex items-center gap-3 mb-6">
          <FileStack className="h-5 w-5 text-stone-500" />
          <h3 className="font-medium text-[#1C1C1C]">Dine maler</h3>
        </div>

        {templates.length === 0 ? (
          <div className="text-center py-12 text-stone-500">
            <FileStack className="h-12 w-12 mx-auto mb-4 text-stone-500" />
            <p>Ingen maler opprettet ennå</p>
            <p className="text-sm">Opprett maler for å gjøre innholdsproduksjonen raskere</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {templates.map((template) => (
              <div
                key={template.id}
                className="border border-stone-200 rounded-lg p-4 hover:border-stone-300 transition-colors"
                data-testid={`template-card-${template.id}`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-medium text-[#1C1C1C]">{template.name}</h4>
                      {template.isDefault && (
                        <Badge className="bg-stone-100 text-stone-800">Standard</Badge>
                      )}
                    </div>
                    {template.description && (
                      <p className="text-sm text-stone-600 mt-1">{template.description}</p>
                    )}
                    <p className="text-xs text-stone-500 mt-2">
                      Brukt {template.usageCount} ganger
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPreviewTemplate(template)}
                      data-testid={`button-preview-template-${template.id}`}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => copyToClipboard(template.content)}
                      data-testid={`button-copy-template-${template.id}`}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditDialog(template)}
                      data-testid={`button-edit-template-${template.id}`}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          data-testid={`button-delete-template-${template.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Slett mal?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Er du sikker på at du vil slette "{template.name}"? Denne handlingen kan ikke angres.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Avbryt</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => deleteMutation.mutate(template.id)}
                            className="bg-red-600 hover:bg-red-700"
                          >
                            Slett
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog open={!!previewTemplate} onOpenChange={() => setPreviewTemplate(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Forhåndsvisning: {previewTemplate?.name}</DialogTitle>
          </DialogHeader>
          <div
            className="prose prose-stone max-w-none"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(previewTemplate?.content || "") }}
          />
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  Mail, Users, Download, Trash2, Search, UserMinus,
  FileSpreadsheet, FileText, Code, Copy, Check, X, ChevronDown
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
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

interface NewsletterSubscriber {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  source: string | null;
  status: string;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  createdAt: string;
}

interface NewsletterStats {
  total: number;
  active: number;
  unsubscribed: number;
}

type ExportFormat = "csv" | "xlsx" | "text" | "json" | "copy";

export function NewsletterTab() {
  const [searchTerm, setSearchTerm] = useState("");
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [exportStatus, setExportStatus] = useState<"active" | "all">("active");
  const [copied, setCopied] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: subscribers = [] } = useQuery<NewsletterSubscriber[]>({
    queryKey: ["/api/newsletter/subscribers"],
  });

  const { data: stats } = useQuery<NewsletterStats>({
    queryKey: ["/api/newsletter/stats"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/newsletter/subscribers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/newsletter/subscribers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/newsletter/stats"] });
      toast({ title: "Abonnent slettet" });
    },
  });

  const filteredSubscribers = subscribers.filter(s =>
    s.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (s.name && s.name.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (s.firstName && s.firstName.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (s.lastName && s.lastName.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const handleExport = (format: ExportFormat) => {
    if (format === "copy") {
      handleCopyToClipboard();
      return;
    }
    window.open(`/api/newsletter/export?format=${format}&status=${exportStatus}`, "_blank");
    toast({ title: `Eksporterer som ${format.toUpperCase()}...` });
  };

  const handleCopyToClipboard = async () => {
    try {
      const res = await fetch(`/api/newsletter/export?format=text&status=${exportStatus}`);
      if (!res.ok) throw new Error("Eksport feilet");
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      const lineCount = text.split("\n").length - 1;
      setCopied(true);
      toast({ title: `${lineCount} abonnenter kopiert til utklippstavlen` });
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast({ title: "Kunne ikke kopiere", description: "Prøv en annen eksportmetode", variant: "destructive" });
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active":
        return <Badge className="bg-green-100 text-green-800">Aktiv</Badge>;
      case "unsubscribed":
        return <Badge className="bg-red-100 text-red-800">Avmeldt</Badge>;
      case "bounced":
        return <Badge className="bg-yellow-100 text-yellow-800">Bounced</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  };

  const getSourceLabel = (source: string | null) => {
    switch (source) {
      case "website": return "Nettside";
      case "checkout": return "Kassen";
      case "popup": return "Popup";
      case "footer": return "Bunntekst";
      default: return source || "Ukjent";
    }
  };

  const exportOptions: { format: ExportFormat; label: string; desc: string; icon: React.ReactNode }[] = [
    { format: "csv", label: "CSV", desc: "Kommaseparert fil — fungerer overalt", icon: <FileText className="h-4 w-4" /> },
    { format: "xlsx", label: "Excel", desc: "Microsoft Excel-format (.xlsx)", icon: <FileSpreadsheet className="h-4 w-4" /> },
    { format: "text", label: "Tekst", desc: "Tabulatordelt tekstfil (.txt)", icon: <FileText className="h-4 w-4" /> },
    { format: "json", label: "API / JSON", desc: "Strukturert JSON for systemer", icon: <Code className="h-4 w-4" /> },
    { format: "copy", label: "Kopier til utklippstavle", desc: "Lim rett inn i regneark eller e-post", icon: copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" /> },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Nyhetsbrev</h2>
        <div className="relative">
          <Button
            onClick={() => setShowExportPanel(!showExportPanel)}
            className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white"
            data-testid="button-export-subscribers"
          >
            <Download className="h-4 w-4 mr-2" />
            Eksporter
            <ChevronDown className={`h-4 w-4 ml-1 transition-transform ${showExportPanel ? "rotate-180" : ""}`} />
          </Button>

          <AnimatePresence>
            {showExportPanel && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 top-full mt-2 w-80 bg-white border border-stone-200 z-50"
                data-testid="panel-export-options"
              >
                <div className="p-3 border-b border-stone-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-[#1C1C1C]">Eksporter abonnenter</span>
                    <button
                      onClick={() => setShowExportPanel(false)}
                      className="text-stone-400 hover:text-stone-600"
                      data-testid="button-close-export"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setExportStatus("active")}
                      className={`px-3 py-1 text-xs transition-colors ${
                        exportStatus === "active"
                          ? "bg-[#D4AF37] text-black font-medium"
                          : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                      }`}
                      data-testid="button-export-active-only"
                    >
                      Kun aktive ({stats?.active || 0})
                    </button>
                    <button
                      onClick={() => setExportStatus("all")}
                      className={`px-3 py-1 text-xs transition-colors ${
                        exportStatus === "all"
                          ? "bg-[#D4AF37] text-black font-medium"
                          : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                      }`}
                      data-testid="button-export-all"
                    >
                      Alle ({stats?.total || 0})
                    </button>
                  </div>
                </div>
                <div className="p-1">
                  {exportOptions.map((opt) => (
                    <button
                      key={opt.format}
                      onClick={() => handleExport(opt.format)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-stone-50 transition-colors group"
                      data-testid={`button-export-${opt.format}`}
                    >
                      <div className="p-1.5 bg-stone-100 text-stone-600 group-hover:bg-[#D4AF37]/10 group-hover:text-[#D4AF37] transition-colors">
                        {opt.icon}
                      </div>
                      <div>
                        <div className="text-sm font-medium text-[#1C1C1C]">{opt.label}</div>
                        <div className="text-xs text-stone-500">{opt.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-stone-100">
              <Users className="h-5 w-5 text-stone-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Totalt</p>
              <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-total-subscribers">{stats?.total || 0}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-stone-100">
              <Mail className="h-5 w-5 text-stone-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Aktive</p>
              <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-active-subscribers">{stats?.active || 0}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-stone-100">
              <UserMinus className="h-5 w-5 text-stone-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Avmeldt</p>
              <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-unsubscribed">{stats?.unsubscribed || 0}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-6">
        <div className="flex items-center gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500" />
            <Input
              placeholder="Søk i abonnenter..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
              data-testid="input-search-subscribers"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full" data-testid="table-subscribers">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 px-4 text-sm font-medium text-stone-500">E-post</th>
                <th className="text-left py-3 px-4 text-sm font-medium text-stone-500">Navn</th>
                <th className="text-left py-3 px-4 text-sm font-medium text-stone-500">Kilde</th>
                <th className="text-left py-3 px-4 text-sm font-medium text-stone-500">Status</th>
                <th className="text-left py-3 px-4 text-sm font-medium text-stone-500">Registrert</th>
                <th className="text-right py-3 px-4 text-sm font-medium text-stone-500">Handling</th>
              </tr>
            </thead>
            <tbody>
              {filteredSubscribers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-stone-500">
                    {searchTerm ? "Ingen abonnenter funnet" : "Ingen abonnenter ennå"}
                  </td>
                </tr>
              ) : (
                filteredSubscribers.map((subscriber) => (
                  <tr key={subscriber.id} className="border-b border-stone-100 hover:bg-stone-50">
                    <td className="py-3 px-4 text-sm text-[#1C1C1C]">{subscriber.email}</td>
                    <td className="py-3 px-4 text-sm text-stone-600">
                      {[subscriber.firstName, subscriber.lastName].filter(Boolean).join(" ") || subscriber.name || "-"}
                    </td>
                    <td className="py-3 px-4 text-sm text-stone-600">{getSourceLabel(subscriber.source)}</td>
                    <td className="py-3 px-4">{getStatusBadge(subscriber.status)}</td>
                    <td className="py-3 px-4 text-sm text-stone-600">
                      {new Date(subscriber.createdAt).toLocaleDateString("nb-NO")}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            data-testid={`button-delete-subscriber-${subscriber.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Slett abonnent?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Er du sikker på at du vil slette {subscriber.email}? Denne handlingen kan ikke angres.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Avbryt</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => deleteMutation.mutate(subscriber.id)}
                              className="bg-red-600 hover:bg-red-700"
                            >
                              Slett
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Mail, Users, Download, Trash2, Search, UserMinus } from "lucide-react";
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

export function NewsletterTab() {
  const [searchTerm, setSearchTerm] = useState("");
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
    (s.name && s.name.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const handleExport = () => {
    window.open("/api/newsletter/export", "_blank");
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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Nyhetsbrev</h2>
        <Button
          onClick={handleExport}
          className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white"
          data-testid="button-export-subscribers"
        >
          <Download className="h-4 w-4 mr-2" />
          Eksporter CSV
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-100 rounded-lg">
              <Users className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Totalt</p>
              <p className="text-2xl font-bold text-[#1C1C1C]">{stats?.total || 0}</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-green-100 rounded-lg">
              <Mail className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Aktive</p>
              <p className="text-2xl font-bold text-[#1C1C1C]">{stats?.active || 0}</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-red-100 rounded-lg">
              <UserMinus className="h-5 w-5 text-red-600" />
            </div>
            <div>
              <p className="text-sm text-stone-500">Avmeldt</p>
              <p className="text-2xl font-bold text-[#1C1C1C]">{stats?.unsubscribed || 0}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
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
                    <td className="py-3 px-4 text-sm text-stone-600">{subscriber.name || "-"}</td>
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

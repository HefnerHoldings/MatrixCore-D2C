import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ShoppingBag, Globe, RefreshCcw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ExternalChannel } from "@db/schema";

export function MarketplaceHub() {
  const { toast } = useToast();

  const { data: channels = [], isLoading } = useQuery<ExternalChannel[]>({
    queryKey: ["/api/admin/external-channels"],
  });

  const syncMutation = useMutation({
    mutationFn: async () => {
      // Kaller sync-motoren manuelt for demo/admin formål
      const res = await apiRequest("POST", "/api/admin/external-channels/sync");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Synkronisering startet", description: "Amazon og eBay synkroniseres i bakgrunnen." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/external-channels"] });
    }
  });

  if (isLoading) return <div className="p-8">Laster kanaler...</div>;

  const amazonChannels = channels.filter(c => c.type === "amazon");
  const ebayChannels = channels.filter(c => c.type === "ebay");

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Eksterne Salgskanaler</h1>
        <p className="text-muted-foreground mt-2">
          Koble butikken din til Amazon og eBay. Produkter synkroniseres automatisk, og ordrer importeres rett til ordre-fanen din.
        </p>
      </div>

      <div className="flex justify-end">
        <Button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="gap-2">
          <RefreshCcw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          {syncMutation.isPending ? 'Synkroniserer...' : 'Kjør Manuell Sync'}
        </Button>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-orange-100 text-orange-600 rounded-lg flex items-center justify-center">
                <Globe className="h-5 w-5" />
              </div>
              <div>
                <CardTitle>Amazon Seller Central</CardTitle>
                <CardDescription>Nå ut til millioner av kunder globalt via SP-API.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {amazonChannels.length > 0 ? (
              <div className="space-y-4">
                {amazonChannels.map(ch => (
                  <div key={ch.id} className="flex justify-between items-center p-3 border rounded-md">
                    <div>
                      <p className="font-medium">{ch.name}</p>
                      <p className="text-xs text-muted-foreground">Sist synkronisert: {ch.lastSyncedAt ? new Date(ch.lastSyncedAt).toLocaleString() : 'Aldri'}</p>
                    </div>
                    <span className={`px-2 py-1 text-xs rounded-full ${ch.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                      {ch.isActive ? 'Aktiv' : 'Deaktivert'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6">
                <p className="text-sm text-muted-foreground mb-4">Ingen Amazon-kontoer tilkoblet</p>
                <Button variant="outline">Koble til Amazon</Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-blue-100 text-blue-600 rounded-lg flex items-center justify-center">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <CardTitle>eBay Partner API</CardTitle>
                <CardDescription>Automatiser auksjoner og fastpris-annonser.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {ebayChannels.length > 0 ? (
              <div className="space-y-4">
                {ebayChannels.map(ch => (
                  <div key={ch.id} className="flex justify-between items-center p-3 border rounded-md">
                    <div>
                      <p className="font-medium">{ch.name}</p>
                      <p className="text-xs text-muted-foreground">Sist synkronisert: {ch.lastSyncedAt ? new Date(ch.lastSyncedAt).toLocaleString() : 'Aldri'}</p>
                    </div>
                    <span className={`px-2 py-1 text-xs rounded-full ${ch.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                      {ch.isActive ? 'Aktiv' : 'Deaktivert'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6">
                <p className="text-sm text-muted-foreground mb-4">Ingen eBay-kontoer tilkoblet</p>
                <Button variant="outline">Koble til eBay</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

import { productConfig } from "@/lib/productConfig";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, X } from "lucide-react";
import sandBg from "@assets/generated_images/black_volcanic_sand_with_gold_dust.png";

export function ComparisonTable() {
  return (
    <section className="py-24 relative overflow-hidden">
       {/* Background Image */}
       <div 
        className="absolute inset-0 z-0 opacity-30"
        style={{
            backgroundImage: `url(${sandBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }}
      />
      <div className="absolute inset-0 bg-background/90 z-0" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-serif text-primary mb-4">Derfor vinner Royal Tan</h2>
          <p className="text-muted-foreground">Vi har sammenlignet markedets ledende alternativer.</p>
        </div>

        <div className="max-w-3xl mx-auto overflow-hidden rounded-xl border border-primary/30 shadow-2xl shadow-primary/5 bg-black/40 backdrop-blur-sm">
          <Table>
            <TableHeader className="bg-secondary/50">
              <TableRow className="border-b-primary/20 hover:bg-transparent">
                <TableHead className="w-[40%] text-foreground font-serif text-lg">Egenskaper</TableHead>
                <TableHead className="text-center text-primary font-bold text-lg bg-primary/10 border-x border-primary/20">Royal Tan</TableHead>
                <TableHead className="text-center text-muted-foreground font-serif text-lg">Standard Betakaroten</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="border-b-primary/10 hover:bg-transparent">
                <TableCell className="font-medium text-foreground">Betakaroten kilde</TableCell>
                <TableCell className="text-center bg-primary/5 border-x border-primary/10 font-medium text-primary">Naturlig & Potent</TableCell>
                <TableCell className="text-center text-muted-foreground">Ofte syntetisk</TableCell>
              </TableRow>
              <TableRow className="border-b-primary/10 hover:bg-transparent">
                <TableCell className="font-medium text-foreground">Tilsatt Biotin (Hår)</TableCell>
                <TableCell className="text-center bg-primary/5 border-x border-primary/10 text-primary"><Check className="mx-auto w-5 h-5" /></TableCell>
                <TableCell className="text-center text-muted-foreground"><X className="mx-auto w-5 h-5 opacity-50" /></TableCell>
              </TableRow>
              <TableRow className="border-b-primary/10 hover:bg-transparent">
                <TableCell className="font-medium text-foreground">Tilsatt Sink (Hud)</TableCell>
                <TableCell className="text-center bg-primary/5 border-x border-primary/10 text-primary"><Check className="mx-auto w-5 h-5" /></TableCell>
                <TableCell className="text-center text-muted-foreground"><X className="mx-auto w-5 h-5 opacity-50" /></TableCell>
              </TableRow>
              <TableRow className="border-b-primary/10 hover:bg-transparent">
                <TableCell className="font-medium text-foreground">Deep & Golden Tan™ effekt</TableCell>
                <TableCell className="text-center bg-primary/5 border-x border-primary/10 text-primary"><Check className="mx-auto w-5 h-5" /></TableCell>
                <TableCell className="text-center text-muted-foreground">Varierende</TableCell>
              </TableRow>
              <TableRow className="hover:bg-transparent border-none">
                <TableCell className="font-medium text-foreground">Terningkast</TableCell>
                <TableCell className="text-center bg-primary/5 border-x border-primary/10 font-bold text-xl text-primary">6</TableCell>
                <TableCell className="text-center text-muted-foreground font-medium">3-4</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}

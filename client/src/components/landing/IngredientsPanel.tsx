import { productConfig } from "@/lib/productConfig";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";

export function IngredientsPanel() {
  return (
    <section className="py-20 bg-background" id="ingredients">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="grid md:grid-cols-2 gap-12 items-start">
            <div>
              <h2 className="text-3xl font-serif text-foreground mb-6">Næringsinnhold</h2>
              <p className="text-muted-foreground mb-8">
                Sammensatt av høykvalitets ingredienser for optimalt opptak.
              </p>
              
              <Card className="overflow-hidden border-none shadow-md bg-white">
                <Table>
                  <TableHeader className="bg-secondary/50">
                    <TableRow className="hover:bg-transparent border-b-border">
                      <TableHead className="w-[50%] font-medium text-foreground">Ingrediens</TableHead>
                      <TableHead className="font-medium text-foreground text-right">Per dagsdose (1 kapsel)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {productConfig.activeIngredients.map((ing, idx) => (
                      <TableRow key={idx} className="hover:bg-transparent border-b-border/50">
                        <TableCell className="font-medium text-foreground/80">{ing.name}</TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">{ing.amount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="p-4 bg-secondary/20 text-xs text-muted-foreground border-t border-border/50">
                  * % av referanseinntak
                </div>
              </Card>
            </div>
            
            <div className="space-y-8">
              <div>
                <h3 className="text-lg font-serif text-foreground mb-3">Ingredienser</h3>
                <p className="text-muted-foreground text-sm leading-relaxed border-l-2 border-primary/30 pl-4">
                  {productConfig.otherIngredients}
                </p>
              </div>
              
              <div>
                <h3 className="text-lg font-serif text-foreground mb-3">Allergiinformasjon</h3>
                <p className="text-muted-foreground text-sm">
                  Produktet inneholder ingen kjente allergener utover de nevnt i ingredienslisten.
                  Fri for gluten, laktose og sukker.
                </p>
              </div>
              
              <div className="bg-primary/5 p-6 rounded-lg border border-primary/10">
                <h3 className="text-lg font-serif text-primary mb-2">Anbefalt bruk</h3>
                <p className="text-foreground/80">{productConfig.dosageText}. Svelges hel med vann, gjerne i forbindelse med et måltid.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

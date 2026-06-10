import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function ScienceReport() {
  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1C2526] font-['Inter'] flex flex-col pb-24 mx-auto w-full max-w-[390px] shadow-xl overflow-y-auto relative">
      {/* 1. Header (sticky) */}
      <header className="sticky top-0 z-50 bg-white border-b border-[#E2E8F0] px-4 py-2.5 flex items-center justify-between">
        <div className="bg-gray-100 text-gray-500 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full">
          Annonsørinnhold
        </div>
        <div className="text-xs font-medium text-gray-400">
          betakaroten.plus
        </div>
      </header>

      <main className="flex-1 px-5 pt-8 pb-12 space-y-12">
        {/* 2. Above the fold */}
        <section>
          <h1 className="text-2xl font-bold tracking-tight leading-snug mb-8 text-[#1C2526]">
            Betakaroten stimulerer melaninproduksjon: dokumentert virkningsmekanisme
          </h1>
          
          <div className="bg-white border border-[#E2E8F0] rounded p-5 text-sm font-medium shadow-sm">
            <div className="flex flex-col space-y-0 relative">
              {/* Chain visual */}
              <div className="flex items-center gap-4">
                <div className="w-3 h-3 rounded-full bg-[#2D6A4F] shrink-0 z-10" />
                <div className="flex-1 border border-[#E2E8F0] px-3 py-2.5 rounded bg-gray-50 shadow-sm">Betakaroten inntas</div>
              </div>
              <div className="ml-[5px] w-0.5 h-6 bg-[#E2E8F0]" />
              
              <div className="flex items-center gap-4">
                <div className="w-3 h-3 rounded-full bg-[#2D6A4F] shrink-0 z-10" />
                <div className="flex-1 border border-[#E2E8F0] px-3 py-2.5 rounded bg-gray-50 shadow-sm">Tyrosinase aktiveres</div>
              </div>
              <div className="ml-[5px] w-0.5 h-6 bg-[#E2E8F0]" />
              
              <div className="flex items-center gap-4">
                <div className="w-3 h-3 rounded-full bg-[#2D6A4F] shrink-0 z-10" />
                <div className="flex-1 border border-[#E2E8F0] px-3 py-2.5 rounded bg-gray-50 shadow-sm">Melanin produseres</div>
              </div>
              <div className="ml-[5px] w-0.5 h-6 bg-[#2D6A4F]" />

              <div className="flex items-center gap-4">
                <div className="w-3 h-3 rounded-full bg-[#2D6A4F] shrink-0 shadow-[0_0_0_4px_rgba(45,106,79,0.2)] z-10" />
                <div className="flex-1 border border-[#2D6A4F] px-3 py-2.5 rounded bg-[#2D6A4F]/5 text-[#2D6A4F] font-bold shadow-sm">Hud pigmenteres</div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Comparison Data */}
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3">Sammenligningsdata</h2>
          <div className="overflow-hidden border border-[#E2E8F0] rounded bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-[#2D6A4F] text-white">
                  <th className="px-3 py-3 font-semibold border-b border-[#2D6A4F]">Kriterie</th>
                  <th className="px-3 py-3 font-semibold border-b border-[#2D6A4F]">Ditt Produkt</th>
                  <th className="px-3 py-3 font-semibold border-b border-[#2D6A4F]">Andre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                <tr>
                  <td className="px-3 py-3 font-medium text-gray-700">Betakaroten dose</td>
                  <td className="px-3 py-3 font-bold text-[#2D6A4F]">20 mg</td>
                  <td className="px-3 py-3 text-gray-500">7–12 mg</td>
                </tr>
                <tr>
                  <td className="px-3 py-3 font-medium text-gray-700">Absorpsjonsforsterker (Piperin)</td>
                  <td className="px-3 py-3 font-bold text-[#2D6A4F]">✓</td>
                  <td className="px-3 py-3 text-gray-500">Sjelden</td>
                </tr>
                <tr>
                  <td className="px-3 py-3 font-medium text-gray-700">Klinisk relevant dose</td>
                  <td className="px-3 py-3 font-bold text-[#2D6A4F]">Ja</td>
                  <td className="px-3 py-3 text-gray-500">Nei</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Clinical Reference Box */}
        <section>
          <div className="border-l-4 border-[#2D6A4F] bg-[#2D6A4F]/5 p-4 rounded-r shadow-sm">
            <p className="text-sm leading-relaxed text-[#1C2526]">
              <span className="font-bold">Klinisk referanse:</span> PLOS ONE 2012 — betakaroten ved 20–30 mg/dag viste signifikant økning i hudpigmentering hos fair-skinned participants (n=39). Studiedesign: randomisert, placebo-kontrollert.
            </p>
          </div>
        </section>

        {/* 5. Ingredients Section */}
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3">Virkestoffer per dagsdose</h2>
          <div className="grid gap-2">
            {[
              { name: "Betakaroten 20mg", func: "melaninproduksjon" },
              { name: "Kollagen type I & III", func: "hudens struktur" },
              { name: "Biotin 5000 mcg", func: "hårvekst" },
              { name: "Kobber 2mg", func: "tyrosinase kofaktor" },
              { name: "Vitamin C 200mg", func: "kollagensyntese" }
            ].map((ing, i) => (
              <div key={i} className="flex items-center gap-3 bg-white p-3.5 rounded border border-[#E2E8F0] shadow-sm">
                <div className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F] shrink-0" />
                <div className="flex-1 text-sm leading-none">
                  <span className="font-bold text-[#1C2526]">{ing.name}</span>
                  <span className="mx-2 text-gray-300">—</span>
                  <span className="text-gray-500">{ing.func}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Testimonials (Minimalist) */}
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">Klinisk Erfaring</h2>
          <div className="space-y-6">
            <blockquote className="border-l-2 border-[#E2E8F0] pl-4 py-1">
              <p className="text-sm italic text-gray-700 mb-2 leading-relaxed">"Hudlegen min anbefalte betakaroten for soleksem. Ditt Produkt er den eneste med klinisk relevant dose."</p>
              <footer className="text-xs font-bold text-[#1C2526]">— Marianne H., 44, Oslo</footer>
            </blockquote>
            <blockquote className="border-l-2 border-[#E2E8F0] pl-4 py-1">
              <p className="text-sm italic text-gray-700 mb-2 leading-relaxed">"Jeg testet mange produkter. Bare Ditt Produkt ga faktisk resultat."</p>
              <footer className="text-xs font-bold text-[#1C2526]">— Lene A., 31</footer>
            </blockquote>
          </div>
        </section>

        {/* 7. CTA Section */}
        <section className="bg-[#1C2526] text-white -mx-5 px-5 py-10 text-center">
          <h2 className="text-xl font-bold mb-8">Bestill Ditt Produkt — 249 kr</h2>
          <div className="flex justify-center mb-8 relative">
            <div className="absolute inset-0 bg-[#2D6A4F]/20 blur-xl rounded-full" />
            <img src="/__mockup/images/bottle.png" alt="Ditt Produkt" className="h-56 object-contain relative z-10" />
          </div>
          <a href="#order" className="block w-full bg-white text-[#2D6A4F] font-bold text-lg py-4 rounded shadow-lg transition-transform active:scale-95 mb-4 border border-transparent">
            Bestill nå
          </a>
          <p className="text-xs text-gray-400 font-medium tracking-wide">30-dagers pakke · Trygg betaling · Rask levering</p>
        </section>

        {/* 8. Order Stub */}
        <section id="order" className="scroll-mt-20 pt-4 pb-8">
          <h2 className="text-lg font-bold mb-4 text-[#1C2526]">Ordreskjema</h2>
          <div className="bg-white border border-[#E2E8F0] p-5 rounded shadow-sm">
            <div className="flex items-center gap-4 mb-6 pb-6 border-b border-[#E2E8F0]">
              <div className="bg-[#F8F9FA] p-2 rounded border border-[#E2E8F0]">
                <img src="/__mockup/images/bottle.png" alt="Product" className="h-16 w-auto object-contain mix-blend-multiply" />
              </div>
              <div>
                <h3 className="font-bold text-[#1C2526]">Ditt Produkt</h3>
                <p className="text-sm text-gray-500">1 mnd forbruk</p>
                <p className="text-sm font-bold mt-1 text-[#2D6A4F]">249 kr</p>
              </div>
            </div>
            
            <div className="space-y-3 opacity-60 grayscale pointer-events-none select-none">
              <div className="h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">Fornavn</div>
              <div className="h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">Etternavn</div>
              <div className="h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">E-post</div>
              <div className="h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">Mobilnummer</div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">Adresse</div>
                <div className="h-11 bg-[#F8F9FA] rounded border border-[#E2E8F0] flex items-center px-3 text-sm text-gray-400">Postnr</div>
              </div>
              <div className="h-12 bg-[#2D6A4F] rounded mt-6 flex items-center justify-center font-bold text-white shadow-md">Fullfør kjøp</div>
              <p className="text-center text-xs text-gray-500 mt-3 font-medium">Orderskjema vises her.</p>
            </div>
          </div>
        </section>
      </main>

      {/* 9. Sticky Mobile CTA */}
      <div className="fixed bottom-0 left-0 right-0 w-full max-w-[390px] mx-auto bg-white border-t border-[#E2E8F0] p-3 flex items-center justify-between z-50 shadow-[0_-4px_10px_-1px_rgba(0,0,0,0.05)]">
        <div className="font-bold text-[#1C2526]">Ditt Produkt <span className="text-gray-500 font-normal ml-1">249 kr</span></div>
        <a href="#order" className="bg-[#2D6A4F] text-white px-6 py-2.5 rounded font-bold text-sm flex items-center gap-2 shadow-sm active:scale-95 transition-transform">
          Bestill nå <ArrowRight className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
}

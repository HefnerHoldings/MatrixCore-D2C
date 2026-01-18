import { Shield, Users, Clock, RotateCcw, Check } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  const badges = [
    { icon: Users, text: "50 000+ kunder" },
    { icon: RotateCcw, text: "14 dagers angrerett" },
    { icon: Clock, text: "Ingen bindingstid" },
    { icon: Shield, text: "EU-godkjent" },
  ];

  return (
    <section className="py-12 bg-stone-50 border-y border-stone-200">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap justify-center items-center gap-4 md:gap-8">
          {badges.map((badge, idx) => (
            <motion.div 
              key={idx}
              initial={{ opacity: 0, scale: 0.9 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.05 }}
              className="flex items-center gap-3 bg-white px-5 py-3 rounded-full border border-stone-200 shadow-sm"
            >
              <div className="w-8 h-8 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                <badge.icon className="w-4 h-4 text-[#D4AF37]" />
              </div>
              <span className="font-medium text-stone-800 text-sm whitespace-nowrap">{badge.text}</span>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

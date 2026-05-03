import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface ReferralKortBlokkProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function ReferralKortBlokk({
  variant = "placeholder",
  demoData = false,
}: ReferralKortBlokkProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="ReferralKortBlokk" minHeight={260} demo={demo}>
      <PlaceholderField label="referral.kort.bilde" kind="image" minHeight={140} demo={demo} />
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="referral.kort.kode" kind="text" demo={demo} />
        <PlaceholderField label="referral.kort.belønning" kind="text" demo={demo} />
      </PlaceholderGrid>
      <PlaceholderGrid columns={4}>
        <PlaceholderField label="referral.del.native" kind="button" demo={demo} />
        <PlaceholderField label="referral.del.kopi" kind="button" demo={demo} />
        <PlaceholderField label="referral.del.whatsapp" kind="button" demo={demo} />
        <PlaceholderField label="referral.del.epost" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}

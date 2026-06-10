# Replace Royal Burner with Nova Dea

## What & Why
Replace the "Royal Burner" cross-sell product on the thank-you page with "Nova Dea" — a multivitamin product for women. Update the product name, tagline, image, and link to point to https://multivitamin.plus/.

## Done looks like
- The cross-sell section on the /takk page shows "Nova Dea" instead of "Royal Burner"
- The product image uses the provided Nova Dea bottle image
- Clicking the product links to https://multivitamin.plus/
- The tagline is updated to reflect Nova Dea (multivitamin for women)

## Out of scope
- Changes to other cross-sell products (OptiSleep, Alpha Man)
- Any other pages or components

## Tasks
1. Import the Nova Dea bottle image asset and update the crossSellProducts array entry for "royal-burner" — change id, name, tagline, description, image, and link to reflect Nova Dea with link https://multivitamin.plus/
2. Remove the old Royal Burner image import if it's no longer used elsewhere

## Relevant files
- `client/src/pages/takk.tsx:22,56-72`
- `attached_assets/Nova_Dea_bottle_takk_for_kjøpet_1773270953414.png`

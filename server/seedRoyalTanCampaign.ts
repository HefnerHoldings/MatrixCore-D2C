/**
 * Seed script: Ditt Produkt Native Ads april 2026
 * Uploads the 8 campaign images to Object Storage and updates/creates
 * the campaign with 8 ad creative variants, each with correct utm_id, image, and headline.
 * Run once via: npx tsx server/seedRoyalTanCampaign.ts
 */
import * as fs from "fs";
import * as path from "path";
import { Storage } from "@google-cloud/storage";
import { db } from "./db";
import { adCampaigns, adCreatives, adCreativeVariants } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { randomUUID } from "crypto";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function getStorageConfig(): { bucket: string; privateDir: string } {
  const privateObjectDir = process.env.PRIVATE_OBJECT_DIR || "";
  if (!privateObjectDir) {
    throw new Error("PRIVATE_OBJECT_DIR env var not set. Ensure Object Storage is configured.");
  }
  const parts = privateObjectDir.replace(/^\//, "").split("/");
  if (parts.length < 2) {
    throw new Error(`Cannot parse PRIVATE_OBJECT_DIR: ${privateObjectDir}`);
  }
  return {
    bucket: parts[0],
    privateDir: parts.slice(1).join("/"),
  };
}

async function uploadImage(localPath: string, name: string): Promise<string> {
  const { bucket: BUCKET, privateDir: PRIVATE_DIR } = getStorageConfig();
  const objectName = `${PRIVATE_DIR}/uploads/royaltan-2026/${name}`;
  const bucket = objectStorageClient.bucket(BUCKET);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (exists) {
    console.log(`  Already exists: ${objectName}`);
  } else {
    const fileBuffer = fs.readFileSync(localPath);
    await file.save(fileBuffer, {
      metadata: { contentType: "image/jpeg" },
    });
    console.log(`  Uploaded: ${objectName}`);
  }
  return `/objects/uploads/royaltan-2026/${name}`;
}

const CAMPAIGN_NAME = "Ditt Produkt Native Ads april 2026";

const VARIANTS = [
  {
    utmId: "split",
    imageFile: "split_1775923122282.jpg",
    imageName: "split.jpg",
    headline: "Start nå: Rask sommerfarge, sterkere hår og negler",
    label: "A",
  },
  {
    utmId: "paske",
    imageFile: "påskesol3_1775923122289.jpg",
    imageName: "påskesol3.jpg",
    headline: "Start nå: Få raskt en dyp og varig farge i sommer",
    label: "B",
  },
  {
    utmId: "kysten",
    imageFile: "r2-kristiansand_1775923122279.jpg",
    imageName: "r2-kristiansand.jpg",
    headline: "Dette avgjør hvor rask og dyp sommerfarge du får",
    label: "C",
  },
  {
    utmId: "split2",
    imageFile: "split2_1775923122284.jpg",
    imageName: "split2.jpg",
    headline: "Forbered huden: få rask, dyp sommerfarge. Nå -40%",
    label: "D",
  },
  {
    utmId: "yacth",
    imageFile: "yacth_1775923122285.jpg",
    imageName: "yacth.jpg",
    headline: "Best utgangspunkt for rask og dyp farge. Nå -40%",
    label: "E",
  },
  {
    utmId: "lab",
    imageFile: "lab_1775923122287.jpg",
    imageName: "lab.jpg",
    headline: "Raskt dyp farge med 20mg betakaroten + vitaminer",
    label: "F",
  },
  {
    utmId: "solnedgang",
    imageFile: "solnedgang_1775923122281.jpg",
    imageName: "solnedgang.jpg",
    headline: "Raskt dyp farge med 20mg betakaroten + vitaminer",
    label: "G",
  },
  {
    utmId: "hender",
    imageFile: "hender_1775923122286.jpg",
    imageName: "hender.jpg",
    headline: "Start nå: Rask sommerfarge, sterkere hår og negler",
    label: "H",
  },
];

async function main() {
  console.log("=== Ditt Produkt Seed Script (update mode) ===");

  // Upload all images first
  console.log("\n1. Uploading images to Object Storage…");
  const assetsDir = path.join(process.cwd(), "attached_assets");
  const imageUrls: Record<string, string> = {};
  for (const v of VARIANTS) {
    const localPath = path.join(assetsDir, v.imageFile);
    if (!fs.existsSync(localPath)) {
      console.warn(`  MISSING: ${localPath}`);
      imageUrls[v.utmId] = "";
    } else {
      imageUrls[v.utmId] = await uploadImage(localPath, v.imageName);
    }
  }

  // Get or create campaign
  console.log("\n2. Getting/creating campaign…");
  let campaign = (await db
    .select()
    .from(adCampaigns)
    .where(eq(adCampaigns.name, CAMPAIGN_NAME)))[0];

  if (!campaign) {
    const [created] = await db
      .insert(adCampaigns)
      .values({
        id: randomUUID(),
        name: CAMPAIGN_NAME,
        objective: "conversions",
        status: "active",
        platform: "schibsted",
        utmSource: "schibsted",
        utmMedium: "native",
      })
      .returning();
    campaign = created;
    console.log(`  Created campaign: ${campaign.id}`);
  } else {
    // Update campaign to active + schibsted platform
    await db
      .update(adCampaigns)
      .set({ status: "active", platform: "schibsted", utmSource: "schibsted", utmMedium: "native" })
      .where(eq(adCampaigns.id, campaign.id));
    console.log(`  Using existing campaign: ${campaign.id}`);
  }

  // Delete all existing creatives and variants for this campaign to start fresh
  console.log("\n3. Clearing old variants and creatives…");
  const existingVariants = await db
    .select()
    .from(adCreativeVariants)
    .where(eq(adCreativeVariants.campaignId, campaign.id));
  if (existingVariants.length > 0) {
    await db
      .delete(adCreativeVariants)
      .where(eq(adCreativeVariants.campaignId, campaign.id));
    console.log(`  Deleted ${existingVariants.length} old variants`);
  }
  const existingCreatives = await db
    .select()
    .from(adCreatives)
    .where(eq(adCreatives.campaignId, campaign.id));
  if (existingCreatives.length > 0) {
    await db
      .delete(adCreatives)
      .where(eq(adCreatives.campaignId, campaign.id));
    console.log(`  Deleted ${existingCreatives.length} old creatives`);
  }

  // Create a single creative
  console.log("\n4. Creating ad creative…");
  const [creative] = await db
    .insert(adCreatives)
    .values({
      id: randomUUID(),
      campaignId: campaign.id,
      name: "Ditt Produkt Schibsted Native",
      status: "active",
      callToAction: "SHOP_NOW",
      landingPageUrl: "https://betakaroten.plus",
    })
    .returning();
  console.log(`  Created creative: ${creative.id}`);

  // Create 8 variants
  console.log("\n5. Creating 8 ad variants…");
  for (const v of VARIANTS) {
    const utmContent = `rt-${v.utmId}-native`;
    const imageUrl = imageUrls[v.utmId] || "";
    const [variant] = await db
      .insert(adCreativeVariants)
      .values({
        id: randomUUID(),
        creativeId: creative.id,
        campaignId: campaign.id,
        variantLabel: v.label,
        utmId: v.utmId,
        utmSource: "schibsted",
        utmMedium: "native",
        utmContent,
        headline: v.headline,
        imageUrl,
        imagePath: imageUrl,
        status: "active",
        callToAction: "SHOP_NOW",
        trackingUrl: `https://betakaroten.plus?utm_source=schibsted&utm_medium=native&utm_content=${utmContent}&utm_id=${v.utmId}`,
      })
      .returning();
    console.log(`  Variant ${variant.variantLabel} (utm_id=${v.utmId}) image: ${imageUrl}`);
  }

  console.log("\n=== Done! Campaign seeded successfully. ===");
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});

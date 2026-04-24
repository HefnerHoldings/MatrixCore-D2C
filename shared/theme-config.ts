export const themeConfig = {
  colors: {
    primary: "#D4AF37",
    primaryLight: "#E5C76B",
    background: "#0C0C0C",
    foreground: "#FDFCF8",
    accent: "#D4AF37",
    textPrimary: "#1C1C1C",
    textSecondary: "#44403c",
    textMuted: "#78716c",
  },
  fonts: {
    serif: "'Playfair Display', serif",
    sans: "'DM Sans', sans-serif",
  },
  brand: {
    siteName: "Royal Tan",
    tagline: "Solbrun sommerglød – innenfra",
    companyName: "Vita Pura AS",
    logoUrl: null as string | null,
    faviconUrl: "/favicon.png",
    baseUrl: "https://betakaroten.plus",
  },
  social: {
    facebook: "https://www.facebook.com/royaltan",
    instagram: "https://www.instagram.com/royaltan_no",
    tiktok: null as string | null,
    youtube: null as string | null,
  },
  contact: {
    email: "support@vitapura.com",
    phone: "+47 37 00 59 23",
    address: "Bjørumsvegen 15",
    zipCode: "4820",
    city: "Froland",
    country: "NO",
  },
  seo: {
    defaultMetaTitle: "Betakaroten | Norges beste kosttilskudd for solbrun hud | betakaroten.plus",
    defaultMetaDescription: "Oppdag Norges mest effektive betakaroten-tilskudd. Naturlig gylden brunfarge, styrket hud og hår. 21 aktive ingredienser inkludert Black Carrot.",
    defaultKeywords: "betakaroten, beste betakaroten, betakaroten kosttilskudd, naturlig betakaroten, Royal Tan",
    ogImage: "/og-image.png",
  },
};

export type ThemeConfig = typeof themeConfig;

export interface SiteSettings {
  siteName: string;
  tagline: string;
  companyName: string;
  logoUrl: string | null;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  contactZipCode: string;
  contactCity: string;
  socialFacebook: string | null;
  socialInstagram: string | null;
  socialTiktok: string | null;
  socialYoutube: string | null;
  seoDefaultTitle: string;
  seoDefaultDescription: string;
  seoDefaultKeywords: string;
  seoOgImage: string | null;
  campaignAutoSuggest: string;
  campaignDefaultPlatforms: string;
  driftStaleSyncHours: string;
  driftFailureRateThreshold: string;
}

export const defaultSiteSettings: SiteSettings = {
  siteName: themeConfig.brand.siteName,
  tagline: themeConfig.brand.tagline,
  companyName: themeConfig.brand.companyName,
  logoUrl: themeConfig.brand.logoUrl,
  contactEmail: themeConfig.contact.email,
  contactPhone: themeConfig.contact.phone,
  contactAddress: themeConfig.contact.address,
  contactZipCode: themeConfig.contact.zipCode,
  contactCity: themeConfig.contact.city,
  socialFacebook: themeConfig.social.facebook,
  socialInstagram: themeConfig.social.instagram,
  socialTiktok: themeConfig.social.tiktok,
  socialYoutube: themeConfig.social.youtube,
  seoDefaultTitle: themeConfig.seo.defaultMetaTitle,
  seoDefaultDescription: themeConfig.seo.defaultMetaDescription,
  seoDefaultKeywords: themeConfig.seo.defaultKeywords,
  seoOgImage: themeConfig.seo.ogImage,
  campaignAutoSuggest: "true",
  campaignDefaultPlatforms: "facebook,vg_native",
  driftStaleSyncHours: "2",
  driftFailureRateThreshold: "20",
};

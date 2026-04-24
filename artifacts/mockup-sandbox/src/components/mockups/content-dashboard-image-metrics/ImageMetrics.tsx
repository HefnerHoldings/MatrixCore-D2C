import {
  Image as ImageIcon,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Sparkles,
  ArrowUpRight,
  Calendar,
  Download,
  Filter,
  ChevronDown,
  Coins,
  Gauge,
  ShieldAlert,
  FileText,
  ExternalLink,
  Info,
  Eye,
  ShoppingCart,
  TrendingUp as TrendingUpIcon,
  ArrowUpDown,
  X,
  Copy,
  RefreshCw,
  CheckCircle2,
  MousePointerClick,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
} from "recharts";
import { useState } from "react";

type Range = "7d" | "30d" | "90d";

const costSeries90d = [
  { day: "25.01", cost: 88, images: 24, quality: 0.68, warnings: 0.24 },
  { day: "28.01", cost: 96, images: 26, quality: 0.69, warnings: 0.23 },
  { day: "31.01", cost: 102, images: 28, quality: 0.7, warnings: 0.22 },
  { day: "03.02", cost: 110, images: 30, quality: 0.7, warnings: 0.22 },
  { day: "06.02", cost: 118, images: 32, quality: 0.71, warnings: 0.21 },
  { day: "09.02", cost: 124, images: 33, quality: 0.71, warnings: 0.21 },
  { day: "12.02", cost: 132, images: 35, quality: 0.72, warnings: 0.2 },
  { day: "15.02", cost: 138, images: 37, quality: 0.72, warnings: 0.2 },
  { day: "18.02", cost: 122, images: 33, quality: 0.71, warnings: 0.21 },
  { day: "21.02", cost: 134, images: 36, quality: 0.72, warnings: 0.2 },
  { day: "24.02", cost: 146, images: 39, quality: 0.73, warnings: 0.19 },
  { day: "27.02", cost: 152, images: 40, quality: 0.73, warnings: 0.19 },
  { day: "02.03", cost: 158, images: 42, quality: 0.73, warnings: 0.19 },
  { day: "05.03", cost: 144, images: 38, quality: 0.74, warnings: 0.19 },
  { day: "08.03", cost: 156, images: 41, quality: 0.74, warnings: 0.18 },
  { day: "11.03", cost: 162, images: 43, quality: 0.74, warnings: 0.18 },
  { day: "14.03", cost: 174, images: 46, quality: 0.74, warnings: 0.18 },
  { day: "17.03", cost: 168, images: 45, quality: 0.74, warnings: 0.18 },
  { day: "20.03", cost: 154, images: 41, quality: 0.74, warnings: 0.18 },
  { day: "23.03", cost: 162, images: 43, quality: 0.74, warnings: 0.18 },
  { day: "26.03", cost: 142, images: 38, quality: 0.74, warnings: 0.18 },
  { day: "28.03", cost: 168, images: 44, quality: 0.76, warnings: 0.16 },
  { day: "30.03", cost: 184, images: 49, quality: 0.78, warnings: 0.14 },
  { day: "01.04", cost: 156, images: 41, quality: 0.79, warnings: 0.15 },
  { day: "03.04", cost: 192, images: 52, quality: 0.81, warnings: 0.12 },
  { day: "05.04", cost: 220, images: 58, quality: 0.82, warnings: 0.11 },
  { day: "07.04", cost: 248, images: 64, quality: 0.83, warnings: 0.1 },
  { day: "09.04", cost: 215, images: 56, quality: 0.84, warnings: 0.09 },
  { day: "11.04", cost: 198, images: 51, quality: 0.85, warnings: 0.08 },
  { day: "13.04", cost: 232, images: 60, quality: 0.86, warnings: 0.09 },
  { day: "15.04", cost: 264, images: 68, quality: 0.85, warnings: 0.11 },
  { day: "17.04", cost: 287, images: 74, quality: 0.87, warnings: 0.07 },
  { day: "19.04", cost: 252, images: 65, quality: 0.88, warnings: 0.06 },
  { day: "21.04", cost: 268, images: 69, quality: 0.87, warnings: 0.08 },
  { day: "23.04", cost: 294, images: 76, quality: 0.89, warnings: 0.05 },
];

const costSeries30d = costSeries90d.slice(-15);
const costSeries7d = costSeries90d.slice(-7);

const RANGE_LABEL: Record<Range, string> = {
  "7d": "Siste 7 dager",
  "30d": "Siste 30 dager",
  "90d": "Siste 90 dager",
};
const RANGE_LABEL_SHORT: Record<Range, string> = {
  "7d": "7 dager",
  "30d": "30 dager",
  "90d": "90 dager",
};
const RANGE_ARTICLE_COUNT: Record<Range, number> = { "7d": 8, "30d": 22, "90d": 54 };
const RANGE_TREND: Record<Range, { cost: number; quality: number; warning: number; perArticle: number }> = {
  "7d": { cost: 12, quality: 4, warning: -3, perArticle: 6 },
  "30d": { cost: 28, quality: 9, warning: -6, perArticle: 14 },
  "90d": { cost: 64, quality: 18, warning: -11, perArticle: 22 },
};

type ArticleRow = {
  id: string;
  title: string;
  cluster: string;
  images: number;
  cost: number;
  avgQuality: number;
  warnings: number;
  views: number;
  conversions: number;
  revenue: number;
  activeDays: string[];
};

const topArticles: ArticleRow[] = [
  {
    id: "art-8821",
    title: "Komplett guide til omega-3 og hjernehelse i 2026",
    cluster: "Helse / Hjerne",
    images: 14,
    cost: 184.5,
    avgQuality: 0.91,
    warnings: 0,
    views: 18420,
    conversions: 312,
    revenue: 14820,
    activeDays: ["17.04", "19.04", "21.04", "23.04"],
  },
  {
    id: "art-8794",
    title: "Slik velger du riktig kollagen — eksperter forklarer",
    cluster: "Skjønnhet / Kosttilskudd",
    images: 12,
    cost: 162.0,
    avgQuality: 0.88,
    warnings: 1,
    views: 9850,
    conversions: 142,
    revenue: 6240,
    activeDays: ["15.04", "17.04", "19.04"],
  },
  {
    id: "art-8753",
    title: "10 myter om magnesium du må slutte å tro på",
    cluster: "Helse / Mineraler",
    images: 11,
    cost: 148.25,
    avgQuality: 0.84,
    warnings: 2,
    views: 4120,
    conversions: 38,
    revenue: 1480,
    activeDays: ["13.04", "15.04", "21.04", "23.04"],
  },
  {
    id: "art-8741",
    title: "Hvorfor søvn er den nye superkraften",
    cluster: "Velvære / Søvn",
    images: 10,
    cost: 134.75,
    avgQuality: 0.86,
    warnings: 0,
    views: 12640,
    conversions: 218,
    revenue: 9870,
    activeDays: ["11.04", "17.04", "23.04"],
  },
  {
    id: "art-8722",
    title: "Probiotika 101 — alt du trenger å vite",
    cluster: "Helse / Tarm",
    images: 9,
    cost: 121.5,
    avgQuality: 0.83,
    warnings: 1,
    views: 2980,
    conversions: 21,
    revenue: 720,
    activeDays: ["09.04", "15.04", "19.04"],
  },
];

const RANGE_ARTICLE_FACTOR: Record<Range, { cost: number; views: number; conversions: number; revenue: number }> = {
  "7d": { cost: 0.24, views: 0.22, conversions: 0.2, revenue: 0.18 },
  "30d": { cost: 1, views: 1, conversions: 1, revenue: 1 },
  "90d": { cost: 3, views: 3.1, conversions: 3.4, revenue: 3.55 },
};

function scaleArticles(range: Range): ArticleRow[] {
  const f = RANGE_ARTICLE_FACTOR[range];
  return topArticles.map((a) => ({
    ...a,
    cost: Math.round(a.cost * f.cost * 100) / 100,
    views: Math.round(a.views * f.views),
    conversions: Math.round(a.conversions * f.conversions),
    revenue: Math.round(a.revenue * f.revenue),
  }));
}

type Generation = {
  id: string;
  variant: string;
  prompt: string;
  model: string;
  cost: number;
  qualityScore: number;
  generatedAt: string;
  day: string;
  thumb: { from: string; to: string; emoji: string };
  similarity?: {
    score: number;
    matchedImageId: string;
    matchedTitle: string;
    matchedDate: string;
    action: "auto-rejected" | "manual-review" | "approved";
  };
};

const articleGenerations: Record<string, Generation[]> = {
  "art-8821": [
    {
      id: "img-44912",
      variant: "Hero 16:9",
      prompt:
        "Editorial close-up of fresh salmon fillet and walnuts on warm oak surface, soft natural side light, shallow depth of field, photoreal, magazine style.",
      model: "imagen-3.medium",
      cost: 18.5,
      qualityScore: 0.94,
      generatedAt: "23.04.2026 09:14",
      day: "23.04",
      thumb: { from: "from-amber-200", to: "to-rose-300", emoji: "🐟" },
    },
    {
      id: "img-44913",
      variant: "Inline 4:3 — #1",
      prompt:
        "Cross-section diagram of human brain with subtle highlighted neural pathways, neutral palette, scientific illustration, minimal labels.",
      model: "imagen-3.medium",
      cost: 14.25,
      qualityScore: 0.92,
      generatedAt: "23.04.2026 09:15",
      day: "23.04",
      thumb: { from: "from-violet-200", to: "to-indigo-300", emoji: "🧠" },
    },
    {
      id: "img-44910",
      variant: "Inline 4:3 — #2",
      prompt:
        "Flat lay of omega-3 capsules, fresh sardines and avocado on linen napkin, top-down, soft daylight, lifestyle.",
      model: "imagen-3.medium",
      cost: 12.0,
      qualityScore: 0.9,
      generatedAt: "21.04.2026 16:44",
      day: "21.04",
      thumb: { from: "from-emerald-200", to: "to-teal-300", emoji: "🥑" },
    },
    {
      id: "img-44907",
      variant: "Hero alt 1:1",
      prompt:
        "Soft scandinavian breakfast scene with sardine toast and citrus, side lit, cosy warm tone.",
      model: "imagen-3.medium",
      cost: 11.75,
      qualityScore: 0.89,
      generatedAt: "19.04.2026 10:02",
      day: "19.04",
      thumb: { from: "from-orange-200", to: "to-amber-300", emoji: "🍞" },
    },
    {
      id: "img-44901",
      variant: "Inline 4:3 — #3",
      prompt:
        "Macro shot of golden fish oil droplets falling into a glass spoon, dark moody background, hyperreal.",
      model: "imagen-3.medium",
      cost: 13.5,
      qualityScore: 0.93,
      generatedAt: "17.04.2026 14:30",
      day: "17.04",
      thumb: { from: "from-yellow-200", to: "to-amber-400", emoji: "💧" },
    },
  ],
  "art-8794": [
    {
      id: "img-44820",
      variant: "Hero 16:9",
      prompt:
        "Beautiful 30s woman applying serum, soft window light, natural skin texture, beauty editorial.",
      model: "imagen-3.medium",
      cost: 17.0,
      qualityScore: 0.9,
      generatedAt: "19.04.2026 08:21",
      day: "19.04",
      thumb: { from: "from-pink-200", to: "to-rose-300", emoji: "✨" },
    },
    {
      id: "img-44821",
      variant: "Inline 4:3 — #1",
      prompt:
        "Three small amber jars of collagen powder on marble surface with measuring spoon, top-down, daylight.",
      model: "imagen-3.medium",
      cost: 13.75,
      qualityScore: 0.87,
      generatedAt: "19.04.2026 08:22",
      day: "19.04",
      thumb: { from: "from-amber-100", to: "to-orange-200", emoji: "🫙" },
      similarity: {
        score: 0.91,
        matchedImageId: "img-43218",
        matchedTitle: "Collagen guide — top picks (mars 2026)",
        matchedDate: "12.03.2026",
        action: "manual-review",
      },
    },
    {
      id: "img-44814",
      variant: "Inline 4:3 — #2",
      prompt:
        "Bone broth simmering in copper pot, steam, dark moody kitchen, rustic.",
      model: "imagen-3.medium",
      cost: 12.5,
      qualityScore: 0.88,
      generatedAt: "17.04.2026 11:45",
      day: "17.04",
      thumb: { from: "from-amber-300", to: "to-rose-400", emoji: "🍲" },
    },
    {
      id: "img-44808",
      variant: "Hero alt 1:1",
      prompt:
        "Side profile of woman with luminous skin, neutral grey backdrop, beauty studio lighting.",
      model: "imagen-3.medium",
      cost: 14.25,
      qualityScore: 0.89,
      generatedAt: "15.04.2026 16:10",
      day: "15.04",
      thumb: { from: "from-rose-200", to: "to-pink-300", emoji: "👩" },
    },
  ],
  "art-8753": [
    {
      id: "img-44705",
      variant: "Hero 16:9",
      prompt:
        "Stack of magnesium-rich foods (dark chocolate, almonds, spinach, pumpkin seeds) on slate board, top-down.",
      model: "imagen-3.medium",
      cost: 16.0,
      qualityScore: 0.85,
      generatedAt: "23.04.2026 07:40",
      day: "23.04",
      thumb: { from: "from-emerald-300", to: "to-green-400", emoji: "🌿" },
    },
    {
      id: "img-44706",
      variant: "Inline 4:3 — #1",
      prompt:
        "Glass of effervescent magnesium tablet dissolving with bubbles, macro, soft backlight.",
      model: "imagen-3.medium",
      cost: 13.25,
      qualityScore: 0.79,
      generatedAt: "23.04.2026 07:41",
      day: "23.04",
      thumb: { from: "from-sky-200", to: "to-blue-300", emoji: "🥛" },
      similarity: {
        score: 0.88,
        matchedImageId: "img-41994",
        matchedTitle: "Magnesium og søvn — fungerer det?",
        matchedDate: "02.03.2026",
        action: "manual-review",
      },
    },
    {
      id: "img-44698",
      variant: "Inline 4:3 — #2",
      prompt:
        "Person stretching after gym session, golden hour light, lifestyle, candid.",
      model: "imagen-3.medium",
      cost: 12.75,
      qualityScore: 0.83,
      generatedAt: "21.04.2026 19:20",
      day: "21.04",
      thumb: { from: "from-orange-200", to: "to-yellow-300", emoji: "🧘" },
    },
    {
      id: "img-44691",
      variant: "Inline 4:3 — #3",
      prompt:
        "Pile of dark chocolate squares with sea salt, macro, dramatic side light.",
      model: "imagen-3.medium",
      cost: 11.5,
      qualityScore: 0.82,
      generatedAt: "15.04.2026 13:05",
      day: "15.04",
      thumb: { from: "from-stone-300", to: "to-amber-400", emoji: "🍫" },
      similarity: {
        score: 0.93,
        matchedImageId: "img-40012",
        matchedTitle: "Slik velger du beste sjokoladen for hjertet",
        matchedDate: "18.02.2026",
        action: "auto-rejected",
      },
    },
    {
      id: "img-44685",
      variant: "Hero alt 1:1",
      prompt:
        "Wooden bowl of pumpkin seeds and almonds on linen, soft daylight, top-down.",
      model: "imagen-3.medium",
      cost: 10.75,
      qualityScore: 0.81,
      generatedAt: "13.04.2026 10:15",
      day: "13.04",
      thumb: { from: "from-amber-200", to: "to-yellow-400", emoji: "🥜" },
    },
  ],
  "art-8741": [
    {
      id: "img-44612",
      variant: "Hero 16:9",
      prompt:
        "Cosy bedroom at dusk with linen sheets, soft warm bedside lamp, calm scandinavian aesthetic.",
      model: "imagen-3.medium",
      cost: 15.5,
      qualityScore: 0.88,
      generatedAt: "23.04.2026 06:50",
      day: "23.04",
      thumb: { from: "from-indigo-200", to: "to-violet-300", emoji: "🛏️" },
    },
    {
      id: "img-44610",
      variant: "Inline 4:3 — #1",
      prompt:
        "Person reading paperback book under a soft reading lamp, warm hygge mood.",
      model: "imagen-3.medium",
      cost: 12.25,
      qualityScore: 0.85,
      generatedAt: "17.04.2026 21:30",
      day: "17.04",
      thumb: { from: "from-amber-100", to: "to-orange-200", emoji: "📖" },
    },
    {
      id: "img-44602",
      variant: "Hero alt 1:1",
      prompt:
        "Aerial of peaceful sleeping person under white duvet, top-down, daylight.",
      model: "imagen-3.medium",
      cost: 13.0,
      qualityScore: 0.86,
      generatedAt: "11.04.2026 09:00",
      day: "11.04",
      thumb: { from: "from-slate-200", to: "to-blue-200", emoji: "💤" },
    },
  ],
  "art-8722": [
    {
      id: "img-44520",
      variant: "Hero 16:9",
      prompt:
        "Glass jar of fermented vegetables (kimchi, sauerkraut, pickles) on kitchen counter, top-down.",
      model: "imagen-3.medium",
      cost: 14.75,
      qualityScore: 0.86,
      generatedAt: "19.04.2026 12:40",
      day: "19.04",
      thumb: { from: "from-rose-200", to: "to-orange-300", emoji: "🥬" },
    },
    {
      id: "img-44521",
      variant: "Inline 4:3 — #1",
      prompt:
        "Cross-section illustration of human gut microbiome, simplified scientific style, neutral colors.",
      model: "imagen-3.medium",
      cost: 13.5,
      qualityScore: 0.83,
      generatedAt: "19.04.2026 12:41",
      day: "19.04",
      thumb: { from: "from-pink-200", to: "to-rose-300", emoji: "🦠" },
      similarity: {
        score: 0.86,
        matchedImageId: "img-39884",
        matchedTitle: "Tarmflora forklart — alt du må vite",
        matchedDate: "07.02.2026",
        action: "manual-review",
      },
    },
    {
      id: "img-44514",
      variant: "Inline 4:3 — #2",
      prompt:
        "Bowl of greek yogurt with berries and honey, top-down, soft natural light.",
      model: "imagen-3.medium",
      cost: 11.25,
      qualityScore: 0.82,
      generatedAt: "15.04.2026 09:15",
      day: "15.04",
      thumb: { from: "from-rose-100", to: "to-pink-200", emoji: "🍯" },
    },
    {
      id: "img-44508",
      variant: "Hero alt 1:1",
      prompt:
        "Sourdough bread loaf with crispy crust on dark wooden board, dramatic side light.",
      model: "imagen-3.medium",
      cost: 12.0,
      qualityScore: 0.81,
      generatedAt: "09.04.2026 14:00",
      day: "09.04",
      thumb: { from: "from-amber-200", to: "to-orange-300", emoji: "🍞" },
    },
  ],
};

function pct(n: number, digits = 0) {
  return `${(n * 100).toFixed(digits)}%`;
}

function nok(n: number) {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    maximumFractionDigits: 0,
  }).format(n);
}

function TrendBadge({ value, inverse = false }: { value: number; inverse?: boolean }) {
  const positive = inverse ? value < 0 : value > 0;
  const Icon = value === 0 ? TrendingUp : positive ? TrendingUp : TrendingDown;
  const tone = value === 0
    ? "text-slate-500 bg-slate-100"
    : positive
      ? "text-emerald-700 bg-emerald-50"
      : "text-rose-700 bg-rose-50";
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>
      <Icon className="h-3 w-3" />
      {value > 0 ? "+" : ""}
      {value}%
    </span>
  );
}

type SortBy = "cost" | "roi";

export function ImageMetrics() {
  const [range, setRange] = useState<Range>("30d");
  const [sortBy, setSortBy] = useState<SortBy>("cost");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);

  const data =
    range === "7d" ? costSeries7d : range === "30d" ? costSeries30d : costSeries90d;

  const rangedArticles = scaleArticles(range);
  const sortedArticles = [...rangedArticles].sort((a, b) => {
    if (sortBy === "roi") {
      const roiA = a.revenue > 0 ? a.cost / a.revenue : Number.POSITIVE_INFINITY;
      const roiB = b.revenue > 0 ? b.cost / b.revenue : Number.POSITIVE_INFINITY;
      return roiB - roiA;
    }
    return b.cost - a.cost;
  });

  const totalCost = data.reduce((s, d) => s + d.cost, 0);
  const totalImages = data.reduce((s, d) => s + d.images, 0);
  const avgCostPerImage = totalCost / totalImages;
  const avgQuality = data.reduce((s, d) => s + d.quality, 0) / data.length;
  const avgWarnings = data.reduce((s, d) => s + d.warnings, 0) / data.length;
  const articleCount = RANGE_ARTICLE_COUNT[range];
  const trends = RANGE_TREND[range];

  const visibleArticles = selectedDay
    ? sortedArticles.filter((a) => a.activeDays.includes(selectedDay))
    : sortedArticles;

  const selectedArticle =
    selectedArticleId != null
      ? topArticles.find((a) => a.id === selectedArticleId) ?? null
      : null;
  const selectedGenerations =
    selectedArticleId != null
      ? articleGenerations[selectedArticleId] ?? []
      : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Top admin chrome */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <span className="font-semibold text-slate-900">MatrixCore</span>
            <span>/</span>
            <span>Innhold</span>
            <span>/</span>
            <span className="text-slate-900 font-medium" data-testid="text-breadcrumb-current">Dashbord</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
              data-testid="button-export"
            >
              <Download className="h-3.5 w-3.5" /> Eksport
            </button>
            <div className="h-7 w-7 rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700 flex items-center justify-center">
              MR
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Page header */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold text-slate-900" data-testid="text-page-title">
                Innhold-dashbord
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 text-violet-700 px-2 py-0.5 text-[11px] font-medium">
                <Sparkles className="h-3 w-3" /> Bilde-AI 2.0
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              Kost og kvalitet for bilder generert av Bilde-AI 2.0 pipelinen.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 text-xs"
              data-testid="tabs-range"
            >
              <button
                onClick={() => setRange("7d")}
                className={`px-3 py-1.5 rounded-[5px] font-medium transition ${
                  range === "7d"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                data-testid="tab-range-7d"
              >
                Siste 7 dager
              </button>
              <button
                onClick={() => setRange("30d")}
                className={`px-3 py-1.5 rounded-[5px] font-medium transition ${
                  range === "30d"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                data-testid="tab-range-30d"
              >
                Siste 30 dager
              </button>
              <button
                onClick={() => setRange("90d")}
                className={`px-3 py-1.5 rounded-[5px] font-medium transition ${
                  range === "90d"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                data-testid="tab-range-90d"
              >
                Siste 90 dager
              </button>
            </div>
            <button
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
              data-testid="button-filter"
            >
              <Filter className="h-3.5 w-3.5" /> Filter
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <KpiCard
            icon={<Coins className="h-4 w-4 text-amber-600" />}
            iconBg="bg-amber-50"
            label={`Bildekost (${RANGE_LABEL_SHORT[range]})`}
            value={nok(totalCost)}
            sub={`${totalImages} bilder · ${nok(avgCostPerImage)} per bilde`}
            trend={trends.cost}
            testId="card-total-cost"
            footnote="content_costs · image_generation_v2"
          />
          <KpiCard
            icon={<Gauge className="h-4 w-4 text-emerald-600" />}
            iconBg="bg-emerald-50"
            label="Snitt kvalitetsscore"
            value={avgQuality.toFixed(2)}
            sub={`Mål ≥ 0.80 — ${avgQuality >= 0.8 ? "innenfor mål" : "under mål"}`}
            trend={trends.quality}
            testId="card-avg-quality"
            footnote="image_log.qualityScore (0–1)"
          />
          <KpiCard
            icon={<ShieldAlert className="h-4 w-4 text-rose-600" />}
            iconBg="bg-rose-50"
            label="Andel similaritetsadvarsel"
            value={pct(avgWarnings, 1)}
            sub={
              avgWarnings > 0.1
                ? "Over terskel (>10%) — sjekk pipeline"
                : "Innenfor akseptabelt nivå"
            }
            trend={trends.warning}
            inverseTrend
            testId="card-warning-share"
            footnote="image_variants · similarity > 0.85"
            warning={avgWarnings > 0.1}
          />
          <KpiCard
            icon={<ImageIcon className="h-4 w-4 text-sky-600" />}
            iconBg="bg-sky-50"
            label="Snitt per artikkel"
            value={nok(totalCost / articleCount)}
            sub={`${articleCount} artikler i perioden`}
            trend={trends.perArticle}
            testId="card-cost-per-article"
            footnote="Kost / antall artikler"
          />
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {/* Quality trend (largest) */}
          <section
            className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5"
            data-testid="chart-quality-trend"
          >
            <div className="flex items-start justify-between mb-1">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Kvalitetstrend</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Snitt qualityScore per dag fra <code className="text-[11px] bg-slate-100 px-1 rounded">image_log</code>
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Kvalitet
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-slate-300" /> Mål 0.80
                </span>
              </div>
            </div>
            <div className="h-64 mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={{ stroke: "#e2e8f0" }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0.6, 1]}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => v.toFixed(2)}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid #e2e8f0",
                      fontSize: 12,
                    }}
                    formatter={(v: number) => v.toFixed(2)}
                  />
                  <Line
                    type="monotone"
                    dataKey="quality"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ r: 2, fill: "#10b981" }}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey={() => 0.8}
                    stroke="#cbd5e1"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Warning indicator card */}
          <section
            className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col"
            data-testid="card-similarity-warning"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Similaritetsadvarsler</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bilder med similarity &gt; 0.85
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  avgWarnings > 0.1
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                <AlertTriangle className="h-3 w-3" />
                {avgWarnings > 0.1 ? "Over terskel" : "OK"}
              </span>
            </div>
            <div className="mt-4 mb-2">
              <div className="text-3xl font-semibold text-slate-900" data-testid="text-warning-pct">
                {pct(avgWarnings, 1)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Snitt over {data.length} dager
              </div>
            </div>
            <div className="h-28 -mx-1">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 5, right: 0, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="warnGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="warnings"
                    stroke="#f43f5e"
                    strokeWidth={2}
                    fill="url(#warnGrad)"
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid #e2e8f0",
                      fontSize: 12,
                    }}
                    formatter={(v: number) => pct(v, 1)}
                    labelFormatter={(l) => `Dato ${l}`}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>
                Terskel satt til 10 % i pipeline-konfig. Bilder over advarsel sendes til
                manuell review før publisering.
              </span>
            </div>
          </section>
        </div>

        {/* Cost breakdown bar + top articles table */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <section
            className="lg:col-span-1 rounded-xl border border-slate-200 bg-white p-5"
            data-testid="chart-daily-cost"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Daglig bildekost</h2>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                  <MousePointerClick className="h-3 w-3 text-slate-400" />
                  Klikk en stolpe for å filtrere artikler til den dagen
                </p>
              </div>
              <Calendar className="h-4 w-4 text-slate-400" />
            </div>
            <div className="h-56 mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 10, right: 4, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    axisLine={{ stroke: "#e2e8f0" }}
                    tickLine={false}
                    interval={range === "7d" ? 0 : range === "30d" ? 2 : 6}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid #e2e8f0",
                      fontSize: 12,
                    }}
                    formatter={(v: number) => `${v} kr`}
                  />
                  <Bar
                    dataKey="cost"
                    radius={[3, 3, 0, 0]}
                    cursor="pointer"
                    onClick={(p: { day?: string }) => {
                      if (!p?.day) return;
                      setSelectedDay((cur) => (cur === p.day ? null : p.day!));
                    }}
                  >
                    {data.map((d) => (
                      <Cell
                        key={d.day}
                        fill={
                          selectedDay === d.day
                            ? "#0f172a"
                            : selectedDay
                              ? "#fde68a"
                              : "#f59e0b"
                        }
                        data-testid={`bar-day-${d.day}`}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="text-slate-500">Topp dag</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {nok(Math.max(...data.map((d) => d.cost)))}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Snitt/dag</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {nok(totalCost / data.length)}
                </div>
              </div>
            </div>
          </section>

          {/* Top 5 expensive articles */}
          <section
            className="lg:col-span-2 rounded-xl border border-slate-200 bg-white"
            data-testid="table-top-articles"
          >
            <div className="flex items-start justify-between p-5 pb-3 gap-4">
              <div>
                <h2
                  className="text-sm font-semibold text-slate-900"
                  data-testid="text-top-articles-title"
                >
                  Topp 5 artikler — kost vs. inntekt {RANGE_LABEL[range].toLowerCase()}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                  <MousePointerClick className="h-3 w-3 text-slate-400" />
                  Bildekost satt opp mot trafikk og inntekt — klikk en rad for å se hver bildegenerering
                  {range === "90d"
                    ? " (inkluderer forsinkede konverteringer)"
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div
                  className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 text-[11px]"
                  data-testid="tabs-sort"
                >
                  <button
                    onClick={() => setSortBy("cost")}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[5px] font-medium transition ${
                      sortBy === "cost"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    data-testid="tab-sort-cost"
                  >
                    <ArrowUpDown className="h-3 w-3" /> Kost
                  </button>
                  <button
                    onClick={() => setSortBy("roi")}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[5px] font-medium transition ${
                      sortBy === "roi"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    data-testid="tab-sort-roi"
                  >
                    <ArrowUpDown className="h-3 w-3" /> ROI
                  </button>
                </div>
                <button
                  className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                  data-testid="link-view-all-articles"
                >
                  Se alle <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>
            </div>
            {selectedDay && (
              <div
                className="mx-5 mb-3 flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                data-testid="banner-day-filter"
              >
                <div className="flex items-center gap-2">
                  <Filter className="h-3.5 w-3.5" />
                  <span>
                    Filtrert til <span className="font-semibold">{selectedDay}</span> —
                    viser {visibleArticles.length} av {sortedArticles.length} artikler med
                    aktivitet denne dagen
                  </span>
                </div>
                <button
                  onClick={() => setSelectedDay(null)}
                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                  data-testid="button-clear-day-filter"
                >
                  <X className="h-3 w-3" /> Fjern filter
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 border-y border-slate-100 bg-slate-50/60">
                    <th className="px-5 py-2 font-medium">Artikkel</th>
                    <th className="px-3 py-2 font-medium text-right">Kost</th>
                    <th className="px-3 py-2 font-medium text-right">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Eye className="h-3 w-3 opacity-60" /> Visninger
                      </span>
                    </th>
                    <th className="px-3 py-2 font-medium text-right">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <ShoppingCart className="h-3 w-3 opacity-60" /> Konv.
                      </span>
                    </th>
                    <th className="px-3 py-2 font-medium text-right">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <TrendingUpIcon className="h-3 w-3 opacity-60" /> Inntekt
                      </span>
                    </th>
                    <th className="px-3 py-2 font-medium text-right">
                      <button
                        onClick={() => setSortBy("roi")}
                        className={`inline-flex items-center gap-1 justify-end uppercase tracking-wide ${
                          sortBy === "roi" ? "text-slate-900" : "text-slate-500 hover:text-slate-900"
                        }`}
                        data-testid="header-sort-roi"
                      >
                        ROI <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-5 py-2 font-medium text-right">Advarsler</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleArticles.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-8 text-center text-xs text-slate-500"
                        data-testid="text-no-articles-for-day"
                      >
                        Ingen av topp-artiklene har generert bilder den{" "}
                        <span className="font-semibold">{selectedDay}</span>.
                      </td>
                    </tr>
                  )}
                  {visibleArticles.map((a) => {
                    const ratio = a.revenue > 0 ? a.cost / a.revenue : null;
                    return (
                      <tr
                        key={a.id}
                        onClick={() => setSelectedArticleId(a.id)}
                        className="group border-b border-slate-100 last:border-0 hover:bg-slate-50 cursor-pointer transition"
                        data-testid={`row-article-${a.id}`}
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-start gap-2.5">
                            <div className="h-8 w-8 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                              <FileText className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div
                                className="font-medium text-slate-900 truncate max-w-[260px]"
                                data-testid={`text-article-title-${a.id}`}
                              >
                                {a.title}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                                <span className="font-mono">{a.id}</span>
                                <span>·</span>
                                <span>{a.cluster}</span>
                                <span>·</span>
                                <span>{a.images} bilder</span>
                                <span>·</span>
                                <QualityPill score={a.avgQuality} />
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900"
                          data-testid={`text-article-cost-${a.id}`}
                        >
                          {nok(a.cost)}
                        </td>
                        <td
                          className="px-3 py-3 text-right tabular-nums text-slate-700"
                          data-testid={`text-article-views-${a.id}`}
                        >
                          {a.views.toLocaleString("nb-NO")}
                        </td>
                        <td
                          className="px-3 py-3 text-right tabular-nums text-slate-700"
                          data-testid={`text-article-conversions-${a.id}`}
                        >
                          {a.conversions.toLocaleString("nb-NO")}
                        </td>
                        <td
                          className="px-3 py-3 text-right tabular-nums font-medium text-slate-900"
                          data-testid={`text-article-revenue-${a.id}`}
                        >
                          {nok(a.revenue)}
                        </td>
                        <td
                          className="px-3 py-3 text-right"
                          data-testid={`text-article-roi-${a.id}`}
                        >
                          <RoiPill ratio={ratio} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {a.warnings === 0 ? (
                              <span className="text-[11px] text-slate-400">—</span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700"
                                data-testid={`badge-warnings-${a.id}`}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                {a.warnings}
                              </span>
                            )}
                            <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-500" />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 gap-3 flex-wrap">
              <span>
                Kilde: <code className="bg-slate-100 px-1 rounded">content_costs</code> +{" "}
                <code className="bg-slate-100 px-1 rounded">page_views</code> +{" "}
                <code className="bg-slate-100 px-1 rounded">orders</code>
              </span>
              <a
                href="#"
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                data-testid="link-pipeline-docs"
              >
                Pipeline-konfig <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </section>
        </div>
      </main>

      {selectedArticle && (
        <ArticleDrillDown
          article={selectedArticle}
          generations={selectedGenerations}
          onClose={() => setSelectedArticleId(null)}
        />
      )}
    </div>
  );
}

function ArticleDrillDown({
  article,
  generations,
  onClose,
}: {
  article: ArticleRow;
  generations: Generation[];
  onClose: () => void;
}) {
  const totalCost = generations.reduce((s, g) => s + g.cost, 0);
  const avgQuality =
    generations.length > 0
      ? generations.reduce((s, g) => s + g.qualityScore, 0) / generations.length
      : 0;
  const warnings = generations.filter((g) => g.similarity).length;

  return (
    <div
      className="fixed inset-0 z-40"
      data-testid="drawer-article-drilldown"
      role="dialog"
      aria-modal="true"
    >
      <button
        className="absolute inset-0 bg-slate-900/40"
        onClick={onClose}
        aria-label="Lukk"
        data-testid="overlay-drilldown"
      />
      <div className="absolute right-0 top-0 h-full w-full max-w-2xl bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Drawer header */}
        <div className="px-6 pt-5 pb-4 border-b border-slate-100">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 flex items-center gap-2">
                <span className="font-mono">{article.id}</span>
                <span>·</span>
                <span>{article.cluster}</span>
              </div>
              <h2
                className="mt-1 text-lg font-semibold text-slate-900 leading-snug"
                data-testid="text-drilldown-title"
              >
                {article.title}
              </h2>
            </div>
            <button
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
              data-testid="button-close-drilldown"
              aria-label="Lukk detaljvisning"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-4 gap-3">
            <DrawerStat
              label="Bilder"
              value={String(generations.length)}
              testId="stat-drawer-images"
            />
            <DrawerStat
              label="Total kost"
              value={nok(totalCost)}
              testId="stat-drawer-cost"
            />
            <DrawerStat
              label="Snitt kvalitet"
              value={avgQuality.toFixed(2)}
              tone={avgQuality >= 0.85 ? "good" : avgQuality >= 0.75 ? "warn" : "bad"}
              testId="stat-drawer-quality"
            />
            <DrawerStat
              label="Advarsler"
              value={warnings === 0 ? "0" : `${warnings}`}
              tone={warnings === 0 ? "good" : "bad"}
              testId="stat-drawer-warnings"
            />
          </div>
          <div className="mt-3 text-[11px] text-slate-400 font-mono">
            Kilde: image_log + image_variants for article_id={article.id}
          </div>
        </div>

        {/* Generations list */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3 bg-slate-50">
          {generations.length === 0 && (
            <div
              className="rounded-md border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500"
              data-testid="text-no-generations"
            >
              Ingen genereringer registrert for denne artikkelen.
            </div>
          )}
          {generations.map((g) => (
            <GenerationCard key={g.id} g={g} />
          ))}
        </div>

        {/* Drawer footer */}
        <div className="px-6 py-3 border-t border-slate-100 bg-white flex items-center justify-between text-[11px] text-slate-500">
          <span>
            Pipeline:{" "}
            <code className="bg-slate-100 px-1 rounded">image_generation_v2</code>
          </span>
          <a
            href="#"
            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
            data-testid="link-open-article"
          >
            Åpne artikkel <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}

function DrawerStat({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: string;
  tone?: "good" | "warn" | "bad";
  testId: string;
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-700"
      : tone === "warn"
        ? "text-amber-700"
        : tone === "bad"
          ? "text-rose-700"
          : "text-slate-900";
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div
        className={`mt-1 text-lg font-semibold tabular-nums ${toneClass}`}
        data-testid={testId}
      >
        {value}
      </div>
    </div>
  );
}

function GenerationCard({ g }: { g: Generation }) {
  return (
    <article
      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
      data-testid={`card-generation-${g.id}`}
    >
      <div className="flex">
        {/* Thumbnail */}
        <div
          className={`relative h-32 w-32 shrink-0 bg-gradient-to-br ${g.thumb.from} ${g.thumb.to} flex items-center justify-center`}
          data-testid={`thumb-${g.id}`}
        >
          <span className="text-4xl drop-shadow-sm select-none" aria-hidden>
            {g.thumb.emoji}
          </span>
          <span className="absolute bottom-1 left-1 rounded bg-black/40 px-1 py-0.5 text-[10px] font-mono text-white">
            {g.id}
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 min-w-0 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
                  data-testid={`text-variant-${g.id}`}
                >
                  <ImageIcon className="h-3 w-3" />
                  {g.variant}
                </span>
                <span className="text-[11px] text-slate-400 font-mono">{g.model}</span>
                <span className="text-[11px] text-slate-400">·</span>
                <span className="text-[11px] text-slate-500">{g.generatedAt}</span>
              </div>
              <p
                className="mt-1.5 text-xs text-slate-700 leading-relaxed line-clamp-2"
                data-testid={`text-prompt-${g.id}`}
                title={g.prompt}
              >
                <span className="text-slate-400">prompt:</span> {g.prompt}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span
                className="text-sm font-semibold text-slate-900 tabular-nums"
                data-testid={`text-gen-cost-${g.id}`}
              >
                {nok(g.cost)}
              </span>
              <QualityPill score={g.qualityScore} />
            </div>
          </div>

          <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
            <button
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 hover:bg-slate-50"
              data-testid={`button-copy-prompt-${g.id}`}
            >
              <Copy className="h-3 w-3" /> Kopier prompt
            </button>
            <button
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 hover:bg-slate-50"
              data-testid={`button-regen-${g.id}`}
            >
              <RefreshCw className="h-3 w-3" /> Regenerer
            </button>
          </div>
        </div>
      </div>

      {/* Similarity warning */}
      {g.similarity ? (
        <div
          className={`px-3 py-2 border-t text-xs flex items-start gap-2 ${
            g.similarity.action === "auto-rejected"
              ? "border-rose-100 bg-rose-50/60 text-rose-900"
              : "border-amber-100 bg-amber-50/60 text-amber-900"
          }`}
          data-testid={`warn-similarity-${g.id}`}
        >
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-medium">
              Similarity {(g.similarity.score * 100).toFixed(0)}% — over terskel 85%
              {g.similarity.action === "auto-rejected" && " · auto-avvist"}
              {g.similarity.action === "manual-review" && " · venter manuell review"}
            </div>
            <div className="mt-0.5 text-[11px] opacity-90 truncate">
              Lignet på{" "}
              <span className="font-mono">{g.similarity.matchedImageId}</span> i artikkelen{" "}
              <span className="italic">"{g.similarity.matchedTitle}"</span> ({g.similarity.matchedDate})
            </div>
          </div>
          <a
            href="#"
            className="shrink-0 inline-flex items-center gap-1 rounded border border-current/30 bg-white/70 px-1.5 py-0.5 text-[11px] font-medium hover:bg-white"
            data-testid={`link-matched-${g.id}`}
          >
            Vis match <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : (
        <div
          className="px-3 py-1.5 border-t border-slate-100 text-[11px] text-emerald-700 flex items-center gap-1.5"
          data-testid={`ok-similarity-${g.id}`}
        >
          <CheckCircle2 className="h-3 w-3" />
          Ingen similaritetsadvarsel
        </div>
      )}
    </article>
  );
}

function KpiCard({
  icon,
  iconBg,
  label,
  value,
  sub,
  trend,
  inverseTrend,
  testId,
  footnote,
  warning,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  sub: string;
  trend: number;
  inverseTrend?: boolean;
  testId: string;
  footnote: string;
  warning?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border bg-white p-5 ${
        warning ? "border-rose-200 ring-1 ring-rose-100" : "border-slate-200"
      }`}
      data-testid={testId}
    >
      <div className="flex items-center justify-between">
        <div className={`h-8 w-8 rounded-lg ${iconBg} flex items-center justify-center`}>
          {icon}
        </div>
        <TrendBadge value={trend} inverse={inverseTrend} />
      </div>
      <div className="mt-4">
        <div className="text-xs text-slate-500">{label}</div>
        <div
          className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums"
          data-testid={`text-${testId}-value`}
        >
          {value}
        </div>
        <div className="text-xs text-slate-500 mt-1">{sub}</div>
      </div>
      <div className="mt-3 pt-3 border-t border-slate-100 text-[10px] text-slate-400 font-mono truncate">
        {footnote}
      </div>
    </div>
  );
}

function RoiPill({ ratio }: { ratio: number | null }) {
  if (ratio === null || !isFinite(ratio)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
        —
      </span>
    );
  }
  const tone =
    ratio <= 0.05
      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100"
      : ratio <= 0.15
        ? "bg-lime-50 text-lime-700 ring-1 ring-lime-100"
        : ratio <= 0.5
          ? "bg-amber-50 text-amber-700 ring-1 ring-amber-100"
          : "bg-rose-50 text-rose-700 ring-1 ring-rose-100";
  const label =
    ratio <= 0.05
      ? "Sterk"
      : ratio <= 0.15
        ? "OK"
        : ratio <= 0.5
          ? "Svak"
          : "Tap";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${tone}`}
    >
      <span>{pct(ratio, ratio < 0.1 ? 1 : 0)}</span>
      <span className="text-[10px] opacity-70">· {label}</span>
    </span>
  );
}

function QualityPill({ score }: { score: number }) {
  const tone =
    score >= 0.85
      ? "bg-emerald-50 text-emerald-700"
      : score >= 0.75
        ? "bg-amber-50 text-amber-700"
        : "bg-rose-50 text-rose-700";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${tone}`}
    >
      <Gauge className="h-3 w-3" />
      {score.toFixed(2)}
    </span>
  );
}

export default ImageMetrics;

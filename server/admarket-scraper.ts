import type { Browser, Page } from "puppeteer";

export interface AdmarketCampaignData {
  campaignName: string;
  impressions: number;
  clicks: number;
  ctr: string;
  spend: number;
  periodStart: string;
  periodEnd: string;
}

export interface AdmarketScrapeResult {
  success: boolean;
  campaigns: AdmarketCampaignData[];
  error?: string;
  scrapedAt: string;
}

async function launchBrowser(): Promise<Browser> {
  const puppeteer = await import("puppeteer");
  return puppeteer.default.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--single-process",
    ],
    timeout: 30000,
  });
}

async function loginToAdmarket(page: Page, username: string, password: string): Promise<boolean> {
  try {
    await page.goto("https://admarket.no/login", {
      waitUntil: "networkidle2",
      timeout: 30000,
    });

    await page.waitForSelector('input[type="email"], input[name="email"], input[name="username"], #email, #username', { timeout: 15000 });

    const emailSelector = await page.$('input[type="email"]') || await page.$('input[name="email"]') || await page.$('input[name="username"]') || await page.$('#email') || await page.$('#username');
    if (!emailSelector) {
      throw new Error("Kunne ikke finne e-post/brukernavn-feltet på innloggingssiden");
    }
    await emailSelector.type(username, { delay: 50 });

    const passwordSelector = await page.$('input[type="password"]') || await page.$('input[name="password"]') || await page.$('#password');
    if (!passwordSelector) {
      throw new Error("Kunne ikke finne passordfeltet på innloggingssiden");
    }
    await passwordSelector.type(password, { delay: 50 });

    const submitButton = await page.$('button[type="submit"]') || await page.$('input[type="submit"]') || await page.$('.login-button') || await page.$('[data-testid="login-button"]');
    if (submitButton) {
      await submitButton.click();
    } else {
      await page.keyboard.press("Enter");
    }

    await page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 });

    const currentUrl = page.url();
    const isLoggedIn = !currentUrl.includes("/login") && !currentUrl.includes("/sign-in");

    if (!isLoggedIn) {
      const errorEl = await page.$('.error-message, .alert-danger, [role="alert"]');
      if (errorEl) {
        const errorText = await page.evaluate((el: Element) => el.textContent, errorEl);
        throw new Error(`Innlogging feilet: ${errorText?.trim() || "ukjent feil"}`);
      }
      throw new Error("Innlogging ser ut til å ha feilet — ble omdirigert tilbake til innloggingssiden");
    }

    return true;
  } catch (error: any) {
    throw new Error(`Innlogging feilet: ${error.message}`);
  }
}

async function scrapeCampaignData(page: Page): Promise<AdmarketCampaignData[]> {
  const campaigns: AdmarketCampaignData[] = [];

  try {
    const campaignUrls = [
      "https://admarket.no/campaigns",
      "https://admarket.no/dashboard",
      "https://admarket.no/kampanjer",
    ];

    let navigated = false;
    for (const url of campaignUrls) {
      try {
        await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
        navigated = true;
        break;
      } catch {
        continue;
      }
    }

    if (!navigated) {
      throw new Error("Kunne ikke navigere til kampanjeoversikten");
    }

    await page.waitForSelector("table, .campaign-list, .campaigns-table, [data-campaign]", { timeout: 15000 }).catch(() => {});

    const tableData = await page.evaluate(() => {
      const rows: Array<Record<string, string>> = [];

      const tables = document.querySelectorAll("table");
      for (const table of tables) {
        const headers: string[] = [];
        const headerCells = table.querySelectorAll("thead th, thead td, tr:first-child th, tr:first-child td");
        headerCells.forEach((cell) => {
          headers.push((cell.textContent || "").trim().toLowerCase());
        });

        const bodyRows = table.querySelectorAll("tbody tr, tr:not(:first-child)");
        bodyRows.forEach((row) => {
          const cells = row.querySelectorAll("td");
          if (cells.length >= 3) {
            const rowData: Record<string, string> = {};
            cells.forEach((cell, idx) => {
              const key = headers[idx] || `col_${idx}`;
              rowData[key] = (cell.textContent || "").trim();
            });
            rows.push(rowData);
          }
        });
      }

      if (rows.length === 0) {
        const campaignCards = document.querySelectorAll("[data-campaign], .campaign-card, .campaign-row, .campaign-item");
        campaignCards.forEach((card) => {
          const name = card.querySelector(".campaign-name, .name, h3, h4, [data-campaign-name]");
          const stats = card.querySelectorAll(".stat, .metric, .kpi, [data-metric]");
          const rowData: Record<string, string> = {};
          if (name) rowData["campaign"] = (name.textContent || "").trim();
          stats.forEach((stat, idx) => {
            rowData[`stat_${idx}`] = (stat.textContent || "").trim();
          });
          if (Object.keys(rowData).length > 0) rows.push(rowData);
        });
      }

      return rows;
    });

    for (const row of tableData) {
      const campaign = parseCampaignRow(row);
      if (campaign) {
        campaigns.push(campaign);
      }
    }
  } catch (error: any) {
    throw new Error(`Kunne ikke hente kampanjedata: ${error.message}`);
  }

  return campaigns;
}

function parsePeriod(raw: string): { periodStart: string; periodEnd: string } {
  const today = new Date().toISOString().split("T")[0];
  if (!raw) return { periodStart: today, periodEnd: today };

  const datePattern = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/g;
  const dates: string[] = [];
  let match;
  while ((match = datePattern.exec(raw)) !== null) {
    const day = match[1].padStart(2, "0");
    const month = match[2].padStart(2, "0");
    const year = match[3].length === 2 ? `20${match[3]}` : match[3];
    dates.push(`${year}-${month}-${day}`);
  }

  if (dates.length === 0) {
    const isoPattern = /(\d{4})-(\d{2})-(\d{2})/g;
    let isoMatch;
    while ((isoMatch = isoPattern.exec(raw)) !== null) {
      dates.push(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`);
    }
  }

  if (dates.length >= 2) {
    return { periodStart: dates[0], periodEnd: dates[1] };
  }
  if (dates.length === 1) {
    return { periodStart: dates[0], periodEnd: dates[0] };
  }

  return { periodStart: today, periodEnd: today };
}

function parseCampaignRow(row: Record<string, string>): AdmarketCampaignData | null {
  const nameKeys = ["kampanje", "campaign", "navn", "name", "kampanjenavn", "campaign_name", "col_0"];
  const impressionKeys = ["visninger", "impressions", "imp", "views", "col_1"];
  const clickKeys = ["klikk", "clicks", "click", "col_2"];
  const ctrKeys = ["ctr", "click-through", "klikkrate", "col_3"];
  const spendKeys = ["forbruk", "spend", "cost", "kostnad", "budget", "col_4"];
  const periodKeys = ["periode", "period", "dato", "date", "tidsrom", "daterange", "col_5"];

  const findValue = (keys: string[]): string => {
    for (const key of keys) {
      for (const [rowKey, value] of Object.entries(row)) {
        if (rowKey.toLowerCase().includes(key)) {
          return value;
        }
      }
    }
    return "";
  };

  const campaignName = findValue(nameKeys);
  if (!campaignName) return null;

  const parseNumber = (val: string): number => {
    if (!val) return 0;
    const cleaned = val
      .replace(/\s/g, "")
      .replace(/[^\d.,\-]/g, "")
      .replace(/\.(?=.*[.,])/g, "")
      .replace(",", ".");
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : Math.round(num);
  };

  const periodRaw = findValue(periodKeys);
  const { periodStart, periodEnd } = parsePeriod(periodRaw);

  return {
    campaignName,
    impressions: parseNumber(findValue(impressionKeys)),
    clicks: parseNumber(findValue(clickKeys)),
    ctr: findValue(ctrKeys) || "0",
    spend: parseNumber(findValue(spendKeys)),
    periodStart,
    periodEnd,
  };
}

export async function scrapeAdmarketData(): Promise<AdmarketScrapeResult> {
  const username = process.env.ADMARKET_USERNAME;
  const password = process.env.ADMARKET_PASSWORD;

  if (!username || !password) {
    return {
      success: false,
      campaigns: [],
      error: "Mangler ADMARKET_USERNAME og/eller ADMARKET_PASSWORD i miljøvariabler. Legg til disse i Secrets-panelet.",
      scrapedAt: new Date().toISOString(),
    };
  }

  let browser: Browser | null = null;

  try {
    browser = await launchBrowser();
    const page = await browser.newPage();

    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    );
    await page.setViewport({ width: 1920, height: 1080 });

    await loginToAdmarket(page, username, password);
    console.log("[AdmarketScraper] Innlogging vellykket");

    const campaigns = await scrapeCampaignData(page);
    console.log(`[AdmarketScraper] Hentet ${campaigns.length} kampanje(r)`);

    return {
      success: true,
      campaigns,
      scrapedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    console.error("[AdmarketScraper] Feil:", error.message);
    return {
      success: false,
      campaigns: [],
      error: error.message,
      scrapedAt: new Date().toISOString(),
    };
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
  }
}

// Task #539 — Bundle-entry for den frittstående Ditt Produkt-fronten.
//
// All faktisk logikk lever i `./storefront-server`. Denne fila
// eksisterer KUN slik at esbuild har en entry-point som starter serveren
// uten side-effekter ved import (testene importerer
// `createStorefrontApp` fra biblioteket og forventer å ikke spinne opp
// en HTTP-server).
//
// I produksjon kjøres bundlen direkte:
//   NODE_ENV=production node dist/storefront-royal-tan.cjs

import { startStorefrontServer } from "./storefront-server";

startStorefrontServer();

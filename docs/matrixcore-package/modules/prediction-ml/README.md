# Prediction & ML

TensorFlow.js neural network for conversion prediction using a 14-dimensional feature vector, dropout analyzer with 6 hypothesis categories, auto-tuning engine, cold-start strategy, and RFM customer segmentation.

## Depends On

- Core (database, storage, auth, scheduler)
- Analytics & Tracking (visitor behavioral data for model training)

## Files Included

### Server

- `server/prediction-engine.ts` — TensorFlow.js neural network for conversion prediction. 14-dim feature vector, min-max normalization with persisted scalers, Dense layers with sigmoid output, k-means clustering for visitor segmentation, automatic retraining.
- `server/dropout-analyzer.ts` — Analyzes non-converting visitors to generate actionable hypotheses across 6 categories. Builds converting profile and compares dropout behavior.
- `server/auto-tuning.ts` — Auto-tuning engine that adjusts system parameters based on performance data
- `server/cold-start-strategy.ts` — Handles prediction when insufficient training data is available
- `server/rfm-engine.ts` — RFM (Recency, Frequency, Monetary) customer segmentation engine
- `server/routes/prediction.ts` — ML model status, visitor clusters, conversion prediction endpoints
- `server/routes/driftsleder.ts` — Operations manager AI chat with full system context

### Client

- `client/src/components/admin/DriftslederChat.tsx` — Operations manager chat interface
- `client/src/components/admin/YtelseDashboard.tsx` — Performance dashboard with ML insights

## Environment Variables

| Variable | Description |
|----------|-------------|
| — | No additional environment variables required. Uses Core database configuration. |

### Dependencies

This module requires the `@tensorflow/tfjs-node` npm package for neural network operations.

```bash
npm install @tensorflow/tfjs-node
```

## Setup

1. Ensure the Core module and Analytics & Tracking module are installed and configured.
2. Install TensorFlow.js:
   ```bash
   npm install @tensorflow/tfjs-node
   ```
3. Copy the server files into `server/` and client files into `client/src/`.
4. Register the prediction and driftsleder route modules in `server/routes.ts`.
5. The scheduler (from Core) automatically triggers model retraining when data thresholds are met.
6. On first deployment with no data, the cold-start strategy provides reasonable defaults until sufficient training data is collected.

## Features

- **Neural Network Conversion Prediction**
  - 14-dimensional feature vector: total pages, total time, max/avg scroll depth, CTA clicks, exit intents, form interactions, pages before checkout, content depth, device type, traffic source, visit count, time of day, funnel depth
  - Min-max normalization with persisted scalers
  - Dense layers with sigmoid output for binary classification
  - Model versions tracked in `ml_model_versions` table
  - Automatic retraining triggered by scheduler

- **Dropout Analyzer** (6 hypothesis categories)
  - `pris_usikkerhet` — Reached checkout but left (price doubt)
  - `resultat_tvil` — Read ingredients but not reviews (results doubt)
  - `informasjon_mangel` — Low content depth, didn't explore
  - `checkout_friksjon` — Started checkout form but abandoned
  - `logistikk_bekymring` — Didn't view practical info pages
  - `generell_avhopp` — Default category
  - Links to `hypothesis_performance` for loop-closing (did retargeting work?)

- **Auto-Tuning Engine** — Adjusts system parameters based on performance metrics
- **Cold-Start Strategy** — Provides reasonable prediction defaults before sufficient data is collected
- **RFM Customer Segmentation** — Recency, Frequency, Monetary value scoring for customer segments
- **K-Means Visitor Clustering** — Named and described clusters (e.g., "High-intent researchers", "Bouncing mobile visitors")
- **Operations Manager Chat** — AI chat interface with full system context for operational insights
- **Performance Dashboard** — ML model status, cluster visualization, prediction metrics

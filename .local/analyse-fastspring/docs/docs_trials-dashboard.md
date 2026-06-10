# Trials dashboard

Analyze trial performance, conversion rates, and lifecycle trends.

The **Trials** dashboard provides a focused view of your trial subscription performance. Use this data to track signup volume, monitor conversion rates, and identify at which stage of the lifecycle users are dropping off.

> **Note:** Unlike other dashboards, the **Key Metrics (KPIs)** tiles at the top of this page are **not** affected by the date or product filters selected. Filters only apply to the charts and graphs below the KPI section.

<div class="spacer-md" />

## Key metrics (KPIs)

The top section displays cumulative, lifetime metrics for your trial products.

| Metric                         | Definition                                                                                               | Calculation / Logic                                                 |
| :----------------------------- | :------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| **Current Active Trials**      | The count of unique trial subscriptions currently active (as of now).                                    | Count of active trials. Includes all trial types.                   |
| **Average Active Trial Days**  | The average number of days a trial subscription remains active before converting, cancelling, or ending. | Includes all active trial subscriptions and types.                  |
| **Lifetime Conversion Rate**   | The percentage of all trial subscriptions that successfully converted to a paid subscription.            | `(Converted Trial Subscriptions ÷ Total Trial Subscriptions) × 100` |
| **Lifetime Cancellation Rate** | The percentage of all trial subscriptions that were canceled by the user.                                | `(Canceled Trial Subscriptions ÷ Total Trial Subscriptions) × 100`  |

<div class="spacer-md" />

## Trial volume and segmentation

These widgets help you understand the volume of incoming trials and which products are most popular.

> **Interaction Tip:** You can click on the colored legend items in these charts to hide or show specific data series.

<Cards columns={2}>
  <Card title="Trial Signups" icon="fa-chart-line">
    A line chart tracking the total number of trial subscriptions activated daily over the selected timeframe.
    * **Legend Categories:** The chart uses distinct colors to differentiate between trial types: **Paid trial**, **Trial with payment**, and **Trial without payment**.
  </Card>

  <Card title="Trial Activations by Type" icon="fa-chart-pie">
    A donut chart breaking down your total trial volume by the specific trial model.
    * **Legend Categories:** Segments are colored by trial type: **Paid trial**, **Trial with payment**, and **Trial without payment**.
  </Card>

  <Card title="Top 10 Trial Activations by Product" icon="fa-list-ol">
    A horizontal bar chart ranking your top 10 products by trial activation volume. The bars are colored by trial type: **Paid trial**, **Trial with payment**, and **Trial without payment**.
  </Card>

  <Card title="Trial Activations by Country" icon="fa-globe-americas">
    A map visualization showing where your trial users are located. Hover over a region to see the specific activation count.
  </Card>
</Cards>

<div class="spacer-md" />

## Historical trends (Prior 6 Months)

These charts provide a fixed look at the last six months of performance to identify recent trends.

<Cards columns={2}>
  <Card title="Trial Cancellations" icon="fa-ban">
    **Trial Cancellations for Prior 6 Months.**
    A bar chart showing the total number of trials canceled in each of the last six months. Use this to spot spikes in churn that might correlate with pricing changes or technical issues.
  </Card>

  <Card title="Trial Conversions" icon="fa-check-circle">
    **Trial Conversions for Prior 6 Months.**
    A bar chart showing the total number of trials that successfully converted in each of the last six months.
  </Card>
</Cards>

<div class="spacer-md" />

## Lifecycle and outcomes

Analyze the end-state of your trial subscriptions.

<Cards columns={2}>
  <Card title="Trial Subscriptions Lifecycle" icon="fa-sync">
    A horizontal stacked bar chart showing the distribution of trial outcomes. The legend distinguishes between four differently colored states:
    * **Converted:** The user purchased a full subscription.
    * **Ended:** The trial expired without conversion.
    * **Canceled:** The user manually canceled the trial.
    * **Active:** The trial is currently in progress.
  </Card>

<Card title="Conversion Rate by Trial Type and Plan Term" icon="fa-chart-pie">
    A sunburst chart displaying a hierarchy of conversion data using colored segments.
    * **Center Circle:** Displays the total percentage of trial subscriptions that ultimately converted.
    * **Inner Ring (Trial Type):** Breaks down the total conversions by the trial origin (e.g., Paid trial vs. Free trial).
    * **Outer Ring (Plan Term):** Further segments the data by the resulting subscription term chosen (e.g., Monthly vs. Weekly).
  </Card>
</Cards>
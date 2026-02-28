-- Migrasjon: Konverter alle monetære verdier fra øre til kroner
-- Kjøres mot dev- og produksjonsdatabase
-- Heltallsdivisjon (floor) bevarer integer-typen

BEGIN;

-- Ordrer: order_value fra øre til kroner
UPDATE orders SET order_value = order_value / 100 WHERE order_value > 1000;

-- Konverteringer: value fra øre til kroner
UPDATE conversions SET value = value / 100 WHERE value IS NOT NULL AND value > 1000;

-- Innholdskostnader: amount_nok fra øre til kroner
UPDATE content_costs SET amount_nok = amount_nok / 100 WHERE amount_nok IS NOT NULL AND amount_nok > 1000;

-- Annonsekampanjer: budget, total_spend, total_revenue fra øre til kroner
UPDATE ad_campaigns
SET budget = CASE WHEN budget > 1000 THEN budget / 100 ELSE budget END,
    total_spend = CASE WHEN total_spend > 1000 THEN total_spend / 100 ELSE total_spend END,
    total_revenue = CASE WHEN total_revenue > 1000 THEN total_revenue / 100 ELSE total_revenue END
WHERE budget > 1000 OR total_spend > 1000 OR total_revenue > 1000;

-- Annonsevarianter: spend, revenue, cpa, cpm
UPDATE ad_creative_variants
SET spend = CASE WHEN spend > 1000 THEN spend / 100 ELSE spend END,
    revenue = CASE WHEN revenue > 1000 THEN revenue / 100 ELSE revenue END,
    cpa = CASE WHEN cpa > 1000 THEN cpa / 100 ELSE cpa END,
    cpm = CASE WHEN cpm > 1000 THEN cpm / 100 ELSE cpm END
WHERE spend > 1000 OR revenue > 1000 OR cpa > 1000 OR cpm > 1000;

-- Ytelsessnapshots: spend, revenue, cpa, cpm
UPDATE ad_performance_snapshots
SET spend = CASE WHEN spend > 1000 THEN spend / 100 ELSE spend END,
    revenue = CASE WHEN revenue > 1000 THEN revenue / 100 ELSE revenue END,
    cpa = CASE WHEN cpa > 1000 THEN cpa / 100 ELSE cpa END,
    cpm = CASE WHEN cpm > 1000 THEN cpm / 100 ELSE cpm END
WHERE spend > 1000 OR revenue > 1000 OR cpa > 1000 OR cpm > 1000;

-- Rekalkuler customer.total_revenue basert på kun fullførte ordrer
UPDATE customers SET total_revenue = COALESCE(
  (SELECT SUM(o.order_value) FROM orders o WHERE o.phone = customers.phone AND o.status = 'completed'), 0
);

COMMIT;

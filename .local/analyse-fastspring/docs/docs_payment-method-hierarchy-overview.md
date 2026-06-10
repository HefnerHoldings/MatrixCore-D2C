# Payment hierarchy

Learn how FastSpring orders and pre-selects the best payment option in your checkout based on device and region.

FastSpring’s payment hierarchy is a built-in, multi-tiered ruleset that automatically selects and pre-selects the optimal payment option for each customer. This guide explains what it is, how it works at a high level, and how it benefits your store.

<div class="spacer-sm" />

<Cards columns={1}>
  <Card title="Limited Availability — Contact Support to Enable" icon="fa-headset" iconColor="#ff9950">
    Payment hierarchy is not enabled by default. [Contact FastSpring Support](https://community.fastspring.com/s/) to enable it for your store.
  </Card>
</Cards>

<div class="spacer-sm" />

## What is payment hierarchy?

A payment hierarchy layers sets of rules to surface the fastest, most familiar payment option for each customer. Sellers do not need to configure anything; FastSpring automatically handles it behind the scenes.

<div class="spacer-sm" />

## How it works

FastSpring evaluates each checkout in three steps:

1. **Device detection**\
   On Apple devices, Apple Pay is placed first.
2. **Regional preferences**\
   For new or anonymous customers, FastSpring detects country (via IP or account data) and surfaces the most popular local method (for example, iDEAL in the Netherlands or Pix in Brazil).

> **Coming soon...**
>
> Most-recently-used (MRU): For returning customers with saved payment details, FastSpring pre-selects their last-used method to skip extra clicks.

If none of these conditions apply, the checkout defaults to your default payment method.

<div class="spacer-sm" />

## Seller benefits

* **Faster checkouts**\
  One-tap wallets and pre-selected favorite methods reduce friction.
* **Higher conversions**\
  Customers see the payment option they trust most right away.
* **Seamless experience**\
  Decision fatigue is reduced by pre-selecting the optimal option while still showing alternative payment methods.
# Configure renewal settings

Learn how to configure your checkout settings for manual and automatic subscription renewals.

> **Limited availability:** This feature is currently in beta and available to a limited group of users. We're rolling it out gradually and will expand access in future releases.

<div class="spacer-md" />

The option to switch between manual and automatic renewal gives you and your customers flexibility to move subscriptions from manual renewal to automatic renewal, or back again. This reduces missed renewals, improves retention, and gives customers more control over how and when they pay.

<div class="spacer-md" />

## Configure renewal settings

Configure your checkout settings to allow customers to switch between manual and automatic subscription renewals.

### Web checkout

1. In the FastSpring app, go to **Checkouts** > **Web Checkouts** > **Settings** > **General Settings**.
2. Under **Customer Information**, configure the following settings:

<div class="spacer-sm" />

<Accordion title="Auto/Manual subscription renewal at initial checkout" icon="fa-cart-shopping">
  <div class="spacer-sm" />

This setting controls how payment details are saved when the customer first purchases a subscription.

* **Allow, Opt-Out:** Payment details are saved by default; customers can opt out during purchase.
* **Allow, Opt-In:** Payment details are not saved by default; customers can opt in during purchase.

> **Note:** This setting only applies at the first purchase. Future renewals follow the subscription renewal setting below.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Auto/Manual subscription renewal at subscription renewal" icon="fa-rotate">
  <div class="spacer-sm" />

This setting controls whether existing subscriptions default to automatic or manual pay at renewal.

* **Allow, Opt-Out:** Renewals are auto pay by default; customers can disable auto pay.
* **Allow, Opt-In:** Renewals are manual by default; customers can enable auto pay.

> **Note:** This setting only applies after the first purchase. Initial checkout behavior is controlled separately above.

  <div class="spacer-sm" />
</Accordion>

3. Click **Save**.

<div class="spacer-md" />

### Popup checkout

1. In the FastSpring app, go to **Checkouts** > **Popup Checkouts** > **Settings** > **Checkout**.
2. Under **Customer Information**, configure the following setting:

<div class="spacer-sm" />

<Accordion title="Save Payment Method for Auto Subscription Renewals" icon="fa-credit-card">
  <div class="spacer-sm" />

Controls whether customers' payment details are saved automatically in popup checkout flows.

* **Do not allow:** Subscription customers cannot opt out of saving their payment method (always auto pay).
* **Allow, Opt-Out:** Payment details are saved by default; customers can opt out during purchase.
* **Allow, Opt-In:** Payment details are not saved by default; customers can opt in during purchase.

> **Note:** For one-time product purchases, customers will always have the option to opt out of saving their payment method.

  <div class="spacer-sm" />
</Accordion>

3. Click **Save**.

<div class="spacer-sm" />

> **Limitations:**
>
> * Manual renewal does not apply to managed subscriptions.
> * Bundles with subscriptions will not renew automatically.

<div class="spacer-md" />

## Customer experience in the Account Management Portal

After you configure your renewal settings, customers manage their subscriptions from the **Subscriptions** tab on the **Active Subscriptions** page in the Account Management Portal (AMP).

<Image align="center" border={true} src="https://files.readme.io/b1ba7e84019ec6596ffa2fca1f0d3dacd083542fbb81e0cc45a83460e78a0cb1-amp_active-subscriptions.png" className="border" />

<div class="spacer-sm" />

<Cards columns={2}>
  <Card title="Manual renewal subscriptions" icon="fa-user-clock">
    For subscriptions set to manual renewal, customers have the following options:

```
1. Click the **Pay Now** button to complete payment for the current renewal only.
2. Click the **Manage** dropdown to:
   * **Update payment method**: Replace or edit the payment method on file. (This will save the method for future renewals).
   * **Cancel subscription**: End the subscription according to your store's cancellation rules.
   * **Modify subscription**: Change details such as quantity or plan.
   * **Generate renewal invoice**: Create an invoice to pay manually.
```

  </Card>

  <Card title="Automatic renewal subscriptions" icon="fa-rotate">
    For subscriptions set to automatic renewal, customers have the following options:

```
1. Click the **Manage** dropdown to:
   * **Update payment method**: Replace or edit the payment method on file.
   * **Cancel subscription**: End the subscription.
   * **Modify subscription**: Change details such as quantity or plan.
   * **Generate proforma invoice**: Create a proforma invoice for review.
2. Click the **Disable** link to switch from automatic back to manual renewal.
```

  </Card>
</Cards>

> **Note:** RBI regulations require all India-issued cards to use manual renewal. Subscriptions with India-issued cards are automatically set to manual renewal.

<div class="spacer-md" />

## Automate renewal settings via API

Developers can toggle between manual and automatic renewal programmatically. Send a POST request to the [/subscriptions](https://developer.fastspring.com/reference/update-a-subscription) endpoint with your subscription ID and `"manualRenew": "true"` to turn off automatic renewals. See the endpoint URL and sample payload below.

<div class="spacer-sm" />

**Endpoint:** `POST` [https://api.fastspring.com/subscriptions](https://developer.fastspring.com/reference/update-a-subscription)

**Request body:**\
Replace `your-subscription-ID` with your subscription's ID:

```json
{
  "subscriptions": [
    {
      "subscription": "your-subscription-ID",
      "manualRenew": "true"
    }
  ]
}
```

If you subscribe to the `subscription.updated` webhook, you can confirm that the `autoRenew` flag is now set to `false`.
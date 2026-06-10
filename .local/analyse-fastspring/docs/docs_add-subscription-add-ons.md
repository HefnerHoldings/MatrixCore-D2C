# Add subscription add-ons

Learn how to attach and configure add-on offers for a subscription.

Use subscription add-ons to present optional charges alongside a subscription in your checkout. When a customer adds an add-on, FastSpring includes its cost in every future rebill. There are two add-on types:

<div class="spacer-sm" />

<Cards columns={2}>
  <Card title="Single-Choice" icon="fa-circle-dot">
    Display multiple add-on choices to the customer at checkout; the customer may select only **one**.
  </Card>

  <Card title="Multiple-Choice" icon="fa-square-check">
    Display multiple add-on choices; the customer may select **any number** of add-ons.
  </Card>
</Cards>

Each add-on adopts the parent subscription's rebill frequency. Customers pay for the subscription and all selected add-ons on each billing cycle.

<div class="spacer-md" />

## Create subscription add-ons

In the FastSpring app, follow these steps:

1. Go to **Catalog** > **Subscription Plans** and select the subscription you want to update.
2. In **Add-Ons & Related Offers** section, click **+ Add New** > **Subscription Add-Ons**. The **Add Subscription Add-ons** modal opens.
3. Choose **Single choice add-on** or **Multiple choice add-on**.
4. (Optional) Select the **Require Selection** checkbox to force customers to choose an add-on at checkout.
5. (Optional) Select the **Inherit Quantity** checkbox to match the subscription quantity to the add-ons.
   > **Example:** If a customer purchases 3 subscriptions, FastSpring will automatically add 3 add-ons to their cart.
6. (Optional) Under **Display**, enter a customer-facing title to use when the products are shown together as a group or list.
7. Choose a **Placement** number from the dropdown to control the order in which subscription add-ons appear at checkout. This setting only applies if you configure two or more add-ons for the subscription.
8. In **Products**, type the product path(s) for your add-on(s).
9. Click **Save**.

Your add-on now appears under **Add-Ons & Related Offers**. Use **Edit** to adjust settings; changes apply only to future purchases.
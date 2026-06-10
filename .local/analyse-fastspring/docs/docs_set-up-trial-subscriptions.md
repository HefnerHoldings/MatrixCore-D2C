# Set up trial subscriptions

Learn how to create and configure trial subscriptions for your products.

Offer free or discounted trial periods so customers can experience your subscription before full billing starts. During the trial, FastSpring applies the trial price (whether free or discounted) for the specified number of billing periods. Customers can review their upcoming charges under **Subscription Terms** at checkout and later in their account management portal.

<div class="spacer-md" />

## About trial options

Before users pick a trial type, decide how you want customers to experience the free or discounted period. You can let them start without a card and add payment later, collect payment details upfront but defer charging, or charge a reduced rate for a limited time before the full price kicks in.

<div class="spacer-sm" />

<Cards columns={3}>
  <Card title="Trial without payment" icon="fa-user">
    Customers provide their name and email only.

```
In the account management portal, they can add a payment method and choose **Pay now** to convert immediately or **Pay later** to convert at the end of the trial.
```

  </Card>

  <Card title="Trial with payment" icon="fa-credit-card">
    Collect payment details at sign-up so FastSpring can charge the saved method when the trial ends.
  </Card>

  <Card title="Paid trial" icon="fa-tag">
    Offer a discounted rate for a set time. After the trial, FastSpring charges the full subscription price using the saved payment method.
  </Card>
</Cards>

<div class="spacer-md" />

## Configure trial periods

When you add a free trial period to your subscription, you have the option to have FastSpring collect payment information at checkout and automatically charge the customer when the free trial ends.

Customers will receive reminder notifications before the trial expires, along with instructions on how to provide a payment method if one has not already been collected.

To configure your subscription trial settings, follow these steps in the FastSpring app:

1. Go to **Catalog** > **Subscription Plans**.
2. [Create a new subscription](https://fastspring.com/docs/create-a-subscription/) or select one to edit.
3. On the subscription details page, go to the **Pricing** section and click **Edit**. The **Edit Subscription Pricing** modal opens.
4. Under **Trial length**, enter the number of trial days.
5. In **Trial price**, choose:
   * **Free trial** + **No** to start without collecting payment.
   * **Free trial** + **Yes** to collect payment method (charged at trial end).
   * **Paid trial** and enter the trial price.
6. Click **Save**.

<div class="spacer-md" />

## Edit reactivation period

Let your customers restart an expired trial within a set window instead of losing access forever. By default, the reactivation window is **30 days**, but you can extend it up to **90 days** in the FastSpring app.

To adjust this setting, follow these steps in the FastSpring app:

1. Go to **Catalog** > **Subscription Plans** and select the subscription you want to adjust.
2. Open the **Notifications & Retention** section on the subscription details page.
3. Update your **Trial Reactivation** settings and click **Save**.

<div class="spacer-md" />

## Edit trial reminders

FastSpring automatically emails a trial reminder to customers before charging them for the subscription. You can edit the content and type of reminder in the **Notifications & Retention** section of the subscription details page.

| Event                   | Webhook                         | Email notifications                       |
| :---------------------- | :------------------------------ | :---------------------------------------- |
| **Trial created**       | `subscription.activated`        | Activated email<br />Confirmation receipt |
| **Trial reminder sent** | `subscription.trial.reminder`   | Trial reminder email                      |
| **Customer pays**       | `subscription.charge.completed` | Payment confirmation email                |

To customize trial reminders, see [Customize customer notifications](https://developer.fastspring.com/docs/consumer-facing-emails).

<div class="spacer-md" />

## Add a discounted trial

In the FastSpring app, follow these steps to offer a discount on a subscription with a paid trial:

1. Go to **Catalog** > **Subscription Plans** and select the subscription you want to discount.
2. On the subscription details page, go to **Discount** and click **Edit**. The **Edit Discount Plan** modal opens.
3. Select **Use Volume Discount** and choose **Percent Off** or **Amount Off** from the price-type dropdown. Then, enter a discount value.
4. Under **Discount Duration**, enter the number of billing cycles that you would like the discount to remain valid.
5. (Optional) Under **Effective Date**, select **Apply discount immediately on subscription updates** to apply a partial discount during plan changes. Otherwise, the full discount takes effect at the next billing period.
6. (Optional) To limit this discount by date:
   * Select **Limit discount availability by dates (UTC Time)**.
   * Enter a **Start** and **End** date. If left unchecked, the discount will be valid indefinitely.
7. (Optional) Enter a discount **Reason** (up to 255 characters) to show a message during checkout.
8. Click **Save**.

<div class="spacer-md" />

## Prevent repeated free trials

If you detect that a customer has signed up for a free trial multiple times, you can use FastSpring webhooks and APIs to identify the customer and cancel future subscriptions.

1. Subscribe to the `subscription.activated` webhook to receive each new subscription's account ID. If the customer enters a known email address, FastSpring will associate the order with the account ID.

2. When triggered, call the `GET /accounts/{account_id}` API endpoint to list past orders for that account ID:

   **Endpoint**\
   `GET` `https://api.fastspring.com/accounts/{account_id}`

3. Then, call the `GET /orders` API endpoint to return all `completed` orders:

   **Endpoint**\
   `GET` `https://api.fastspring.com/orders?status=completed`

   Search the orders for the subscription ID.

4. If you find that a customer has used multiple free trial periods for the same subscription, you can cancel the new subscription. To do this, call the `DELETE /subscriptions/{subscription_id}` API endpoint:

   **Endpoint**\
   `DELETE` `https://api.fastspring.com/subscriptions/{subscription_id}?billingPeriod=0`

   FastSpring sends a deactivation webhook to the customer.
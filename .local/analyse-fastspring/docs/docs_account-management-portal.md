# Account management portal

Provide customers with self-service access to order history and subscription settings.

When a new customer completes an order, FastSpring automatically uses their contact information to create an account. Customers can access the **Account Management Portal** to view their purchase history, manage subscriptions, and update payment methods without contacting support.

<div class="spacer-md" />

## Access and security

To access the **Account Management Portal**, customers must verify that they have access to the email address associated with the completed order. This helps protect sensitive data such as license keys and transaction information. FastSpring will send them an email containing a live login link.

Here is how a customer can access their **Account Management Portal**:

1. The customer clicks **Manage Your Orders** in their email receipt, or navigates to your store's login URL.
2. FastSpring prompts the customer to enter their email address.
3. FastSpring sends an email containing a temporary login link to that address.
4. The customer clicks the link to automatically log in.

> **Note:** The login link is valid for **24 hours**. If the link expires, the customer must repeat the process to generate a new one.

<div class="spacer-md" />

## Portal features

The Account Management Portal is divided into four main tabs.

<Tabs>
  <Tab title="Orders">
    The **Orders** tab displays the complete history of purchases made at your store.
    * **Order Details:** Order IDs, dates, and amounts paid.
    * **Fulfillment:** License keys, download links, and invoices.
    * **Gift Purchases:** To protect privacy, the portal displays different information for the purchaser vs. the recipient. See <a href="https://developer.fastspring.com/docs/configure-gift-purchases">Gift Purchases</a> for details.
  </Tab>

  <Tab title="Subscriptions">
    The **Subscriptions** tab lists all active and inactive subscriptions.
    * Customers can update payment methods or cancel auto-renewals.
    * Canceled subscriptions can be reactivated anytime before the final deactivation date.
    * For <a href="https://developer.fastspring.com/docs/set-up-manual-renewal">manual subscriptions</a>, a **Pay Now** button appears, allowing the customer to initiate a streamlined checkout for their renewal.
  </Tab>

  <Tab title="Account Details">

```
The **Account Details** tab houses the consumer’s personal information and payment methods.

* **Payment Methods:** Customers can add backup payment methods or remove old ones.
* **Your Profile:** Customers can update their recipient information or billing information.
```

  </Tab>

  <Tab title="Trials">

```
The **Trials** tab lists all active and inactive trials.
* Customers can view the number of days remaining in their trial period.
* Customers can update payment methods or cancel the trial to prevent an automatic charge at the end of the period.
```

  </Tab>
</Tabs>

<div class="spacer-md" />

## Appearance settings

The visual design of the Account Management Portal (colors, logos, fonts) is controlled by your <a href="https://developer.fastspring.com/docs/checkouts-overview#default-checkout">default checkout</a>.

To customize the look of the portal, edit your default checkout settings. If you want the portal to have a distinct look from your main checkout experience, you can <a href="https://developer.fastspring.com/docs/checkout-settings">configure a separate checkout</a> specifically for account management.

<div class="spacer-md" />

## Generate authenticated links

If you manage a user session on your own website (e.g., a SaaS dashboard), you can programmatically generate a login link for the customer. This bypasses the email verification step, providing a seamless experience.

Use the <a href="https://developer.fastspring.com/reference/retrieve-authenticated-account-management-url">`/accounts`</a> endpoint to retrieve a pre-authenticated URL:

```http
GET /accounts/{account_id}/authenticate
```

> **Tip:** The URL returned by the API is valid for 24 hours and directs the customer to the **Orders** tab by default. To send them directly to the **Subscriptions** tab, append `#/subscriptions` to the end of the URL.
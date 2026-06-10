# Split partner accounts

Automatically route a percentage of sales or revenue to third-party partners, co-developers, or affiliates.

Split Partner Accounts allow you to automatically share earnings with third parties, such as co-developers, content creators, or affiliates. Once configured, FastSpring handles split calculations, fund deductions, and the final payout transfer to your partner.

<div class="spacer-md" />

## Add a partner to your account

To add a partner, you must provide them with a Payee signup form link to initiate their Payee account, and then contact FastSpring Support to configure the split rules.

Follow the steps below:

1. **Construct the signup URL**<br />
   Copy the URL below and replace `YOUR_COMPANY_ID` with your actual Company ID (found under **\[Username]** > **Profile**).

   ```text
   https://fastspring.com/sign-up/payee/?ci=YOUR_COMPANY_ID
   ```
2. **Send the URL**<br />
   Send this modified URL to your partner. They must complete the form to initiate opening a Payee account.
3. **Contact Support**<br />
   Once your partner has completed the form, [contact our support team](https://community.fastspring.com/s/login/) with the following information:
   * What percentage of sales will your partner receive?
   * Is this percentage based on **Revenue** or **Sale Price**? (See [Types of shares](#types-of-shares) below).
   * Are there any limitations to your partner’s share? Does this percentage apply to all sales, or only to specific stores or products?

After Support configures the partner account, FastSpring automatically deducts the requested shares from your payout.

> **Refunds:** If a customer returns a product, FastSpring pulls the partner’s share back from their balance and issues the refund from your account (retaining the processing fees).

<div class="spacer-md" />

## Types of shares

You must specify whether the partner receives a percentage of the **Sale Price** or **Revenue**. This choice determines whether you pay the full processing fee or share it with the partner.

<div class="spacer-sm" />

| Method         | How it works                                                                             | Who pays the fees?                                                           |
| :------------- | :--------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| **Sale Price** | The partner receives a percentage of the gross list price (before fees).                 | You (the seller) pay the full FastSpring processing fee from your remainder. |
| **Revenue**    | FastSpring fees are deducted first. The partner receives a percentage of the net profit. | The processing fee is shared proportionally between you and the partner.     |

<div class="spacer-md" />

## Limit products and stores

You can restrict a partner's split to specific criteria so they do not earn commissions on all sales. You must explicitly request these limitations when contacting Support.

* **Limit by Store:**
  The split only applies to orders placed on a specific store. Orders from other stores will be excluded.
* **Limit by Product:**
  The split only applies to specific products. This restriction automatically includes all variations of that product.
* **Limit by Source:**
  The split only applies if the checkout URL includes the partner's unique **Link Source** parameter. This is required for affiliate-style tracking, where the partner must "refer" the customer to earn a commission.

> **Note:** You can combine these limits. For example, you can request that a partner be paid only for **Product A** when sold through **Store B**.

<div class="spacer-md" />

## Source checkout guidelines

When a partner refers a buyer to your checkout pages, their **Link Source** must be used for them to receive the fixed split percentage.

<div class="spacer-sm" />

<Tabs>
  <Tab title="Web Checkout (Links)">
    For standard store links, you must append the `source` query parameter to the checkout URL for the split to trigger.

```
**Format:**
`your-store.onfastspring.com/product-page?source=SOURCEKEYWORD`

**Examples:**

* **Correct:** `.../software-license?source=partnerABC` (Triggers split)
* **Incorrect:** `.../software-license` (No split triggered)
```

  </Tab>

  <Tab title="Popup & Embedded (Advanced)">
    If using the Store Builder Library (SBL) for popup or embedded checkouts, you must pass the source via custom order tags using one of the following methods:

```
* **Method 1:** <a href="https://fastspringexamples.com/method/fastspring-builder-pushs/" target="_blank">builder.push</a>
* **Method 2:** <a href="https://fastspringexamples.com/method/fastspring-builder-tagkeyvaluekey2value2/" target="_blank">builder.tag</a>
```

  </Tab>
</Tabs>
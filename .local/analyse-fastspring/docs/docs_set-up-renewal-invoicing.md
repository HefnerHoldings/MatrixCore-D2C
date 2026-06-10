# Set up renewal invoicing

Generate and process renewal invoices to update subscription renewal dates and apply proration adjustments.

The renewal invoice feature streamlines the management of subscription renewals. It enables you to generate invoices for manual subscriptions, apply mid-cycle proration adjustments, and process payments directly. Additionally, you can send invoices via email, download them for record-keeping purposes, and automatically update the subscription's renewal date once payment is completed.

<div class="spacer-md" />

## How it works

The renewal invoice process begins by selecting the subscription you wish to renew. From there, you will follow a specific flow based on whether the subscription stays the same or needs to be updated.

<div class="spacer-md" />

## Locate the subscription

In the FastSpring app, navigate to **Sales** > **Subscriptions** and select the subscription you wish to manage. The **Subscriptions Overview** page will open, displaying all relevant subscription details.

<Image alt="Subscription Overview Screenshot" border={false} src="https://files.readme.io/380fd4756f4e3d7a9658300084cc3d38940b43fcc71ca1e7dae7fe2de533ce63-renewal-invoicing_locate-subscription.png" />

<div class="spacer-md" />

## Choose the use case

Once you've selected a subscription, expand the workflow below that matches your renewal scenario.

<div class="spacer-sm" />

<Accordion title="Use Case 1: No subscription changes" icon="fa-file-invoice">
  <div class="spacer-sm" />

**When to use this:**
Use this workflow when the subscription plan remains unchanged at renewal. You will generate an invoice and collect payment without making changes to the product or quantity.

1. On the **Subscriptions Overview** page, click **Generate Renewal Invoice**.\
   This opens the **RENEWAL INVOICE** page in a new tab.

   ![Generate Renewal Invoice Screenshot](https://files.readme.io/2e3e64af6d11534039d3debcd072770c276f189d470f62f47df84b45cdb67077-renewal-invoicing_generate-renewal-invoice.png)

2. On the invoice page, choose from the following options:

   * **Send Link via Email** – Opens your default mail app with the invoice link
   * **Download** – Saves a PDF copy of the invoice
   * **+ PO Number** – (Optional) Add or edit the invoice label
   * **Accept & Pay Now** – Opens the checkout modal

   ![Invoice Options Screenshot](https://files.readme.io/719db89d060dd7256134494fe45d3440c25a375ea2916fa5b0dadb7a4d8454b3-renewal-invoicing_invoice-options.png)

3. In the checkout modal, enter payment details and click **Pay**.

   ![Submit Payment Details Screenshot](https://files.readme.io/126c8a45932a5217c1249b920ecee7a1a17ee14696a644dda686dcaed8bed905-renewal-invoicing_payment-details.png)

4. After payment is complete, a confirmation message will appear and the renewal date will update.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Use Case 2: Changes effective at renewal" icon="fa-calendar-days">
  <div class="spacer-sm" />

**When to use this:**
Use this workflow when the subscription plan needs to be updated; for example, if the customer increases their quantity or switches to a different product. Changes will take effect at the upcoming renewal.

1. From the **Subscriptions Overview** page, click the subscription product.\
   The **Edit Plan** page will open.

   ![Edit Plan Screenshot](https://files.readme.io/988549d5a8551d0f652edc6838ff59b46b7019523c0c7adc9c6bf89d6a9bcc1d-subscriptions_edit-plan.png)

2. Make the necessary changes (e.g., quantity updates). Then, click **Next** to continue.

3. On the **Review Plan** page, verify the **Current Plan** and **Proposed Plan** showing your changes.

   ![Review Plan Screenshot](https://files.readme.io/f03339f0ef03d131781a1f04d475675a5cabb665a8420e4245bfdc3b2934bcd7-subscriptions_review-plan.png)

4. Click **Generate Renewal Invoice** to open the **RENEWAL INVOICE** page in a new browser tab.

   ![Generate Invoice Screenshot](https://files.readme.io/cac36a5a67be3a469534172715b59457024a1fa372f96ac08cc7c7b0919dd929-subscriptions_generate-invoice.png)

5. On the invoice page, choose from the following options:
   * **Send Link via Email** – Opens your default mail app with the invoice link
   * **Download** – Saves a PDF copy of the invoice
   * **+ PO Number** – (Optional) Add or edit the invoice label
   * **Accept & Pay Now** – Opens the checkout modal

6. In the checkout modal, enter payment details and click **Pay**.

   ![Submit Payment Details Screenshot](https://files.readme.io/126c8a45932a5217c1249b920ecee7a1a17ee14696a644dda686dcaed8bed905-renewal-invoicing_payment-details.png)

7. After payment is complete, a confirmation message will appear and the renewal date will update.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Use Case 3: Changes effective immediately" icon="fa-bolt">
  <div class="spacer-sm" />

**When to use this:**
Use this workflow when you need changes to take effect immediately, such as increasing quantity mid-cycle or switching plans right away. FastSpring will calculate prorated credit for unused days on the old plan and prorated charge for the remaining days on the new plan.

1. From the **Subscriptions Overview** page, click the subscription product you want to edit. The **Edit Plan** page will open.

2. Make your changes (for example, update quantity or select a new plan), then click **Next**. The **Review Plan** page opens.

   ![Edit Plan Screenshot](https://files.readme.io/a6f49401e7303c9ce0c774cfca210c37ecf8b84a9efefef78e6373de5dd3bef9-renewal-invoicing_edit-plan.png)

3. On the **Review Plan** page, verify the **Current Plan** and **Proposed Plan** showing your changes. Then, click **Next: Preview Proration** to open the **Preview Proration** page.

   ![Review Plan Screenshot](https://files.readme.io/5bc12d7316c0150f6ea76c63b92f257ebb5437ee48aaffbd7bdde23a2260b943-renewal-invoicing_review-plan.png)

4. On the **Preview Proration** page, review the details and confirm the proration calculation:

   `Prorated Charge ($XX.XX) – Prorated Credit ($YY.YY) = Prorated Subtotal ($ZZ.ZZ); Amount Due Now: $AA.AA`

   The page also displays **Amount Due Now**, **Effective Date**, **Next Billing**, and a breakdown of the **Prorated Credit** and **Prorated Charge**.

   ![Preview Proration Screenshot](https://files.readme.io/5d408bd7a4c34432f1bc56bdb168624f108c600cdfb0ef7a105e1784b62b48e8-renewal-invoicing_preview-proration.png)

5. Choose one of the action buttons at the bottom:
   * Click **Change & Prorate Now** to apply changes immediately and charge the net amount due
   * Click **Change without Proration** to apply changes immediately but defer proration until next renewal

6. Once you click **Change & Prorate Now**, the customer is charged the net amount and the subscription is updated instantly. A confirmation message will appear, and the next billing date remains unchanged.

  <div class="spacer-sm" />
</Accordion>
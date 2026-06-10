# Configure invoice-based purchases

Enable B2B customers to generate Purchase Orders at checkout, and manage order flows, approvals, and payment terms.

The Invoicing Service allows B2B customers to generate a Purchase Order (PO) or an invoice before purchasing your products.

When enabled, customers can select an invoice as their payment method at checkout. FastSpring collects their contact details and PO number instead of immediate payment. Depending on your configuration, fulfillment is delivered either immediately after the invoice is generated or after you manually approve the order.

The sections below explain the configuration options and workflows for invoicing. Select a card or use the TOC on the right to jump ahead.

<div class="spacer-sm" />

<Cards>
  <Card title="Enable Service" href="#enable-the-invoicing-service" icon="fa-toggle-on">Contact support to enable the Invoicing Service on specific storefronts.</Card>

<Card title="Order Flows" href="#order-flows" icon="fa-sitemap">Configure Automatic or Manual flows to determine when fulfillment is delivered.</Card>

<Card title="Order Management" href="#approve-or-decline-an-invoice-order" icon="fa-list-check">Learn how to approve, decline, and manage pending invoice orders.</Card>

<Card title="Payment Terms" href="#payment-terms" icon="fa-file-invoice-dollar">Configure payment due dates and US-specific check payment options.</Card>

<Card title="Webhooks" href="#webhook-events-for-invoice-transactions" icon="fa-webhook">View the specific webhook events triggered by invoice transactions.</Card> </Cards>

<div class="spacer-md" />

## Enable the invoicing service

To enable the Invoicing Service for one or more stores, you must submit a request to our support team. Please <a href="https://fastspring.com/docs/How-to-Submit-a-Support-Ticket-Request-Contextual">contact FastSpring Support</a> with the following information:

* **Store name**
* **Checkout names** where you would like to enable the Invoicing Service
* **Preferred order flow:**
  * **Deliver After Payment** - Automatic order flow.
  * **Require Approval** - Manual order flow.

> **Important:** Invoices are not available for automatic renewal subscriptions. Consider how to <a href="https://developer.fastspring.com/docs/set-up-manual-renewal">Set up manual renewal</a> subscription instead.

<div class="spacer-md" />

## Order flows

The order flow you select during setup determines the customer experience. This configuration controls whether FastSpring automatically delivers fulfillment after payment or requires your manual approval of the purchase order first.

<div class="spacer-sm" />

<Accordion title="Automatic Order Flow" icon="fa-bolt">
  <div class="spacer-sm" />

In the **Automatic Order Flow**, FastSpring handles payment prompts and fulfillment automatically after the customer generates the invoice.

1. **Generation:** When a customer generates an invoice, FastSpring prompts them to pay or print the invoice and emails them payment instructions.
2. **Payment:** When the customer clicks **Pay Now**, FastSpring applies their name, email, zip code, and PO number to the order. The customer then adds payment information to complete the purchase.
3. **Fulfillment:** FastSpring sends the receipt and fulfillment immediately after payment.

![](https://fastspring.com/wp-content/uploads/2022/02/example-store-pay-now-highlight-1024x549.png)

> **Note:** After completing the payment, the customer can still see and print the invoice, but the **Pay Now** button disappears.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Manual Order Flow" icon="fa-hand-paper">
  <div class="spacer-sm" />

The **Manual Order Flow** is designed for greater control, requiring your approval for each order before the customer can make a payment.

1. **Review:** When an invoice is generated, FastSpring notifies the customer that their order is **Under Review**. They cannot pay until you approve the order.
2. **Action:** You must approve or decline the request in the FastSpring App.
   * **Decline:** FastSpring cancels the pending order.
   * **Approve:** You can choose to deliver fulfillment immediately or wait until payment is received.
3. **Notification:** Upon approval, FastSpring sends a **Payment Instructions** notification to the customer, containing a link to pay and a link to view their invoice.

![](https://fastspring.com/wp-content/uploads/2022/02/example-store-approval-1024x462.png)

  <div class="spacer-sm" />
</Accordion>

<div class="spacer-md" />

## Approve or decline an invoice order

If you use the **Manual Order Flow**, you must manage pending orders via the FastSpring app.

1. In the FastSpring app, go to **Sales > Orders > Pending Approval**. This page displays all pending invoice orders.
2. Select the order (or search by PO number).
3. On the order details page, select an action:
   * **Decline the order:** Click **Options > Decline**. This sends a decline notification to the customer.
   * **Approve and deliver the fulfillment immediately:** Click **Approve – Deliver Before Payment**. FastSpring sends the customer an email containing a link to their invoice and fulfillments.
   * **Approve and deliver the fulfillment after you receive payment:** FastSpring will send the customer an email with a link to the invoice. After they pay, FastSpring sends a fulfillment email.

<div class="spacer-md" />

## Payment terms

By default, FastSpring sets a payment due date of **45 days** after the invoice is generated. We allow an additional **30-day grace period** following this date. If the customer does not submit payment within the total 75-day window, FastSpring automatically cancels the pending order.

To change the due date to any value between **14 and 90 days**, please <a href="doc:submit-support-ticket-request">contact our support team</a>.

Customers in the United States can also pay their invoices by check or money order. Instructions for this method are automatically displayed to eligible customers, and FastSpring will complete the order once the payment is processed.

<div class="spacer-md" />

## Webhook events for invoice transactions

The following webhook events fire for invoice transactions. The `order.approval.pending` event is the only webhook unique to the invoicing flow.

| Webhook Event                                                                           | Description                                                                                                                                                     |
| :-------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <a href="https://developer.fastspring.com/reference/accountcreated">account.created</a> | Sends when a customer places an invoice order with an unrecognized email address (creates a new account).                                                       |
| <a href="ref:mailinglistentry-webhooks">mailingListEntry.updated</a>                    | Sends when a customer places or abandons an invoice order after inputting their email address.                                                                  |
| <a href="ref:mailinglistentry-webhooks">mailingListEntry.removed</a>                    | Sends when an existing account deselects the newsletter checkbox when placing their PO.                                                                         |
| <a href="ref:orderapprovalpending">order.approval.pending</a>                           | **Manual Flow Only:** Sends when a customer places a PO that requires approval. FastSpring sends the *Order Approval Pending* notification.                     |
| <a href="ref:orderpaymentpending">order.payment.pending</a>                             | Sends after you approve a pending PO, or when a customer places a PO in the *Deliver After Payment* flow. FastSpring sends the *Payment Required* notification. |
| <a href="ref:ordercanceled">order.canceled</a>                                          | Sends when you decline a pending invoice order. FastSpring sends the *Order Canceled* notification.                                                             |
| <a href="ref:ordercompleted">order.completed</a>                                        | Sends when a customer adds their payment information to a purchase order. FastSpring sends the *Default Order Receipt* notification.                            |
| <a href="ref:orderfailed">order.failed</a>                                              | Sends when the customer’s payment transaction is declined.                                                                                                      |
| <a href="ref:payoutentrycreated">payoutEntry.created</a>                                | Sends when the customer successfully completes their transaction.                                                                                               |
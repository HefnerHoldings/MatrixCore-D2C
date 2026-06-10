# Declined and canceled payments

Understand why transactions fail, how to interpret decline codes, and what error messages your customers see.

Declined and canceled transactions result from safety precautions taken by FastSpring or your customer’s payment provider.

If a payment provider declines an order (e.g., insufficient funds), FastSpring has limited insight into the specific reasoning; customers must contact their issuing bank. If FastSpring cancels an order, it is usually due to our internal fraud detection system.

Use the sections below to troubleshoot failed payments.

<div class="spacer-sm" />

<Cards>
  <Card title="Common Reasons" href="#common-decline-reasons" icon="fa-triangle-exclamation">View the most frequent reasons for bank declines and fraud cancellations.</Card>

<Card title="Transaction Details" href="#transaction-details-by-method" icon="fa-credit-card">Analyze specific failure codes for Credit Card and PayPal transactions.</Card>

<Card title="Error Messages" href="#customer-facing-error-messages" icon="fa-comment-dots">See the specific error messages displayed to customers when payments fail.</Card> </Cards>

<div class="spacer-md" />

## Common decline reasons

Transactions generally fail for one of two reasons: the customer's bank rejected the charge, or FastSpring's risk engine flagged the order.

* **Bank Declines:** The customer’s payment provider may decline a charge due to insufficient funds, inaccurate card information, or suspicion of fraudulent activity. You can <a href="https://developer.fastspring.com/docs/search-for-orders">search for the order</a> to review status details, but customers should contact their provider for the most accurate resolution.
* **FastSpring Cancellations:** If an order fails <a href="https://developer.fastspring.com/docs/machine-learning-fraud-engine">FastSpring Fraud Detection</a>, we mark it with a **Risk Analysis** tag and cancel the payment.

    <Image align="center" border={true} src="https://fastspring.com/wp-content/uploads/2022/02/risk-analysis-tag.png" className="border" />

<div class="spacer-md" />

## Transaction details by method

Different payment methods display different status codes in the FastSpring app. Select a tab below to view troubleshooting details.

<div class="spacer-sm" />

<Tabs>
  <Tab title="Credit Cards">
    <div class="spacer-sm" />
    If an order passes risk analysis, the credit card issuer may still cancel the order. FastSpring displays the status as **Canceled** and payment details as **Payment FAILED**.

```
![](https://fastspring.com/wp-content/uploads/2022/02/canceled-transaction.png)


Click on a transaction to access its details page. The **Method** column in the **Payments and Returns** section may contain specific codes from the processor:

* `RESTRICTED`
* `INSUFFICIENT_FUNDS`
* `Not authorized`
* Procedure codes such as `Proc=110` or `Proc=430285`

### Soft Decline vs. Restricted Decline
* **Soft Decline:** The issuing bank did not approve the transaction, but you can try again later. FastSpring will attempt to route the transaction through a separate processing network for approval.
* **Restricted Decline:** The credit card is invalid, often due to fraudulent activity that caused the bank to deactivate the card. Customers cannot use this card moving forward.

    > **Note:** Customers may see a pending charge on their statement after a decline. This is a temporary hold that is typically removed within 5-10 business days.
<div class="spacer-sm" />
```

  </Tab>

  <Tab title="PayPal">
    <div class="spacer-sm" />
    A **Failed** status in the **Payments and Returns** section of a PayPal order indicates that the transaction was declined.

```
While PayPal does not provide detailed error logs to FastSpring, common reasons for declines include:

* The associated billing address is inaccurate or unconfirmed.
* The transaction exceeds the customer's account limit.
* The credit card company funding the PayPal account declined the transaction.

Customers should select an alternate payment method within their PayPal wallet or use a different payment method on your checkout page.
<div class="spacer-sm" />
```

  </Tab>
</Tabs>

<div class="spacer-md" />

## Customer-facing error messages

When a transaction fails, FastSpring displays a specific message to the customer explaining the issue. Messaging varies depending on the type of transaction or decline.

<div class="spacer-sm" />

<Accordion title="Credit Card Errors" icon="fa-credit-card">
  <div class="spacer-sm" />

**"This transaction has been declined. Please use a different payment method or contact your bank."**

```
  * **Cause:** FastSpring did not receive a detailed decline reason from the processor.
  * **Resolution:** The customer should contact their issuing bank or try a different card.
```

**"We regret that your order could not be accepted. We value your business and would like to help you complete this order. Please contact us for assistance."**

```
  * **Cause:** FastSpring or the issuing bank declined the transaction for fraud-related reasons.
  * **Resolution:** The customer should contact <a href="https://fastspring.com/consumer-support-form/">Consumer Support</a>.
```

  <div class="spacer-sm" />
</Accordion>

<Accordion title="PayPal and Amazon Pay Errors" icon="fa-brands fa-paypal">
  <div class="spacer-sm" />

**"An unexpected error occurred, and we are not currently able to accept payment."**

```
  * **PayPal Cause:** The transaction exceeded the customer’s limit. They should contact the bank issuing the card associated with their PayPal account.
  * **Amazon Pay Cause:** The order amount is too high. The customer should use a different payment method.
```

  <div class="spacer-sm" />
</Accordion>

<div class="spacer-md" />

## Next steps

If you have questions regarding a specific canceled payment or fraud flag that cannot be resolved by the steps above, please <a href="https://community.fastspring.com/">contact FastSpring Support</a>.
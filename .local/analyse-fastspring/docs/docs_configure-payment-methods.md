# Configure payment methods

Learn how to preselect, order, or hide payment options using FastSpring checkout configuration and the Store Builder Library (SBL).

FastSpring supports multiple strategies for influencing how payment options appear during checkout. You can preselect one option, control display order, hide specific options, or allow-list only the ones you want buyers to use.

<div className="spacer-sm" />

The sections below explain each configuration strategy, show supported parameters, and help you understand which combinations are allowed. Select a section or use the TOC on the right to jump ahead.

<div className="spacer-sm" />

<Cards columns={3}>
  <Card title="Prerequisites" href="#prerequisites" icon="fa-list-check">
    Confirm requirements before configuring methods<p />
  </Card>
  <Card title="How it works" href="#how-it-works" icon="fa-circle-info">
    Understand how payment controls are applied<p />
  </Card>
  <Card title="Summary table" href="#summary-table" icon="fa-table">
    See common configuration options<p />
  </Card>
  <Card title="Supported parameters" href="#supported-parameters" icon="fa-list">
    Learn what each field controls<p />
  </Card>
  <Card title="Valid values" href="#valid-payment-option-values" icon="fa-credit-card">
    Accepted payment method identifiers<p />
  </Card>
  <Card title="Configuration options" href="#configuration-options" icon="fa-sliders">
    Preselect, reorder, or hide methods<p />
  </Card>
  <Card title="Compatibility matrix" href="#compatibility-matrix" icon="fa-check-circle">
    Valid and invalid parameter combinations<p />
  </Card>
  <Card title="Error handling" href="#error-handling" icon="fa-triangle-exclamation">
    Understand common validation errors<p />
  </Card>
  <Card title="Behavior by checkout display mode" href="#behavior-by-checkout-display-mode" icon="fa-clone">
    Compare Inline and Stacked behavior<p />
  </Card>
  <Card title="Examples" href="#examples" icon="fa-code">
    Full SBL configuration examples<p />
  </Card>
  <Card title="FAQs" href="#faqs" icon="fa-question-circle">
    Common questions<p />
  </Card>
</Cards>

<div className="spacer-md" />

## Prerequisites

Before configuring payment methods, make sure you have:

* A FastSpring checkout (Popup or Embedded) configured in your store
* Familiarity with the FastSpring Store Builder Library (SBL)
* At least one payment method enabled and supported for your target region and currency

> **Note on checkout terminology:** When discussing payment controls, we use **Inline** and **Stacked** checkout to describe layout display modes. **Popup checkout** always uses the **Inline** mode, while **Embedded checkout** can be configured for either **Inline** or **Stacked** display. Visit our <a href="https://developer.fastspring.com/docs/create-an-embedded-checkout#/compare-payment-method-layouts">Compare payment method layouts</a> documentation to learn more.

<div className="spacer-md" />

## How it works

Payment option behavior is controlled by four SBL parameters:

* `paymentMethod` preselects a method in the Inline checkout.
* `paymentMethodOrder` defines display order.
* `hideOtherPaymentMethods` shows only the specified methods (allow-list mode).
* `hidePaymentMethods` hides selected methods from checkout.

FastSpring applies these settings together based on the buyer's region, your store configuration, and product eligibility. Inline checkout may preselect a method, but Stacked checkout never does.

<div className="spacer-md" />

## Summary table

Use this table to quickly identify which parameters to use based on the checkout behavior you want.

<table>
<colgroup>
<col style={{ width: '28%' }} />
<col style={{ width: '32%' }} />
<col style={{ width: '40%' }} />
</colgroup>
<thead>
<tr>
<th>Goal</th>
<th>Use these parameters</th>
<th>Notes</th>
</tr>
</thead>
<tbody>
<tr>
<td>Preselect a payment method</td>
<td><code>paymentMethod</code></td>
<td>Inline checkout preselects the specified method when it is eligible and visible. Stacked checkout never preselects a method to ensure required legal notices remain visible on entry.</td>
</tr>
<tr>
<td>Order visible methods</td>
<td><code>paymentMethodOrder</code></td>
<td>Inline checkout follows your defined order and may preselect the first visible method. Stacked checkout reorders only accordion methods; express methods keep a fixed order and are not affected.</td>
</tr>
<tr>
<td>Show only one method</td>
<td><code>paymentMethod</code> + <code>hideOtherPaymentMethods=true</code></td>
<td>Checkout displays only the requested method. Inline may preselect it if eligible. Stacked displays the method but never preselects it, even when it is the only option.</td>
</tr>
<tr>
<td>Show only listed methods</td>
<td><code>paymentMethodOrder</code> + <code>hideOtherPaymentMethods=true</code></td>
<td>Only the methods in the list appear. Inline may preselect the first visible method. In Stacked checkout, both express and accordion methods are filtered by the list, but express methods retain their fixed order.</td>
</tr>
<tr>
<td>Hide specific methods</td>
<td><code>hidePaymentMethods</code></td>
<td>The listed methods are removed from checkout. All other eligible methods remain available. If a preselected method is hidden, checkout simply does not preselect and proceeds with the remaining methods.</td>
</tr>
<tr>
<td>Preselect + hide specific</td>
<td><code>paymentMethod</code> + <code>hidePaymentMethods</code></td>
<td>Inline attempts to preselect the specified method unless it is hidden. If the preselected method is in the hide list, it is removed, and no preselection occurs. Stacked never preselects, regardless of the method or hide list.</td>
</tr>
</tbody>
</table>

<div className="spacer-md" />

## Supported parameters

Use these parameters in your SBL configuration or secure payload to control how payment methods behave in checkout.

<table>
<colgroup>
<col style={{ width: '30%' }} />
<col style={{ width: '70%' }} />
</colgroup>
<thead>
<tr>
<th>Parameter</th>
<th>Description</th>
</tr>
</thead>
<tbody>
<tr>
<td><code>paymentMethod</code></td>
<td>Preselects a single payment method in Inline checkout when eligible and visible. Ignored in Stacked checkout. If this method is hidden through <code>hidePaymentMethods</code>, it will not be preselected.</td>
</tr>
<tr>
<td><code>paymentMethodOrder</code></td>
<td>Sets the preferred display order for payment methods. Inline may preselect the first visible method. Stacked reorders accordion methods only, and express methods keep their fixed order.</td>
</tr>
<tr>
<td><code>hideOtherPaymentMethods</code></td>
<td>Enables allow-list mode. Only the method specified in <code>paymentMethod</code>, or the list in <code>paymentMethodOrder</code>, will appear. Express methods in the allow-list still retain their fixed order in Stacked checkout.</td>
</tr>
<tr>
<td><code>hidePaymentMethods</code></td>
<td>Hides specific methods from checkout. If the preselected method is hidden, no preselect occurs and checkout continues with the remaining methods.</td>
</tr>
</tbody>
</table>

<div className="spacer-md" />

## Valid payment option values

The table below lists the valid values for each supported payment method. Use these values in the <code>paymentMethod</code> and <code>paymentMethodOrder</code> fields, or as arguments to <code>fastspring.builder.payment()</code>.

<table>
<thead>
<tr>
<th>Payment method</th>
<th>Value</th>
</tr>
</thead>
<tbody>
<tr><td>ACH</td><td><code>ach</code></td></tr>
<tr><td>Alipay</td><td><code>alipay</code></td></tr>
<tr><td>Amazon Pay</td><td><code>amazon</code></td></tr>
<tr><td>Apple Pay</td><td><code>applepay</code></td></tr>
<tr><td>Credit/debit cards</td><td><code>card</code></td></tr>
<tr><td>Google Pay</td><td><code>googlepay</code></td></tr>
<tr><td>iDeal</td><td><code>ideal</code></td></tr>
<tr><td>KakaoPay</td><td><code>kakaopay</code></td></tr>
<tr><td>Klarna</td><td><code>klarna</code></td></tr>
<tr><td>MercadoPago</td><td><code>mercadopago</code></td></tr>
<tr><td>PayPal</td><td><code>paypal</code></td></tr>
<tr><td>Pix</td><td><code>pix</code></td></tr>
<tr><td>SEPA</td><td><code>sepa</code></td></tr>
<tr><td>UPI</td><td><code>upi</code></td></tr>
<tr><td>WeChat Pay</td><td><code>wechatpay</code></td></tr>
<tr><td>Wire Transfer</td><td><code>wire</code></td></tr>
</tbody>
</table>

<div className="spacer-md" />

## Configuration options

Below are common configuration options for controlling payment methods. Each option includes examples using both `fastspring.builder.secure()` and the payment directive where applicable.

<div className="spacer-md" />

## Preselect one method and hide all others

Use this option when you want checkout to show only one payment method and prevent buyers from switching.

<div className="spacer-sm" />

<Tabs>
  <Tab title="Using secure()">
    Preselect and hide all other methods using a secure payload.

````
```json
fastspring.builder.secure({
  "country": "DE",
  "language": "en",
  "items": [
    { "product": "virtuso-100-credits", "quantity": 2 }
  ],
  "paymentMethod": "paypal",
  "hideOtherPaymentMethods": true
});
```
````

  </Tab>
  <Tab title="Using payment directive">
    Preselect and hide all other methods using the payment directive.

````
```javascript
fastspring.builder.payment("paypal", true);
```
````

  </Tab>
</Tabs>

**Result:** In this example, only PayPal appears at checkout. Buyers cannot select any other payment method.

**Notes:**

* Do not combine `hideOtherPaymentMethods` with `hidePaymentMethods`.
* The requested method must be eligible for the buyer's region and currency.

<div className="spacer-md" />

## Preselect one method and show other methods

Use this option when you want to recommend a method but still allow buyers to choose an alternative.

<div className="spacer-sm" />

<Tabs>
  <Tab title="Using secure()">
    Preselect one method using a secure payload and leave all other eligible methods visible.

````
```json
fastspring.builder.secure({
  "country": "DE",
  "language": "en",
  "items": [
    { "product": "virtuso-100-credits", "quantity": 2 }
  ],
  "paymentMethod": "paypal"
});
```
````

  </Tab>
  <Tab title="Using payment directive">
    Preselect one method using the payment directive.

````
```javascript
fastspring.builder.payment("paypal");
```
````

  </Tab>
</Tabs>

**Result:** In this example, PayPal is preselected, and other eligible payment methods remain visible and selectable.

**Notes:**

* Do not include `hideOtherPaymentMethods` or `hidePaymentMethods`.
* All other eligible methods remain available to the buyer.

<div className="spacer-md" />

## Preselect one method and hide specific others

Use this option when you want to preselect a method but hide only specific alternatives.

<div className="spacer-sm" />

```json
fastspring.builder.secure({
  "country": "DE",
  "language": "en",
  "items": [
    { "product": "virtuso-100-credits", "quantity": 2 }
  ],
  "paymentMethod": "paypal",
  "hidePaymentMethods": ["sepa", "wire", "klarna", "card"]
});
```

**Result:** In this example, PayPal is preselected **unless** it appears in `hidePaymentMethods`. If the preselected method is hidden, checkout will not preselect a method, and all other eligible methods remain visible.

**Notes:**

* `hidePaymentMethods` accepts an array of method identifiers.
* Never use `hidePaymentMethods` with `hideOtherPaymentMethods`.

<div className="spacer-md" />

## Compatibility matrix

<div style={{ overflowX: 'auto' }}>
<table>
<colgroup>
<col style={{ width: '28%' }} />
<col style={{ width: '18%' }} />
<col style={{ width: '18%' }} />
<col style={{ width: '18%' }} />
<col style={{ width: '18%' }} />
</colgroup>
<thead>
<tr>
<th>Primary parameter</th>
<th><code>paymentMethod</code></th>
<th><code>paymentMethodOrder</code></th>
<th><code>hidePaymentMethods</code></th>
<th><code>hideOtherPaymentMethods</code></th>
</tr>
</thead>
<tbody>
<tr>
<td><code>paymentMethod</code></td>
<td style={{ textAlign: 'center' }}>—</td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
</tr>
<tr>
<td><code>paymentMethodOrder</code></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}>—</td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
</tr>
<tr>
<td><code>hidePaymentMethods</code></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}>—</td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-xmark" style={{ color: '#dc2626' }} aria-label="Incompatible" /></td>
</tr>
<tr>
<td><code>hideOtherPaymentMethods</code></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-check" style={{ color: '#16a34a' }} aria-label="Compatible" /></td>
<td style={{ textAlign: 'center' }}><i className="fa-regular fa-circle-xmark" style={{ color: '#dc2626' }} aria-label="Incompatible" /></td>
<td style={{ textAlign: 'center' }}>—</td>
</tr>
</tbody>
</table>
</div>

> **Note:** Some valid combinations may return a 201 informational response. See **Priority override** in the <a href="https://developer.fastspring.com/docs/configure-payment-methods#/error-handling">Error handling</a> section.

<div className="spacer-md" />

## Error handling

FastSpring validates your configuration before checkout loads. If your request contains conflicting or unsupported settings, FastSpring returns a 400 error. In some cases, FastSpring may return an informational 201 response.

<Accordion title="Priority override" icon="fa-circle-info">
  Occurs when both <code>paymentMethod</code> and <code>paymentMethodOrder</code> are provided.\
  FastSpring prioritizes <code>paymentMethod</code>, ignores <code>paymentMethodOrder</code>, and returns a 201 informational response.
</Accordion>

<Accordion title="Conflicting parameters" icon="fa-triangle-exclamation">
  Occurs when <code>hidePaymentMethods</code> and <code>hideOtherPaymentMethods</code> are sent together.<br /><br />
  **Message:**\
  Conflicting request parameters: hidePaymentMethods and hideOtherPaymentMethods are mutually exclusive. Choose one.
</Accordion>

<Accordion title="Allow-list required" icon="fa-triangle-exclamation">
  Occurs when <code>hideOtherPaymentMethods=true</code> is used without <code>paymentMethod</code> or <code>paymentMethodOrder</code>.<br /><br />
  **Message:**\
  hideOtherPaymentMethods=true requires paymentMethodOrder or paymentMethod.
</Accordion>

<Accordion title="Unsupported for region" icon="fa-triangle-exclamation">
  Occurs when all requested methods are unsupported for the buyer's region.<br /><br />
  **Message:**\
  Unsupported payment method(s) for this region. Use at least one supported for the buyer's country.
</Accordion>

<Accordion title="Unsupported for store" icon="fa-triangle-exclamation">
  Occurs when all requested methods are disabled at the store level.<br /><br />
  **Message:**\
  Payment method(s) not enabled for this store. Enable them in settings or choose a different method.
</Accordion>

<Accordion title="Unsupported for product type" icon="fa-triangle-exclamation">
  Occurs when none of the requested methods can be used for the product type.<br /><br />
  **Message:**\
  Payment method not supported for this purchase. Update the request with a valid method.
</Accordion>

<div className="spacer-md" />

## Behavior by checkout display mode

Payment method behavior and parameter compatibility differ significantly across display modes.

### Inline checkout

* **User experience:** Payment methods display horizontally at the top of the checkout form. All Popup checkouts use this display mode and is an option for Embedded checkouts.
* **Behavior:**
  * Can preselect using `paymentMethod`
  * `paymentMethodOrder` controls order and may preselect the first visible method
  * `hideOtherPaymentMethods` acts as an allow-list
  * `hidePaymentMethods` hides specific methods. If the preselected method is hidden, checkout does not preselect

### Stacked checkout

* **User experience:** Payment methods are presented as a vertically stacked list (accordion). When a buyer selects a method, its form details expand within the accordion directly on the same screen. This mode is only available for Embedded checkouts.
* **Behavior:**
  * **Never preselects a payment method**
  * `paymentMethodOrder` reorders accordion methods only
  * Express methods maintain a fixed order
  * `hideOtherPaymentMethods` acts as an allow-list
  * `hidePaymentMethods` hides specific methods

<div className="spacer-md" />

## Examples

### Show only listed methods

Use this configuration when you want checkout to show only the methods you specify and hide everything else.

```json
{
  "paymentMethodOrder": ["card", "paypal", "applepay"],
  "hideOtherPaymentMethods": true
}
```

### Order methods and hide one

Use this configuration when you want a specific method order but need to remove one or more methods.

```json
{
  "paymentMethodOrder": ["paypal", "amazonpay", "card"],
  "hidePaymentMethods": ["googlepay"]
}
```

### Over-hide with fallback

This example shows how FastSpring falls back to the eligible set when too many methods are hidden without allow-list mode.

```json
{
  "hidePaymentMethods": ["card", "paypal", "applepay", "googlepay"],
  "hideOtherPaymentMethods": false
}
```

<div className="spacer-md" />

## FAQs

<Accordion title="Which payment methods can I preselect?" icon="fa-question-circle">
  Any method supported for the buyer's region and currency may be preselected in Inline checkout.
</Accordion>

<Accordion title="Can these settings be used with 1ClickPay?" icon="fa-question-circle">
  Yes. 1ClickPay appears when card payments are available. If card is hidden or disabled, 1ClickPay is also hidden.
</Accordion>

<Accordion title="Does paymentMethodOrder change express methods?" icon="fa-question-circle">
  No. In Stacked checkout, express methods follow a fixed order. The parameter only reorders accordion methods.
</Accordion>

<Accordion title="Can customers choose another method?" icon="fa-question-circle">
  Yes. Unless you hide or allow-list methods, buyers can select any other supported method.
</Accordion>

<Accordion title="Do I need a specific SBL version?" icon="fa-question-circle">
  Yes. Use the latest version of the FastSpring Store Builder Library to ensure all configuration options are supported.
</Accordion>

<div className="spacer-sm" />
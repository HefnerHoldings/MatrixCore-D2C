# Embedded payment management

Allow customers to manage subscription payment methods directly on your website.

Embedded Payment Management components enable your customers to manage their payment methods (add, update, and delete) without leaving your website. By keeping the entire experience on-page, you reduce friction, maintain brand consistency, and prevent the drop-off often associated with external redirects.

When a customer clicks an **Update payment method** link on your site, the component initializes securely. After the customer makes changes, FastSpring automatically updates the records associated with their subscription.

<div class="spacer-md" />

## Step 1: Create and customize

Use the FastSpring app to generate, configure, and style your payment components.

<div class="spacer-sm" />

<Tabs>
  <Tab title="Create">
    To create an embedded payment management component, follow the steps below.

```
1. In the FastSpring app, go to **Developer Tools** > **Payment Component**.

   > **Note:** If you haven’t created a Payment Management Component before, you will see a welcome page.

2. Click **Create** (top right).

3. At the top of the page, enter a **payment-component-unique-id**. This ID will be used in your code implementation.

4. Click **Create**. Your new component card will appear on the dashboard.

   <div class="spacer-sm" />

<Accordion title="How is payment data stored?" icon="fa-shield-halved">
  FastSpring does not store raw credit card, PayPal, or SEPA information. Instead, we tokenize the information and store the token with the account.

  Tokenization only occurs if:

  1. The order contains one or more automatic or managed subscriptions.
  2. The customer selected the **Securely save payment details** checkbox for a manual-renewal subscription.

  > **Note:** FastSpring does not share stored payment tokens. Customers can view the last four digits of their credit card in their portal, but only they can see it.
</Accordion>
```

  </Tab>

  <Tab title="Copy">
    You can duplicate an existing component to retain its styling settings.

```
1. In the FastSpring app, go to **Developer Tools** > **Payment Component**. Locate the component card you want to copy.
2. Click on the **ellipsis (<i class="fa-solid fa-ellipsis" />)** in the top-right corner of the card. An options dropdown opens.
3. Select **Copy**.
4. Enter a new **payment-component-unique-id** for the copy.
5. Click **Create**.

> **Note:** Styling settings are copied to the new component, but whitelisted domains are not. You must whitelist your domains again for the new component.
```

  </Tab>

  <Tab title="Delete">
    You can delete an existing component.

```
1. In the FastSpring app, go to **Developer Tools** > **Payment Component**. Locate the component card you want to delete.
2. Click on the **ellipsis (<i class="fa-solid fa-ellipsis" />)** in the top-right corner of the card. An options dropdown opens.
3. Select **Delete** > **Yes, Delete**.

   > **Warning:** Deleting a component is a permanent action and cannot be undone.
```

  </Tab>
</Tabs>

<div class="spacer-md" />

### Customize styling

Click anywhere on a component card to open the styling editor. The editor provides a side-by-side preview of your changes. The preview is a static example and may not match the exact interactive behavior of the live component on your site.

<div class="spacer-sm" />

<Accordion title="Modal Theme" icon="fa-window-maximize">
  <div class="spacer-sm" />

* **Modal Background Color:** Select the background color for the main popup window.
* **Corner Radius:** Define the roundness of the modal's corners (in pixels).

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Text" icon="fa-font">
  <div class="spacer-sm" />

* **Font:** Select the font family for all text in the component (e.g., Helvetica Neue, Arial).
* **Title Text Color:** Set the color for all headings.
* **Body Text Color:** Set the color for standard text.
* **Error Message Text Color:** Set the color for error alerts (e.g., expired card warnings).

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Payment Method Display" icon="fa-credit-card">
  <div class="spacer-sm" />

* **Payment Method Background Color:** Background color for active payment method items.
* **Payment Method Border Color:** Border color for non-default payment methods.
* **Payment Method Corner Radius:** Roundness of the payment method list items.
* **Payment Method Logos Light/Dark Mode:** Toggle between Light Mode or Dark Mode for card brand logos.
* **Expired Payment Method Background Color:** Background color for expired payment methods.
* **"Default" Payment Method Border Color:** Highlight border color for the primary subscription payment method.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="CTA buttons" icon="fa-square-check">
  <div class="spacer-sm" />

**Primary Buttons (Save/Confirm)**

* **Primary Button Color:** Default background color.
* **Primary Button Color on Hover:** Background color when hovering.
* **Primary Button Text Color:** Text color.
* **Primary Button Text Color on Hover:** Text color when hovering.

**Secondary Buttons (Cancel)**

* **Secondary Button Color:** Default background color.

* **Secondary Button Color on Hover:** Background color when hovering.

* **Secondary Button Text Color:** Text color.

* **Secondary Button Text Color on Hover:** Text color when hovering.

* **Button Corner Radius:** Roundness of the buttons (in pixels).

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Links" icon="fa-link">
  <div class="spacer-sm" />

* **Link Color:** Color for all clickable links.
* **Link Color on Hover:** Color when hovering over a link.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Input Fields" icon="fa-keyboard">
  <div class="spacer-sm" />

* **Input Field Background Color:** Background color for text entry fields.
* **Input Field Border Color:** Default border color.
* **Input Field Border Color on Focus:** Border color when the user clicks into the field.

  <div class="spacer-sm" />
</Accordion>

<div class="spacer-md" />

## Step 2: Implementation

Once customized, you must integrate the component into your website. This process involves whitelisting your domain for security, adding the EPML library script, and initializing the session with the customer's authenticated data.

<div class="spacer-sm" />

### 2.1 Whitelist your domain

For security, the component will only load on domains you have explicitly approved.

1. In the FastSpring app, go to **Developer Tools** > **Payment Component**. Locate the component card you want to whitelist.
2. Click **Implement** on your component card. The **Implementation** page opens.
3. In the **Whitelist your domain** text area, enter your domain(s) (e.g., `https://www.example.com`). Make sure to include `https://` at the beginning.
4. Click **Save**.

<div class="spacer-sm" />

### 2.2 Embed the script

Copy the EPML script from the **Implementation** page and paste it into the header or footer of your website.

```html
<script src="https://epml.onfastspring.com/epml/epml.min.js"
        data-payment-component-id="your-unique-component-id"
        id="fsc-epml">
</script>
```

With the above script included, two methods (`init` and `paymentManagementComponent`) will be exposed in the `fastspring.epml` namespace.

<div class="spacer-sm" />

### 2.3 Initialize the library

After the script loads, the `fastspring.epml` namespace exposes the `init` method. Call this method to authenticate the session.

```javascript
// The parameter is the Authenticated Account Management URL
fastspring.empl.init({authenticatedURL});
```

> **How to get the URL:** Use the <a href="https://developer.fastspring.com/reference/retrieve-authenticated-account-management-url">Retrieve authenticated account management URL</a> endpoint (`/accounts/{account_id}/authenticate`) to generate this link server-side.

<div class="spacer-sm" />

### 2.4 Trigger the component

Add a subscription management link or button at an appropriate location on your site. Call the `paymentManagementComponent` method when the button is clicked. This method will open the embedded payment management component in a pop-up.

```javascript
// Parameter 1: Subscription ID (Required)
// Parameter 2: ISO Language Code (Optional, defaults to 'en')
fastspring.epml.paymentManagementComponent('subscription-id-123', 'en');
```

<div class="spacer-sm" />

### 2.5 Test the component

To test the component without processing real payments, initialize the library using a test-mode URL.

1. Generate the authenticated URL as described in **Step 2.3**.
2. Modify the URL by appending `.test` to your checkout subdomain.
   * **Live:** `https://yourstore.onfastspring.com/...`
   * **Test:** `https://yourstore.test.onfastspring.com/...`
3. Pass this test URL to the `fastspring.epml.init()` method.

This loads the component in test mode, allowing you to use <a href="https://developer.fastspring.com/docs/test-orders">FastSpring test card numbers</a> to add and update payment methods.

<div class="spacer-md" />

## Customer experience

The component allows customers to view a list of all saved payment methods. The method associated with the current subscription is marked as **Default** and appears at the top.

* **Manage Existing:** Customers can view and manage credit cards, PayPal, Amazon Pay, ACH, and SEPA accounts saved on file.

* **Add New:** Customers can add new Credit Cards (global), PayPal, and Amazon Pay accounts.

  > **Note:** ACH and SEPA cannot be added as new methods here.

* **Update Default:** Customers can switch their default payment method. The new default will be charged at the next rebill.

  > **Note:** ACH and SEPA cannot be set as default.

* **Edit:** Update details for Credit Cards and PayPal (ACH/SEPA/Amazon Pay cannot be edited).

* **Delete:** Remove unused methods. The current **Default** method cannot be deleted until a new default is selected.

<div class="spacer-md" />

## FAQs

<Accordion title="Why isn't the component loading on my website?" icon="fa-circle-question">
  <div class="spacer-sm" />

* Check the **Implement** tab in the Dashboard.
* Ensure your domain is whitelisted and includes `https://`.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Why does the component work for some subscriptions but not others?" icon="fa-circle-question">
  <div class="spacer-sm" />

* The component requires an **automatic** or **managed** subscription (one with a saved payment method).
* If a customer has a manual subscription, they must first complete a renewal order and opt-in to saving their payment details.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="I have a saved payment method, why won't it load?" icon="fa-circle-question">
  <div class="spacer-sm" />

* Verify that the `subscriptionID` passed to the `paymentManagementComponent` function matches the active subscription for that customer.

  <div class="spacer-sm" />
</Accordion>
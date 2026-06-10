# Configure cancellation survey

Learn how to customize the cancellation survey reasons your customers see when they cancel a subscription.

Use the **Cancel Survey** feature to configure a customized cancellation survey that appears when a customer initiates a subscription cancellation. This feature enables sellers to gather valuable insights into customer churn, allowing them to enhance retention strategies and refine their offerings.

<div class="spacer-md" />

## Cancellation survey reasons

When a customer initiates a cancellation, they’ll see the reasons you select below. Enable or disable any of these to tailor your feedback collection:

* **Cost:** The price no longer fits my budget.
* **Need:** The service doesn’t meet my needs.
* **Usability:** I experienced technical issues or found it hard to navigate.
* **Support:** My experience with customer support was unsatisfactory.
* **Integration:** It doesn’t work well with my existing tools or systems.
* **Alternative:** I switched to a different product or needed missing features.
* **Other:** (Always included)

> **Default Other reason:** The **Other** reason option is always included and cannot be toggled off. Use it to let customers provide free-form feedback.

<div class="spacer-md" />

## Configure cancellation survey reasons

Sellers can customize the cancellation survey reasons to match their business needs. By selecting from a predefined list, you control which options appear when customers cancel their subscriptions.

In the FastSpring app, follow these steps to control which reasons appear:

1. Go to **Settings** > **Store Settings** > **Catalog**.

2. Scroll to **Cancellation & Retention** > **Select Cancellation Reasons**.

3. Check or uncheck each reason to enable or disable it. Only the selected reasons will appear in the cancellation survey.

   <Image alt="Select Cancellation Reasons" border={false} src="https://files.readme.io/1fb782e84647c56a9c6ba2ab279b61dbaac571cb4b18b9f27a17da34db3a0e16-seller_cancel-survey_config.png" />

4. Click **Save**.

<div class="spacer-md" />

## How do sellers and customers experience the cancellation survey?

This section outlines how sellers and customers interact with the cancellation survey during the cancellation process.

<Tabs>
  <Tab title="Seller Experience" icon="fa-briefcase">
    This workflow describes how sellers and support teams initiate a cancellation, record survey feedback, and update subscription statuses.

```
1. In the FastSpring app, navigate to **Sales > Subscriptions**. Select the customer subscription you want to cancel to open the subscription details **Overview** page.

2. Click **Cancel** in the top-right corner of the **Overview** page; the **Cancel Subscription** modal appears.

   ![Seller Cancel Modal](https://files.readme.io/1e0cf72912a78d8d639c705575e5ab767713a3b457318751d813a9b7c6f3f3cf-seller_cancel-survey.png)

3. In the **Cancel Subscription** modal, document the cancellation by:
   * Selecting a cancellation reason from the predefined list.
   * Adding any additional comments (optional).
   * Specifying whether the cancellation takes effect immediately or at the end of the current billing cycle.

4. Click **Cancel Subscription** to finalize your selections. The subscription status updates to **Canceled**, and the details page refreshes with all relevant data for record-keeping.
```

  </Tab>

  <Tab title="Customer Experience" icon="fa-user">
    This workflow describes how customers cancel a subscription, provide feedback, and confirm the cancellation via the portal.

```
1. In your account management portal, locate the subscription you wish to cancel and click the **Manage** drop-down menu > **Cancel Subscription**.

2. If your subscription can be paused, a prompt appears offering two options:
   * **Pause subscription:** Temporarily pause your subscription.
   * **Cancel anyway:** Proceed with cancellation.
   > **Note:** The cancellation feedback screen appears directly if the pause option is unavailable.

3. In the cancellation feedback screen, document your cancellation decision by:

   * Selecting a cancellation reason from the provided list.
   * Adding any additional feedback or comments in the text area (optional).

   ![Customer Cancel Survey](https://files.readme.io/53b1be999c3ebf7130c9b688cf7e7b0460eccb5781a1200785f84f853dbda9b3-AMP_cancel-survey.png)

4. Click **Submit and cancel subscription** to submit your feedback; a brief loading animation indicates your cancellation is being processed.

5. Once complete, the subscription details page updates to display the status as **Canceled**, which you can verify anytime in your account management portal.
```

  </Tab>
</Tabs>

<div class="spacer-md" />

## Retrieve survey responses via API

After customers submit their feedback, sellers can retrieve all responses using the [Query cancel survey responses](https://developer.fastspring.com/reference/query-cancel-survey-responses) endpoint. This is useful for integrating survey results into your own reporting or analytics pipeline.

```http
GET https://api.fastspring.com/cancelSurvey/responses
```

See the complete reference at [Query cancel survey responses](https://developer.fastspring.com/reference/query-cancel-survey-responses).
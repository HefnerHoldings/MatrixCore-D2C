# Subscription Related Webhoooks

Overview of subscription-related webhooks

Each subscription instance has a unique subscription ID, which you can obtain through webhooks or API requests. Use the following webhooks to track and manage new and existing subscription instances:

* **[subscription.activated](https://developer.fastspring.com/reference/subscriptionactivated)**: A customer successfully purchased a subscription.
* **[subscription.updated](https://developer.fastspring.com/reference/subscriptionupdated)**: You edited an active subscription in the app or with the API.
* **[subscription.trial.reminder](https://developer.fastspring.com/reference/subscriptiontrialreminder)**: A customer received a free trial reminder notification.
* **[subscription.payment.reminder](https://developer.fastspring.com/reference/subscriptionpaymentreminder)**: A customer received a payment reminder notification.
* **[subscription.charge.completed](https://developer.fastspring.com/reference/subscriptionchargecompleted)**: FastSpring successfully rebilled a customer for their subscription.
* **[subscription.charge.failed](https://developer.fastspring.com/reference/subscriptionchargefailed)**: A rebill transaction failed.
* **[subscription.payment.overdue](https://developer.fastspring.com/reference/subscriptionpaymentoverdue)**: A customer received an overdue payment notification.
* **[subscription.canceled](https://developer.fastspring.com/reference/subscriptioncanceled)**: You or a customer canceled an active subscription.
* **[subscription.uncanceled](https://developer.fastspring.com/reference/subscriptionuncanceled)**: Remove a subscription cancelation.
* **[subscription.deactivated](https://developer.fastspring.com/reference/subscriptiondeactivated)**: You or FastSpring deactivated a canceled subscription.

When [Webhook Expansion](https://developer.fastspring.com/reference/webhook-expansion) is enabled, webhooks return the full subscription payload, consisting of all information related to that subscription instance. Otherwise, the webhook only returns the subscription ID.
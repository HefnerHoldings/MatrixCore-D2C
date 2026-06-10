# Prevent trial hopping

Learn how to block customers from abusing multiple free trials.

Use the **Prevent Trial Hopping** feature to block repeated free-trial signups with the same email on your checkout. This feature applies only to trials without a payment method. When enabled, users attempting a second free trial with an existing trial email are prompted to use a different email or upgrade.

<div class="spacer-md" />

## How it works

Use **Prevent Trial Hopping** to enforce one free, cardless trial per email on your checkout.

<div class="spacer-sm" />

<Cards columns={3}>
  <Card title="Active trials" icon="fa-shield-check">
    Blocks any new trial attempts using an email that is already associated with an active trial.
  </Card>

  <Card title="During reactivation" icon="fa-clock">
    Prompts users with an expired trial (within the reactivation period) to add payment before restarting.
  </Card>

  <Card title="After reactivation" icon="fa-ban">
    Requires the user to use a different email address or upgrade to a paid plan once the reactivation window has passed.
  </Card>
</Cards>

<div class="spacer-sm" />

### Benefits

* Reduces trial abuse and preserves the value of your offer.
* Ensures a fair trial experience for genuine prospects.
* Encourages upgrades by guiding repeat sign-ups toward paid plans.

<div class="spacer-md" />

## Enable trial hopping prevention

Enable trial hopping prevention in your store by following these steps in the FastSpring app:

1. Go to **Settings** > **Store Settings** > **Catalog** > **Subscriptions**.
2. Select **Prevent Trial Hopping**.
3. Click **Save**.

<div class="spacer-sm" />

### Checkout examples

<Cards columns={2}>
  <Card title="Popup checkout">
    ![Popup checkout](https://fastspring.com/wp-content/uploads/2023/10/Pop-up-showcase.png)
  </Card>

  <Card title="Web checkout">
    ![Web checkout](https://fastspring.com/wp-content/uploads/2023/10/Web-showcase.png)
  </Card>
</Cards>

<div class="spacer-md" />

## FAQs

<Accordion title="Does this affect trials with payment methods or paid trials?" icon="fa-circle-question">
  <div class="spacer-sm" />

No. It applies only to free trials without payment methods.

  <div class="spacer-sm" />
</Accordion>

<Accordion title="Is Prevent Trial Hopping supported on embedded checkouts?" icon="fa-window-maximize">
  <div class="spacer-sm" />

No. Prevent Trial Hopping works only on popup and web checkouts.

  <div class="spacer-sm" />
</Accordion>
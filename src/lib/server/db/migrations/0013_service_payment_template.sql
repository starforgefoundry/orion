INSERT INTO "email_template" ("key", "subject", "body") VALUES ('service_payment', '{{serviceName}} Request Payment', $tpl$<h3>Howdy, {{customerName}}!</h3>

<p>
  Your {{serviceName}} request has been priced and is ready for payment.
  <strong>The total is ${{total}}.</strong>
</p>

<p>
  You can see the full price breakdown and pay with a card here:
  <a href="{{paymentUrl}}">Pay Now</a>
</p>

<p>Please pay before you pick up your order.</p>

<p>If you have any questions, feel free to reply to this email.</p>

<p>Thanks!</p>

<p>Starforge Foundry</p>
$tpl$);

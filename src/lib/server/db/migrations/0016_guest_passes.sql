ALTER TABLE "day_pass" ALTER COLUMN "square_order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "day_pass" ADD COLUMN "host_member_id" text;--> statement-breakpoint
ALTER TABLE "day_pass" ADD COLUMN "host_cycle_end_date" text;--> statement-breakpoint
ALTER TABLE "day_pass" ADD CONSTRAINT "day_pass_host_member_id_member_id_fk" FOREIGN KEY ("host_member_id") REFERENCES "public"."member"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "day_pass_host_cycle_idx" ON "day_pass" USING btree ("host_member_id","host_cycle_end_date");--> statement-breakpoint
CREATE UNIQUE INDEX "day_pass_host_unused_idx" ON "day_pass" USING btree ("host_member_id") WHERE "day_pass"."used_date" is null;
--> statement-breakpoint
INSERT INTO "email_template" ("key", "subject", "body") VALUES ('guest_pass', '{{hostName}} gave you a Starforge Foundry Day Pass', $tpl$<h3>Howdy, {{guestName}}!</h3>

<p>{{hostName}} is a member of Starforge Foundry and gave you a free day pass.</p>

<h4>Your Day Pass</h4>
<p>
  Scan this QR code at the front desk kiosk on the day you visit. The pass is good for one day. If
  you haven't signed our liability waiver yet, the kiosk will walk you through it.
</p>
<p><img src="{{passQrImageUrl}}" alt="Day pass QR code" width="200" height="200" /></p>
<p><a href="{{passUrl}}">Add your pass to Apple or Google Wallet</a></p>

<p>If you have any questions, feel free to reply to this email.</p>

<p>Thanks!</p>

<p>Starforge Foundry</p>
$tpl$);

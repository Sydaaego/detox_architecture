BEGIN;

CREATE SCHEMA "activity";

CREATE SCHEMA "audit";

CREATE SCHEMA "billing";

CREATE SCHEMA "catalog";

CREATE SCHEMA "comms";

CREATE SCHEMA "health";

CREATE SCHEMA "identity";

CREATE TABLE "activity"."habits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "item_id" UUID,
    "sealed" BYTEA NOT NULL,
    "archived_on" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "habits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity"."habit_checks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "habit_id" UUID NOT NULL,
    "local_day" DATE NOT NULL,
    "occurrence" INTEGER NOT NULL DEFAULT 1,
    "value" DECIMAL(24,8),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "request_id" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "habit_checks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity"."daily_metrics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "local_day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "value" DECIMAL(24,8) NOT NULL,
    "unit" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_metrics_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity"."reminders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "habit_id" UUID,
    "target_id" UUID NOT NULL,
    "local_time" TIME(0) NOT NULL,
    "zone" TEXT NOT NULL,
    "disabled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."access_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_ref" UUID NOT NULL,
    "subject_ref" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_log_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."admin_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_ref" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_ref" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_ref" UUID,
    "event_type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "event_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "billing"."subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "tier" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "trial" BOOLEAN NOT NULL DEFAULT false,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "billing"."payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "subscription_id" UUID,
    "booking_id" UUID,
    "provider_ref" TEXT NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'RUB',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "receipt_ref" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "billing"."trainer_accruals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trainer_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "period" DATE NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainer_accruals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "billing"."lab_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "price_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "sealed_barcode" BYTEA,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payment_status" TEXT NOT NULL DEFAULT 'unpaid',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_bookings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "billing"."ai_usage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost_micros" BIGINT,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."labs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "labs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."lab_packages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "lab_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_packages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."lab_prices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "package_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'RUB',
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_until" TIMESTAMPTZ(6),
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_prices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."product_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "marketplace" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."practices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog"."methods" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "methods_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "link_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender" TEXT NOT NULL,
    "sealed" BYTEA NOT NULL,
    "key_version" TEXT NOT NULL,
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."ai_memory" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "message_id" UUID,
    "purpose" TEXT NOT NULL,
    "sealed" BYTEA NOT NULL,
    "revision" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_memory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."assistant_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "sealed" BYTEA NOT NULL,
    "decided_at" TIMESTAMPTZ(6),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."feedback" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "message_id" UUID,
    "sealed" BYTEA NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comms"."push_targets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "sealed" BYTEA NOT NULL,
    "key_version" TEXT NOT NULL,
    "target_hash" TEXT NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_targets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."profile_facts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "fact_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "sealed" BYTEA NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_facts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."psych_notes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "period_end" DATE NOT NULL,
    "revision" INTEGER NOT NULL,
    "sealed_summary" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "psych_notes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."health_scores" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "scored_on" DATE NOT NULL,
    "revision" INTEGER NOT NULL,
    "score" DECIMAL(24,8),
    "sealed_basis" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_scores_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."biomarkers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "fallback_range" JSONB,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biomarkers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."biomarker_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "biomarker_id" UUID NOT NULL,
    "lab_id" UUID,
    "alias" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biomarker_aliases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."lab_uploads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_uploads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."lab_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "upload_id" UUID NOT NULL,
    "biomarker_id" UUID,
    "line_no" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "value" DECIMAL(24,8),
    "unit" TEXT,
    "original" BYTEA NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_results_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."analyses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "upload_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "sealed" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analyses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."plan_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "profile_revision" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "author_id" UUID,
    "analysis_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "accepted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."plan_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "exercise_id" UUID,
    "practice_id" UUID,
    "sealed" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."exercises" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "source_language" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "provenance" TEXT NOT NULL,
    "license" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exercises_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "role" TEXT NOT NULL DEFAULT 'participant',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "birth_date" DATE,
    "zone" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "tier" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."persons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "sealed" BYTEA NOT NULL,
    "key_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "persons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."logins" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "subject_hash" TEXT NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logins_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_seen" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "slot" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."consents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "signed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "proof_id" UUID NOT NULL,
    "signer_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."trainers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "referral_code" TEXT NOT NULL,
    "sealed_profile" BYTEA,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "identity"."trainer_clients" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trainer_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "since" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainer_clients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "health"."_PackageBiomarkers" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_PackageBiomarkers_AB_pkey" PRIMARY KEY ("A","B")
);

CREATE INDEX "habits_user_id_idx" ON "activity"."habits"("user_id");

CREATE INDEX "habits_item_id_user_id_idx" ON "activity"."habits"("item_id", "user_id");

CREATE UNIQUE INDEX "habits_id_user_id_key" ON "activity"."habits"("id", "user_id");

CREATE UNIQUE INDEX "habit_checks_habit_id_local_day_occurrence_key" ON "activity"."habit_checks"("habit_id", "local_day", "occurrence");

CREATE UNIQUE INDEX "habit_checks_user_id_request_id_key" ON "activity"."habit_checks"("user_id", "request_id");

CREATE UNIQUE INDEX "daily_metrics_user_id_local_day_kind_source_key" ON "activity"."daily_metrics"("user_id", "local_day", "kind", "source");

CREATE INDEX "reminders_user_id_idx" ON "activity"."reminders"("user_id");

CREATE INDEX "reminders_habit_id_user_id_idx" ON "activity"."reminders"("habit_id", "user_id");

CREATE INDEX "reminders_target_id_user_id_idx" ON "activity"."reminders"("target_id", "user_id");

CREATE UNIQUE INDEX "admin_actions_request_id_key" ON "audit"."admin_actions"("request_id");

CREATE UNIQUE INDEX "events_event_key_key" ON "audit"."events"("event_key");

CREATE INDEX "subscriptions_user_id_idx" ON "billing"."subscriptions"("user_id");

CREATE UNIQUE INDEX "subscriptions_id_user_id_key" ON "billing"."subscriptions"("id", "user_id");

CREATE INDEX "payments_user_id_idx" ON "billing"."payments"("user_id");

CREATE INDEX "payments_subscription_id_user_id_idx" ON "billing"."payments"("subscription_id", "user_id");

CREATE INDEX "payments_booking_id_user_id_idx" ON "billing"."payments"("booking_id", "user_id");

CREATE UNIQUE INDEX "payments_provider_ref_key" ON "billing"."payments"("provider_ref");

CREATE INDEX "trainer_accruals_trainer_id_idx" ON "billing"."trainer_accruals"("trainer_id");

CREATE UNIQUE INDEX "trainer_accruals_link_id_period_reason_key" ON "billing"."trainer_accruals"("link_id", "period", "reason");

CREATE INDEX "lab_bookings_user_id_idx" ON "billing"."lab_bookings"("user_id");

CREATE INDEX "lab_bookings_price_id_idx" ON "billing"."lab_bookings"("price_id");

CREATE UNIQUE INDEX "lab_bookings_id_user_id_key" ON "billing"."lab_bookings"("id", "user_id");

CREATE INDEX "ai_usage_user_id_idx" ON "billing"."ai_usage"("user_id");

CREATE UNIQUE INDEX "ai_usage_request_id_key" ON "billing"."ai_usage"("request_id");

CREATE UNIQUE INDEX "labs_source_source_key_revision_key" ON "catalog"."labs"("source", "source_key", "revision");

CREATE INDEX "lab_packages_lab_id_idx" ON "catalog"."lab_packages"("lab_id");

CREATE UNIQUE INDEX "lab_packages_source_source_key_revision_key" ON "catalog"."lab_packages"("source", "source_key", "revision");

CREATE INDEX "lab_prices_package_id_idx" ON "catalog"."lab_prices"("package_id");

CREATE UNIQUE INDEX "lab_prices_source_source_key_revision_key" ON "catalog"."lab_prices"("source", "source_key", "revision");

CREATE UNIQUE INDEX "products_source_source_key_revision_key" ON "catalog"."products"("source", "source_key", "revision");

CREATE INDEX "product_links_product_id_idx" ON "catalog"."product_links"("product_id");

CREATE UNIQUE INDEX "product_links_source_source_key_revision_key" ON "catalog"."product_links"("source", "source_key", "revision");

CREATE UNIQUE INDEX "practices_source_source_key_revision_key" ON "catalog"."practices"("source", "source_key", "revision");

CREATE UNIQUE INDEX "methods_source_source_key_revision_key" ON "catalog"."methods"("source", "source_key", "revision");

CREATE INDEX "conversations_user_id_idx" ON "comms"."conversations"("user_id");

CREATE INDEX "conversations_link_id_user_id_idx" ON "comms"."conversations"("link_id", "user_id");

CREATE UNIQUE INDEX "conversations_id_user_id_key" ON "comms"."conversations"("id", "user_id");

CREATE INDEX "messages_conversation_id_user_id_idx" ON "comms"."messages"("conversation_id", "user_id");

CREATE UNIQUE INDEX "messages_user_id_request_id_key" ON "comms"."messages"("user_id", "request_id");

CREATE UNIQUE INDEX "messages_id_user_id_key" ON "comms"."messages"("id", "user_id");

CREATE INDEX "ai_memory_user_id_idx" ON "comms"."ai_memory"("user_id");

CREATE INDEX "ai_memory_message_id_user_id_idx" ON "comms"."ai_memory"("message_id", "user_id");

CREATE INDEX "assistant_actions_user_id_idx" ON "comms"."assistant_actions"("user_id");

CREATE UNIQUE INDEX "assistant_actions_message_id_kind_key" ON "comms"."assistant_actions"("message_id", "kind");

CREATE INDEX "feedback_user_id_idx" ON "comms"."feedback"("user_id");

CREATE INDEX "feedback_message_id_user_id_idx" ON "comms"."feedback"("message_id", "user_id");

CREATE INDEX "push_targets_user_id_idx" ON "comms"."push_targets"("user_id");

CREATE UNIQUE INDEX "push_targets_id_user_id_key" ON "comms"."push_targets"("id", "user_id");

CREATE UNIQUE INDEX "push_targets_channel_target_hash_key" ON "comms"."push_targets"("channel", "target_hash");

CREATE UNIQUE INDEX "profile_facts_user_id_fact_key_revision_key" ON "health"."profile_facts"("user_id", "fact_key", "revision");

CREATE UNIQUE INDEX "psych_notes_user_id_period_end_revision_key" ON "health"."psych_notes"("user_id", "period_end", "revision");

CREATE UNIQUE INDEX "health_scores_user_id_scored_on_revision_key" ON "health"."health_scores"("user_id", "scored_on", "revision");

CREATE UNIQUE INDEX "biomarkers_source_source_key_revision_key" ON "health"."biomarkers"("source", "source_key", "revision");

CREATE INDEX "biomarker_aliases_biomarker_id_idx" ON "health"."biomarker_aliases"("biomarker_id");

CREATE INDEX "biomarker_aliases_lab_id_idx" ON "health"."biomarker_aliases"("lab_id");

CREATE UNIQUE INDEX "biomarker_aliases_source_source_key_revision_key" ON "health"."biomarker_aliases"("source", "source_key", "revision");

CREATE INDEX "lab_uploads_user_id_idx" ON "health"."lab_uploads"("user_id");

CREATE UNIQUE INDEX "lab_uploads_id_user_id_key" ON "health"."lab_uploads"("id", "user_id");

CREATE UNIQUE INDEX "lab_uploads_object_key_key" ON "health"."lab_uploads"("object_key");

CREATE INDEX "lab_results_user_id_idx" ON "health"."lab_results"("user_id");

CREATE INDEX "lab_results_biomarker_id_idx" ON "health"."lab_results"("biomarker_id");

CREATE UNIQUE INDEX "lab_results_upload_id_line_no_revision_key" ON "health"."lab_results"("upload_id", "line_no", "revision");

CREATE INDEX "analyses_user_id_idx" ON "health"."analyses"("user_id");

CREATE UNIQUE INDEX "analyses_upload_id_revision_key" ON "health"."analyses"("upload_id", "revision");

CREATE UNIQUE INDEX "analyses_id_user_id_key" ON "health"."analyses"("id", "user_id");

CREATE INDEX "plans_user_id_idx" ON "health"."plans"("user_id");

CREATE UNIQUE INDEX "plans_id_user_id_key" ON "health"."plans"("id", "user_id");

CREATE INDEX "plan_versions_user_id_idx" ON "health"."plan_versions"("user_id");

CREATE INDEX "plan_versions_author_id_idx" ON "health"."plan_versions"("author_id");

CREATE INDEX "plan_versions_analysis_id_user_id_idx" ON "health"."plan_versions"("analysis_id", "user_id");

CREATE UNIQUE INDEX "plan_versions_plan_id_revision_key" ON "health"."plan_versions"("plan_id", "revision");

CREATE UNIQUE INDEX "plan_versions_id_user_id_key" ON "health"."plan_versions"("id", "user_id");

CREATE INDEX "plan_items_user_id_idx" ON "health"."plan_items"("user_id");

CREATE INDEX "plan_items_exercise_id_idx" ON "health"."plan_items"("exercise_id");

CREATE INDEX "plan_items_practice_id_idx" ON "health"."plan_items"("practice_id");

CREATE UNIQUE INDEX "plan_items_version_id_weekday_position_key" ON "health"."plan_items"("version_id", "weekday", "position");

CREATE UNIQUE INDEX "plan_items_id_user_id_key" ON "health"."plan_items"("id", "user_id");

CREATE UNIQUE INDEX "exercises_source_source_key_revision_key" ON "health"."exercises"("source", "source_key", "revision");

CREATE UNIQUE INDEX "persons_user_id_key" ON "identity"."persons"("user_id");

CREATE INDEX "logins_user_id_idx" ON "identity"."logins"("user_id");

CREATE UNIQUE INDEX "logins_provider_subject_hash_key" ON "identity"."logins"("provider", "subject_hash");

CREATE INDEX "sessions_user_id_idx" ON "identity"."sessions"("user_id");

CREATE UNIQUE INDEX "sessions_token_hash_key" ON "identity"."sessions"("token_hash");

CREATE INDEX "consents_user_id_idx" ON "identity"."consents"("user_id");

CREATE INDEX "consents_signer_id_idx" ON "identity"."consents"("signer_id");

CREATE UNIQUE INDEX "consents_proof_id_purpose_user_id_signer_id_key" ON "identity"."consents"("proof_id", "purpose", "user_id", "signer_id");

CREATE UNIQUE INDEX "trainers_user_id_key" ON "identity"."trainers"("user_id");

CREATE UNIQUE INDEX "trainers_referral_code_key" ON "identity"."trainers"("referral_code");

CREATE INDEX "trainer_clients_trainer_id_idx" ON "identity"."trainer_clients"("trainer_id");

CREATE INDEX "trainer_clients_user_id_idx" ON "identity"."trainer_clients"("user_id");

CREATE UNIQUE INDEX "trainer_clients_id_user_id_key" ON "identity"."trainer_clients"("id", "user_id");

CREATE UNIQUE INDEX "trainer_clients_id_trainer_id_key" ON "identity"."trainer_clients"("id", "trainer_id");

CREATE INDEX "_PackageBiomarkers_B_index" ON "health"."_PackageBiomarkers"("B");

ALTER TABLE "activity"."habits" ADD CONSTRAINT "habits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."habits" ADD CONSTRAINT "habits_item_id_user_id_fkey" FOREIGN KEY ("item_id", "user_id") REFERENCES "health"."plan_items"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."habit_checks" ADD CONSTRAINT "habit_checks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."habit_checks" ADD CONSTRAINT "habit_checks_habit_id_user_id_fkey" FOREIGN KEY ("habit_id", "user_id") REFERENCES "activity"."habits"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."daily_metrics" ADD CONSTRAINT "daily_metrics_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."reminders" ADD CONSTRAINT "reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."reminders" ADD CONSTRAINT "reminders_habit_id_user_id_fkey" FOREIGN KEY ("habit_id", "user_id") REFERENCES "activity"."habits"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity"."reminders" ADD CONSTRAINT "reminders_target_id_user_id_fkey" FOREIGN KEY ("target_id", "user_id") REFERENCES "comms"."push_targets"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "billing"."subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_subscription_id_user_id_fkey" FOREIGN KEY ("subscription_id", "user_id") REFERENCES "billing"."subscriptions"("id", "user_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_booking_id_user_id_fkey" FOREIGN KEY ("booking_id", "user_id") REFERENCES "billing"."lab_bookings"("id", "user_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."trainer_accruals" ADD CONSTRAINT "trainer_accruals_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "identity"."trainers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."trainer_accruals" ADD CONSTRAINT "trainer_accruals_link_id_trainer_id_fkey" FOREIGN KEY ("link_id", "trainer_id") REFERENCES "identity"."trainer_clients"("id", "trainer_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."lab_bookings" ADD CONSTRAINT "lab_bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."lab_bookings" ADD CONSTRAINT "lab_bookings_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "catalog"."lab_prices"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "billing"."ai_usage" ADD CONSTRAINT "ai_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "catalog"."lab_packages" ADD CONSTRAINT "lab_packages_lab_id_fkey" FOREIGN KEY ("lab_id") REFERENCES "catalog"."labs"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "catalog"."lab_prices" ADD CONSTRAINT "lab_prices_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "catalog"."lab_packages"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "catalog"."product_links" ADD CONSTRAINT "product_links_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog"."products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "comms"."conversations" ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."conversations" ADD CONSTRAINT "conversations_link_id_user_id_fkey" FOREIGN KEY ("link_id", "user_id") REFERENCES "identity"."trainer_clients"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."messages" ADD CONSTRAINT "messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."messages" ADD CONSTRAINT "messages_conversation_id_user_id_fkey" FOREIGN KEY ("conversation_id", "user_id") REFERENCES "comms"."conversations"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."ai_memory" ADD CONSTRAINT "ai_memory_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."ai_memory" ADD CONSTRAINT "ai_memory_message_id_user_id_fkey" FOREIGN KEY ("message_id", "user_id") REFERENCES "comms"."messages"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."assistant_actions" ADD CONSTRAINT "assistant_actions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."assistant_actions" ADD CONSTRAINT "assistant_actions_message_id_user_id_fkey" FOREIGN KEY ("message_id", "user_id") REFERENCES "comms"."messages"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."feedback" ADD CONSTRAINT "feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."feedback" ADD CONSTRAINT "feedback_message_id_user_id_fkey" FOREIGN KEY ("message_id", "user_id") REFERENCES "comms"."messages"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "comms"."push_targets" ADD CONSTRAINT "push_targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."profile_facts" ADD CONSTRAINT "profile_facts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."psych_notes" ADD CONSTRAINT "psych_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."health_scores" ADD CONSTRAINT "health_scores_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."biomarker_aliases" ADD CONSTRAINT "biomarker_aliases_biomarker_id_fkey" FOREIGN KEY ("biomarker_id") REFERENCES "health"."biomarkers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "health"."biomarker_aliases" ADD CONSTRAINT "biomarker_aliases_lab_id_fkey" FOREIGN KEY ("lab_id") REFERENCES "catalog"."labs"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "health"."lab_uploads" ADD CONSTRAINT "lab_uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."lab_results" ADD CONSTRAINT "lab_results_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."lab_results" ADD CONSTRAINT "lab_results_upload_id_user_id_fkey" FOREIGN KEY ("upload_id", "user_id") REFERENCES "health"."lab_uploads"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."lab_results" ADD CONSTRAINT "lab_results_biomarker_id_fkey" FOREIGN KEY ("biomarker_id") REFERENCES "health"."biomarkers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "health"."analyses" ADD CONSTRAINT "analyses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."analyses" ADD CONSTRAINT "analyses_upload_id_user_id_fkey" FOREIGN KEY ("upload_id", "user_id") REFERENCES "health"."lab_uploads"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plans" ADD CONSTRAINT "plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_versions" ADD CONSTRAINT "plan_versions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_versions" ADD CONSTRAINT "plan_versions_plan_id_user_id_fkey" FOREIGN KEY ("plan_id", "user_id") REFERENCES "health"."plans"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_versions" ADD CONSTRAINT "plan_versions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_versions" ADD CONSTRAINT "plan_versions_analysis_id_user_id_fkey" FOREIGN KEY ("analysis_id", "user_id") REFERENCES "health"."analyses"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_items" ADD CONSTRAINT "plan_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_items" ADD CONSTRAINT "plan_items_version_id_user_id_fkey" FOREIGN KEY ("version_id", "user_id") REFERENCES "health"."plan_versions"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_items" ADD CONSTRAINT "plan_items_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "health"."exercises"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "health"."plan_items" ADD CONSTRAINT "plan_items_practice_id_fkey" FOREIGN KEY ("practice_id") REFERENCES "catalog"."practices"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "identity"."persons" ADD CONSTRAINT "persons_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "identity"."logins" ADD CONSTRAINT "logins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "identity"."sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "identity"."consents" ADD CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "identity"."consents" ADD CONSTRAINT "consents_signer_id_fkey" FOREIGN KEY ("signer_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "identity"."trainers" ADD CONSTRAINT "trainers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "identity"."trainer_clients" ADD CONSTRAINT "trainer_clients_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "identity"."trainers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "identity"."trainer_clients" ADD CONSTRAINT "trainer_clients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "health"."_PackageBiomarkers" ADD CONSTRAINT "_PackageBiomarkers_A_fkey" FOREIGN KEY ("A") REFERENCES "health"."biomarkers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "health"."_PackageBiomarkers" ADD CONSTRAINT "_PackageBiomarkers_B_fkey" FOREIGN KEY ("B") REFERENCES "catalog"."lab_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PostgreSQL invariants outside the Prisma datamodel.
ALTER TABLE identity.users ADD CHECK (role IN ('participant','trainer','editor','admin','guardian') AND btrim(status) <> '');
ALTER TABLE identity.sessions ADD CHECK (slot BETWEEN 1 AND 3 AND token_hash <> '');
ALTER TABLE identity.consents ADD CHECK (purpose <> '' AND version <> '' AND digest <> '');
ALTER TABLE health.lab_results ADD CHECK (line_no > 0 AND (confirmed_at IS NULL OR (biomarker_id IS NOT NULL AND value IS NOT NULL AND unit IS NOT NULL)));
ALTER TABLE health.plans ADD CHECK (ends_on >= starts_on);
ALTER TABLE health.plan_versions ADD CHECK (profile_revision > 0);
ALTER TABLE health.plan_items ADD CHECK (weekday BETWEEN 1 AND 7 AND position >= 0);
ALTER TABLE activity.habit_checks ADD CHECK (occurrence > 0);
ALTER TABLE comms.conversations ADD CHECK (kind IN ('assistant','psych','trainer') AND ((kind='trainer') = (link_id IS NOT NULL)));
ALTER TABLE catalog.lab_prices ADD CHECK (amount_minor >= 0 AND (valid_until IS NULL OR valid_until > valid_from));
ALTER TABLE billing.subscriptions ADD CHECK (ends_at > starts_at);
ALTER TABLE billing.payments ADD CHECK (amount_minor >= 0 AND num_nonnulls(subscription_id, booking_id) = 1);
ALTER TABLE billing.trainer_accruals ADD CHECK (amount_minor >= 0 AND EXTRACT(DAY FROM period) = 1);
ALTER TABLE billing.ai_usage ADD CHECK (input_tokens >= 0 AND output_tokens >= 0 AND cost_micros >= 0 AND (confirmed_at IS NULL OR (input_tokens IS NOT NULL AND output_tokens IS NOT NULL)));
ALTER TABLE activity.habit_checks ADD CHECK (revision > 0);
ALTER TABLE activity.daily_metrics ADD CHECK (revision > 0);
ALTER TABLE catalog.labs ADD CHECK (revision > 0);
ALTER TABLE catalog.labs ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.lab_packages ADD CHECK (revision > 0);
ALTER TABLE catalog.lab_packages ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.lab_prices ADD CHECK (revision > 0);
ALTER TABLE catalog.lab_prices ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.products ADD CHECK (revision > 0);
ALTER TABLE catalog.products ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.product_links ADD CHECK (revision > 0);
ALTER TABLE catalog.product_links ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.practices ADD CHECK (revision > 0);
ALTER TABLE catalog.practices ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE catalog.methods ADD CHECK (revision > 0);
ALTER TABLE catalog.methods ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE comms.ai_memory ADD CHECK (revision > 0);
ALTER TABLE comms.assistant_actions ADD CHECK (revision > 0);
ALTER TABLE health.profile_facts ADD CHECK (revision > 0);
ALTER TABLE health.psych_notes ADD CHECK (revision > 0);
ALTER TABLE health.health_scores ADD CHECK (revision > 0);
ALTER TABLE health.biomarkers ADD CHECK (revision > 0);
ALTER TABLE health.biomarkers ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE health.biomarker_aliases ADD CHECK (revision > 0);
ALTER TABLE health.biomarker_aliases ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE health.lab_uploads ADD CHECK (revision > 0);
ALTER TABLE health.lab_results ADD CHECK (revision > 0);
ALTER TABLE health.analyses ADD CHECK (revision > 0);
ALTER TABLE health.plan_versions ADD CHECK (revision > 0);
ALTER TABLE health.exercises ADD CHECK (revision > 0);
ALTER TABLE health.exercises ADD CHECK (reviewed_at IS NULL OR (license IS NOT NULL AND btrim(license) <> '' AND btrim(source) <> '' AND btrim(provenance) <> ''));
ALTER TABLE identity.users ADD CHECK (revision > 0);
CREATE UNIQUE INDEX sessions_live_slot ON identity.sessions(user_id, slot) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX trainer_clients_active ON identity.trainer_clients(user_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX plans_active ON health.plans(user_id) WHERE status = 'active';
CREATE UNIQUE INDEX plan_versions_active ON health.plan_versions(user_id) WHERE status = 'active';

CREATE FUNCTION identity.require_revocation_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
     (to_jsonb(OLD) - 'revoked_at') IS DISTINCT FROM (to_jsonb(NEW) - 'revoked_at') THEN
    RAISE EXCEPTION 'Immutable signature' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_revocation_only BEFORE UPDATE ON identity.consents
FOR EACH ROW EXECUTE FUNCTION identity.require_revocation_only();

-- Keep retained audit records independent of operational deletes.
CREATE FUNCTION audit.reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Append-only audit' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER access_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.access_log
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();
CREATE TRIGGER actions_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.admin_actions
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();
CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.events
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();

REVOKE ALL ON SCHEMA identity, health, activity, comms, catalog, billing, audit FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA identity, health, activity, comms, catalog, billing, audit FROM PUBLIC;
REVOKE ALL ON FUNCTION identity.require_revocation_only(), audit.reject_change() FROM PUBLIC;
COMMIT;

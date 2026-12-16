CREATE TABLE "usage_counters" (
	"bucket" text NOT NULL,
	"minute" integer NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "usage_counters_bucket_minute_pk" PRIMARY KEY("bucket","minute")
);
--> statement-breakpoint
CREATE TABLE "endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"method" text NOT NULL,
	"pattern" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "endpoints_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "endpoints_project_id_method_pattern_unique" UNIQUE("project_id","method","pattern"),
	CONSTRAINT "known_method" CHECK ("endpoints"."method" in ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'))
);
--> statement-breakpoint
CREATE TABLE "environments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"slug" varchar(60) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "environments_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "environments_project_id_slug_unique" UNIQUE("project_id","slug")
);
--> statement-breakpoint
CREATE TABLE "mock_api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"endpoint_id" uuid,
	"prefix" text NOT NULL,
	"digest" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "mock_api_keys_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "request_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"env_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer NOT NULL,
	"ms" integer NOT NULL,
	"version" integer NOT NULL,
	"detail" jsonb NOT NULL,
	CONSTRAINT "log_status" CHECK ("request_logs"."status" between 200 and 599)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(60) NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_slug_unique" UNIQUE("slug"),
	CONSTRAINT "valid_project" CHECK ("projects"."version">0 AND "projects"."data"->>'slug'="projects"."slug" AND "projects"."data"->>'id'="projects"."id"::text AND jsonb_typeof("projects"."data"->'routes')='array' AND jsonb_array_length("projects"."data"->'envs')>0),
	CONSTRAINT "scenario_bounds" CHECK (NOT jsonb_path_exists("projects"."data", '$.routes[*].configs.*.cases[*] ? (@.status < 200 || @.status > 599 || @.min < 0 || @.max > 10000 || @.min > @.max || @.weight < 0 || @.weight > 10000)'))
);
--> statement-breakpoint
CREATE TABLE "resource_records" (
	"project_id" uuid NOT NULL,
	"env_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"key" varchar(120) NOT NULL,
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_records_project_id_env_id_resource_id_key_pk" PRIMARY KEY("project_id","env_id","resource_id","key"),
	CONSTRAINT "record_id" CHECK ("resource_records"."body" ? 'id' AND "resource_records"."body"->>'id'="resource_records"."key")
);
--> statement-breakpoint
CREATE TABLE "resources" (
	"project_id" uuid NOT NULL,
	"env_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"fixtures" jsonb NOT NULL,
	CONSTRAINT "resources_project_id_env_id_resource_id_pk" PRIMARY KEY("project_id","env_id","resource_id"),
	CONSTRAINT "fixture_limit" CHECK (jsonb_array_length("resources"."fixtures")<=200)
);
--> statement-breakpoint
CREATE TABLE "config_revisions" (
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "config_revisions_project_id_version_pk" PRIMARY KEY("project_id","version")
);
--> statement-breakpoint
ALTER TABLE "endpoints" ADD CONSTRAINT "endpoints_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "environments" ADD CONSTRAINT "environments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mock_api_keys" ADD CONSTRAINT "mock_api_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mock_api_keys" ADD CONSTRAINT "mock_api_keys_project_id_endpoint_id_endpoints_project_id_id_fk" FOREIGN KEY ("project_id","endpoint_id") REFERENCES "public"."endpoints"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_logs" ADD CONSTRAINT "request_logs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_logs" ADD CONSTRAINT "request_logs_project_id_env_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","env_id") REFERENCES "public"."environments"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_records" ADD CONSTRAINT "resource_records_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_records" ADD CONSTRAINT "resource_records_project_id_env_id_resource_id_resources_project_id_env_id_resource_id_fk" FOREIGN KEY ("project_id","env_id","resource_id") REFERENCES "public"."resources"("project_id","env_id","resource_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_project_id_env_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","env_id") REFERENCES "public"."environments"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_revisions" ADD CONSTRAINT "config_revisions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_counters_minute_index" ON "usage_counters" USING btree ("minute");--> statement-breakpoint
CREATE INDEX "mock_api_keys_project_id_endpoint_id_index" ON "mock_api_keys" USING btree ("project_id","endpoint_id");--> statement-breakpoint
CREATE INDEX "request_logs_env_id_created_at_id_index" ON "request_logs" USING btree ("env_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "request_logs_env_id_id_index" ON "request_logs" USING btree ("env_id","id" DESC NULLS LAST);
CREATE TABLE "live_sessions" (
	"setlist_id" uuid PRIMARY KEY NOT NULL,
	"song_id" uuid NOT NULL,
	"leader" text NOT NULL,
	"leader_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_setlist_id_setlists_id_fk" FOREIGN KEY ("setlist_id") REFERENCES "public"."setlists"("id") ON DELETE cascade ON UPDATE no action;
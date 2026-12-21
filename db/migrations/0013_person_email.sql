-- Work emails for Project Planning people, one row per person who has one.
--
-- WHY THIS EXISTS. The Azure DevOps CSV export fills Assigned To with an
-- address, not a display name, so a plan exported to DevOps needs each owner's
-- work email. The planning tool (UF_Projects) kept one on every owner record;
-- 0011 dropped them because nothing read them yet.
--
-- THIS WIDENS 0011's PRIVACY EXCEPTION, ON PURPOSE AND BOUNDED. 0011 says
-- tl_person holds names and never addresses, and it stays true: tl_person gets
-- no column. The address lives in this separate table so that nothing that
-- reads tl_person -- the workspace feed, its change log, board payloads, the
-- activity view, all of which Project Planning VIEWERS receive -- can carry one
-- by accident. Only /api/timelines/people/emails reads or writes it, and that
-- route needs Planning settings edit (an admin holds it implicitly). PRODUCT.md
-- records the widened exception and its bounds.
--
-- NOT LOGGED. A change here writes no tl_change row and bumps no workspace rev:
-- the feed goes to viewers, so an address in it would be the leak this table is
-- separate to prevent. `updated_by` (an app_user sub, or NULL for the importer)
-- and `updated_at` say who set the current value; the previous one is gone.
--
-- STORED NORMALISED. Lower-case and trimmed, so the CHECK can refuse anything
-- else rather than two spellings of one mailbox. The pattern is deliberately
-- loose (something@something.tld, no whitespace): this is an export field,
-- not a deliverability check. 254 is the SMTP path limit.
--
-- ON DELETE CASCADE. Deleting a person deletes their address; a row naming no
-- person would be an address with no reason to keep it.
--
-- ADDITIVE. A preview deployment migrates production's database on first boot
-- while production still runs the old code; a new table the old code never
-- names cannot break it. OUTSIDE CLEAR_ORDER, like every tl_ table: writeSnapshot
-- never touches it.

CREATE TABLE tl_person_email (
  person_id  text NOT NULL REFERENCES tl_person (id) ON DELETE CASCADE,
  email      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT tl_person_email_pkey PRIMARY KEY (person_id),
  CONSTRAINT tl_person_email_normalised CHECK (
    email = lower(btrim(email))
    AND char_length(email) <= 254
    AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  )
);

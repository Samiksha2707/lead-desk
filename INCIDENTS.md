# Incident Reports – Lead Desk

## Bug 1: Late-night leads missing from the morning digest

**How it was identified:**  
The daily digest did not consistently include leads created during the late-night period in the previous IST calendar day.

**Root cause:**  
The digest date boundaries depended on the server's local timezone instead of explicitly using Indian Standard Time (IST).

**Fix implemented:**  
Updated the digest window calculation to use explicit IST timezone offsets (`+05:30`) for the start and end of the day.

**Regression test:**  
Added a test that changes the server timezone to UTC and verifies that the digest still calculates the correct IST boundaries.

---

## Bug 2: Daily lead counter resets on the live site

**How it was identified:**  
The dashboard's daily lead count worked locally but was unreliable in production.

**Root cause:**  
The counter was maintained in application memory. Production runs multiple AWS Lambda instances, and their memory is not shared or persistent.

**Fix implemented:**  
Replaced the in-memory counter with a database query that counts leads created within the current IST calendar day.

**Regression test:**  
Added a test that inserts a lead into the database and verifies that the statistics endpoint returns the correct daily count.

---

## Bug 3: Lead list becomes slow with hundreds of leads

**How it was identified:**  
The lead-list endpoint performed additional database queries for individual leads.

**Root cause:**  
The implementation used an N+1 query pattern to retrieve owner names and note counts. With network latency on database queries, this caused unnecessary delays.

**Fix implemented:**  
Replaced the repeated queries with a single SQL query using `LEFT JOIN`, `COUNT`, and `GROUP BY`.

**Regression test:**  
Added a test verifying that the lead list includes the correct owner name and notes count.

---

## Bug 4: Sales managers can see Accounts team leads

**How it was identified:**  
The lead access scope did not correctly restrict managers to their own team's leads.

**Root cause:**  
The access-control logic did not enforce team-based filtering for managers.

**Fix implemented:**  
Updated `leadScope()` so administrators can access all leads, managers can access only leads belonging to their team, and members remain restricted to their team and assigned or unassigned leads.

**Regression test:**  
Added a test confirming that a Sales manager can see Sales leads but cannot see Accounts leads.

---

## Bug 5: Existing notes appear empty after migration

**How it was identified:**  
Existing notes had empty `content` values after the notes-content migration.

**Root cause:**  
Migration `003_notes_content.sql` used an incorrect condition:

`WHERE content IS NOT NULL`

This skipped the existing records whose new `content` column was NULL.

**Fix implemented:**  
Created migration `004_backfill_notes_content.sql` to copy the legacy `body` values into `content` wherever `content IS NULL`. Existing production migrations were left unchanged.

**Regression test:**  
Added a test that recreates a database with migrations 001–003, inserts a legacy note, applies migration 004, and verifies that its content is restored.

---

## Bug 6: Duplicate enquiry submissions and thank-you emails

**How it was identified:**  
Repeated submissions using the same submission ID could create duplicate lead records and thank-you emails.

**Root cause:**  
The API sent the thank-you email before inserting the lead and did not enforce uniqueness for `submission_id`. Concurrent requests could therefore process the same submission more than once.

**Fix implemented:**  
Created migration `005_unique_submission_id.sql` with a partial unique index on `submission_id`. Updated the API to insert the lead first, return the existing lead for duplicate submissions, and send the thank-you email only after a successful new insertion. The frontend also disables the Send button while a request is in progress.

**Regression test:**  
Added a test that submits the same enquiry twice and verifies that only one lead and one thank-you email are created.

---

## Summary

All six reported issues were addressed through code changes, database migrations, and regression tests. The existing production migrations were preserved, and new database changes were added through numbered migrations.
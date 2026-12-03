# Utility rules

- Housekeeping reads and actions use only the current WIB date's room statuses, matching the calendar and room summary; historical dirty cells must neither override today's Ready state nor be changed by housekeeping actions.
- Cleaning profile statistics and history read paginated completed `room_daily_status` rows (`status = 'Aktif'`, `updated_by`) per outlet in WIB, keeping counts consistent with employee performance reports even above 1,000 rows.
- Room cleaning point criteria are stored per outlet and summed server-side into immutable snapshots (`cleaning_points`, `cleaning_criteria`) on `room_daily_status` when completed via `complete_housekeeping_with_criteria`, so later criteria edits or deletions cannot rewrite historical staff points.
-- Devices each person may have signed in on Individual and Family (H1, owner's choice
-- 2026-12-09): 6 on both, from 5 and 10. Free stays at 1. An admin can still change it in
-- Settings › Plan limits, or for one account with an exception.
UPDATE `plan_limits` SET `value` = 6, `updated_at` = cast(unixepoch('subsecond') * 1000 as integer)
  WHERE `key` = 'max_devices' AND `tier` IN ('individual', 'household');

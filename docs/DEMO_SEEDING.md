# Production demo data

`scripts/seed_demo.py` prepares a public demo calendar through the normal DoTogether registration, project, completion, and collaboration APIs. It does not connect to PostgreSQL, modify deployment settings, or access Portfolio.

## Dataset

The runner creates or reuses five normal accounts:

| Account | Department | Position |
| --- | --- | --- |
| DoTogether Demo (`demo@dotogether.test`) | Dev | Manager |
| Alex Kim (`alex.kim@dotogether.test`) | Dev | Manager |
| Jamie Lee (`jamie.lee@dotogether.test`) | Dev | Employee |
| Sarah Park (`sarah.park@dotogether.test`) | Design | Manager |
| Daniel Choi (`daniel.choi@dotogether.test`) | Design | Employee |

It creates 15 workplace projects dated December 2026 through January 2027: 7 Personal Projects and 8 Team Projects, with 13 accepted participant memberships and 3 completed projects. Dates and titles are fixed so reruns find the same records.

## Run

Use an operator-controlled terminal and enter the password for each account at the hidden prompt. The runner does not write passwords or bearer tokens to files or logs. Existing accounts are only logged into and checked; mismatched or privileged accounts cause the run to stop without changing their profile.

```sh
python scripts/seed_demo.py --api-origin https://dotogether-api.onrender.com
```

The runner creates missing accounts with the entered password. It creates projects only when no same-title project is visible to the expected owner. It reuses matching records and accepts only the expected pending invitations. Completed projects are marked complete only in the run that creates them. A conflicting existing project or invitation causes a safe stop; existing users and projects are never updated or deleted.

Run again after an interrupted connection to avoid duplicate records and resume expected pending invitation acceptances. If existing state conflicts with the seed definition, stop and review it rather than changing the record. A successful summary reports created and reused account/project counts. Verify the calendar in the Super Admin **All Calendars** view. Normal accounts continue to use the existing authorized-project calendar API.

The dataset contains synthetic names, reserved `dotogether.test` addresses, and no production customer information. A successful run leaves all 5 accounts and 15 projects in DoTogether for portfolio use.

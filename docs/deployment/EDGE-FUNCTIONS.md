# Supabase Edge Function deployment manifest

Audit date: 2026-12-14  
Project ref: `nvvxlucrilnclxswbpht`

The deployed project currently reports all listed functions as ACTIVE. Every deployed `index.ts` below was retrieved from Supabase and compared byte-for-byte with the corresponding GitHub file after synchronization: **14/14 exact matches**.

| Function | Deployed version | verify_jwt | Current frontend reference |
|---|---:|---|---|
| `hr-staffing` | 4 | true | No |
| `hr-employee-card` | 13 | true | Yes |
| `list-group-users` | 3 | true | Yes |
| `hr-create-employee` | 7 | true | Yes |
| `org-structure-import` | 9 | true | Yes |
| `create-group-user` | 3 | true | Yes |
| `account-security` | 2 | true | Yes |
| `add-company-member` | 2 | true | Yes |
| `candidate-portal` | 7 | false | Yes |
| `assign-company-role` | 1 | true | Yes |
| `invite-group-user` | 2 | true | Yes |
| `manage-org-structure` | 4 | true | No |
| `get-core-context` | 2 | true | Yes |
| `hr-employees` | 4 | true | Yes |

## Notes

- `candidate-portal` intentionally has `verify_jwt = false` for the public candidate-facing entrypoint; its source must perform the appropriate action-specific validation. Do not change this flag without reviewing the public application flow.
- `hr-staffing` and `manage-org-structure` are deployed legacy endpoints not referenced by the current `assets/app.js` invocation list. They remain deployed for now; their presence is not approval to use them for new UI work.
- The manifest tracks runtime JWT settings as well as source presence. Re-check deployed versions and flags after each deployment.
- Never deploy an Edge Function directly to Supabase before its reviewed source is committed to GitHub.

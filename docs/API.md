# API
Bearer token on everything except /login, /health, /ready, /metrics. Errors: `{statusCode,error,message,requestId}`.
400 malformed, 401 credentials, 403 role, 404 unknown or future version, 409 conflict, 503 database unavailable.

| Method and path | Role | Purpose |
|---|---|---|
| POST /login, POST /logout | any | token (TTL TOKEN_TTL_SECONDS), shared revocation |
| GET /scores, /scores/:name; POST /scores | any; director | immutable scores |
| GET /shows, /shows/:name?version=n | any | list, live or historical view |
| GET /shows/:name/events | any | journal |
| POST /shows/:name/events | by action | command `{key,version,action,...}` |
| GET /shows/:name/report | any | printable critic report |
| POST /analysis | any | `{score}` or `{draft}`: placements, uninterrupted path, distance director |
| POST /plan; GET /certificates/:score | any | exact policy summary; certificate |
| POST /policy/node | any | preferred target and every outcome at a state |
| POST /check | any | private preview |
| POST /edits; POST /edits/accept | any; director | smallest concession; `{score,name,parentShow?}` creates the revision and its linked show, 409 if the name exists |
| GET /studio/experiment, GET /model, POST /model/predict | any | experiment and laboratory |

Actions: open `{score}` (director), queue `{target}` (director), record `{stall}` -1 or cube index (operator),
submit (director), publish (critic). Foreign or unknown fields are 400. Collection: postman/.

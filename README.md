 Glucosafe-AI

Authentication uses bcrypt password hashes and 30-minute JWT access tokens.

To run locally:

1. Create and activate a Python virtual environment, then install dependencies with
   `pip install -r requirements.txt`.
2. Copy `.env.example` to `.env`. Generate a secret with
   `python -c "import secrets; print(secrets.token_urlsafe(48))"` and use it as
   `JWT_SECRET_KEY` in `.env`. The secret must be at least 32 bytes. An existing
   operating-system environment variable takes precedence over the `.env` value.
3. Set `MYSQL_DB_URL` in `.env` to your MySQL connection URL, and set up the
   database and tables to match `models.py`. URL-encode special characters in
   the username or password (for example, `@` becomes `%40`).
4. Start the server with `uvicorn main:app --reload` and open
   `http://127.0.0.1:8000/docs`.

Each developer can generate their own secret for a separate local installation.
Keep secrets private and stable across restarts. Instances of the same deployment
must share a secret securely if they need to accept each other's tokens; changing
it invalidates existing tokens. Do not commit or share your `.env` file.

Register with `POST /auth/register` using JSON containing `username`, `password`,
and optionally `email`. Obtain a token from `POST /auth/token` using form fields
`username` and `password`. Send it as `Authorization: Bearer <token>` to
`GET /auth/me` or use `get_current_user` as a dependency on protected routes.
Passwords are limited to 72 UTF-8 bytes by bcrypt.

The users table should have a unique index on `username` to prevent duplicate
accounts during concurrent registrations; the application also checks for an
existing username before inserting.

For an existing database, apply `migrations/add_readings_recorded_at.sql` once
before using the prediction endpoints. They require a bearer token: POST
`/prediction/single` stores one reading and POST `/prediction/full` stores the
current reading and readings from 5, 10, and 15 minutes earlier. Timestamps are
stored as UTC in MySQL and returned in ISO 8601 format with a `Z` suffix. Existing
rows retain a NULL timestamp until backfilled.

To allow fractional readings in an existing database, apply
`migrations/change_reading_to_double.sql` once. The reading column uses MySQL
DOUBLE (floating point), and existing integer readings remain valid.

`POST /prediction/predict` requires a bearer token and uses the authenticated
user's four latest timestamped glucose readings in mg/dL. The latest must be no
more than five minutes old. Historical readings must cover the 5-, 10-, and
15-minute lookbacks within the model's five-minute tolerance. Prediction time is
the latest reading's time, so its model age is zero. The response includes the
model's risk estimate and prediction timestamp. This research model is not a
diagnosis and must not be used to determine treatment.

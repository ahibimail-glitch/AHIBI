# Euphoria organiser dashboard

The private dashboard is available at `/euphoria-organisers`. It displays bookings where `status` is `completed` and `test` is not `true`, plus ticket validity dates and check-in counts. The CSV export contains the same paid booking rows.

Configure these variables on the backend service in Render:

```text
EUPHORIA_ORGANIZER_USERNAME=euphoria2026
EUPHORIA_ORGANIZER_PASSWORD=<the organiser password supplied by the owner>
```

The backend also needs its existing `JWT_SECRET`. Organiser sessions last 12 hours. Keep the password in Render environment settings rather than committing it to the repository.

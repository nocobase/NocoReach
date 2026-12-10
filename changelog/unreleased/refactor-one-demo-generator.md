## Demo data: one generator, loaded as sample data

- Simulated deployments (`nocoreachMock`) no longer create a demo project when they start. The demo comes from the application's sample data only, the same ACME and ACME CRM projects that Demo Mode generates: start a new database with `APP_SAMPLE_DATA=true` to load it. The `nocoreachMock.initializeData` option and `NOCOREACH_MOCK_INITIALIZE_DATA` are gone.
- The older hand-written nocobase.example edition and the NocoBloom demo project installer are removed. Projects they created earlier stay as ordinary data and are no longer updated.
- `pnpm nocobase db sample` leaves a database that already holds the demo projects as it is.
- The README's local setup starts with `APP_SAMPLE_DATA=true` and says what it loads, in every language.

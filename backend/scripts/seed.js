// The old seed script used a different schema (no buses table, serial route ids)
// than routeFinder.js, so the search could never work with it.
// importData.js is the single, idempotent loader for the current schema,
// so seeding simply runs it:  npm run seed
require("../importData");

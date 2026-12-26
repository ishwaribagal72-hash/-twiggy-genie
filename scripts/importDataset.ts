import { config } from '../server/env.ts';
import { importDatasetFromDir } from '../server/db/importer.ts';
import { initSchema } from '../server/db/schema.ts';
import { closeDb, getDb } from '../server/db/sqlite.ts';

const db = getDb();
initSchema(db);
const summary = importDatasetFromDir(db, config.dataDir, true);
console.log(
  `Imported dataset successfully: ${summary.restaurantsImported} restaurants, ${summary.dishesImported} dishes, ${summary.intentsImported} intents.`
);
closeDb();

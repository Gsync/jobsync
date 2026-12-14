import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zodSchema } from 'ai';
import { ResumeImportSchema } from '../../src/models/resumeImport.schema';

// The exact JSON schema Output.object sends, so the Ollama provider's format
// grammar matches the app's. Generated on every eval run, never edited.
const main = async () => {
  const schema = await zodSchema(ResumeImportSchema).jsonSchema;
  writeFileSync(join(__dirname, 'schema.json'), JSON.stringify(schema, null, 2) + '\n');
};

main();

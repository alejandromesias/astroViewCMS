// The render isolation settings of the site config (3.0d), for GET /api/site and the status. cms-server starts the preview
// node with that config file (`previewSiteConfig`), so it reads the same file, and resolves it with the node's own function.
import { pathToFileURL } from 'node:url';
import {
  type RenderIsolationSettings,
  resolveRenderIsolation,
} from 'preview-contract';

/** Imports a config file. The default is the real import; tests pass their own. */
type LoadConfig = (file: string) => Promise<unknown>;

const importConfig: LoadConfig = (file) => import(pathToFileURL(file).href);

/**
 * The settings of the config file: its default export's `renderIsolation`, resolved (missing is `auto` with 2 spares).
 * Throws, naming the file, when the file cannot be loaded or the setting is not valid: the node would refuse to start on it too.
 */
export async function readRenderIsolation(
  file: string,
  load: LoadConfig = importConfig,
): Promise<RenderIsolationSettings> {
  let config: unknown;
  try {
    config = Reflect.get((await load(file)) as object, 'default');
  } catch (error) {
    throw new Error(
      `Cannot read the site config ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const value: unknown =
    typeof config === 'object' && config !== null
      ? Reflect.get(config, 'renderIsolation')
      : undefined;
  try {
    return resolveRenderIsolation(value);
  } catch (error) {
    throw new Error(
      `${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

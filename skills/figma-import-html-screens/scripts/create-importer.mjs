import { access, cp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(scriptDir, "..");
const templateDir = path.join(skillDir, "assets", "importer-template");
const args = parseArgs(process.argv.slice(2));

if (!args.target) {
  throw new Error("Укажите --target для новой папки импортера.");
}

const target = path.resolve(args.target);
try {
  await access(target);
  throw new Error(`Папка уже существует: ${target}`);
} catch (error) {
  if (error.message.startsWith("Папка уже существует")) throw error;
}

await cp(templateDir, target, { recursive: true, errorOnExist: true, force: false });

const configPath = path.join(target, "screens.json");
const config = JSON.parse(await readFile(configPath, "utf8"));
const name = args.name || config.project.name;
config.project.name = name;
config.project.pluginName = args.pluginName || `${name} HTML Importer`;
config.project.pageName = args.pageName || name;
config.project.locale = args.locale || config.project.locale;
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

process.stdout.write(`Создан HTML-to-Figma импортёр: ${target}\n`);
process.stdout.write(`Настройте ${configPath}, затем запустите figma-plugin/generate-import-data.mjs.\n`);

function parseArgs(values) {
  const result = {};
  const names = {
    "--target": "target",
    "--name": "name",
    "--plugin-name": "pluginName",
    "--page-name": "pageName",
    "--locale": "locale"
  };

  for (let index = 0; index < values.length; index += 1) {
    const key = names[values[index]];
    if (!key) throw new Error(`Неизвестный аргумент: ${values[index]}`);
    const value = values[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Нет значения для ${values[index]}`);
    result[key] = value;
    index += 1;
  }
  return result;
}

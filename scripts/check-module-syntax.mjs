import {SourceTextModule} from "node:vm";
import {readdirSync, readFileSync, statSync} from "node:fs";
import {dirname, join} from "node:path";

function javascriptFiles(directory) {
  return readdirSync(directory).flatMap(entry => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? javascriptFiles(path) : (/\.(?:js|mjs)$/.test(path) ? [path] : []);
  });
}

const files = javascriptFiles("modules");
for (const file of files) {
  try {
    const module = new SourceTextModule(readFileSync(file, "utf8"), {identifier: file});
    const imports = module.moduleRequests?.map(request => request.specifier) ?? module.dependencySpecifiers;
    for (const specifier of imports) {
      if (!specifier.startsWith(".")) continue;
      const dependency = join(dirname(file), specifier);
      if (!statSync(dependency, {throwIfNoEntry: false})?.isFile()) {
        throw new Error("Missing static import " + specifier);
      }
    }
  } catch (error) {
    console.error(file + ": " + error.message);
    process.exit(1);
  }
}
console.log(`Syntax checked ${files.length} module files.`);

const fs = require("node:fs");
const path = require("node:path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "linux") return;

  const dir = context.appOutDir;
  const binary = path.join(dir, "jaguarsync");
  const target = path.join(dir, "jaguarsync.bin");
  if (!fs.existsSync(binary) || fs.existsSync(target)) return;

  fs.renameSync(binary, target);
  const script = [
    "#!/bin/sh",
    'export ELECTRON_OZONE_PLATFORM_HINT="${ELECTRON_OZONE_PLATFORM_HINT:-auto}"',
    'case "$0" in',
    '  */*) dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) ;;',
    '  *) dir=$(CDPATH= cd -- "$(dirname -- "$(command -v -- "$0")")" && pwd) ;;',
    "esac",
    'exec "$dir/jaguarsync.bin" "$@"',
    "",
  ].join("\n");
  fs.writeFileSync(binary, script, { mode: 0o755 });
};

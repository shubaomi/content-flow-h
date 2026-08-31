import { readFile } from "node:fs/promises";

export async function validateVaultRuntimeContract(manifestPath, contractName, value, options = {}) {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT" && options.allowVersionlessLegacyWithoutManifest && !readSchemaVersion(value)) {
      return value;
    }
    throw new Error(`Runtime contract manifest is unavailable at ${manifestPath}: ${error?.message || error}`);
  }
  return validateWithManifest(manifest, contractName, value);
}

function validateWithManifest(manifest, contractName, value) {
  const contract = manifest?.contracts?.[contractName];
  if (!contract) throw new Error(`Unknown runtime contract: ${contractName}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${contractName} must be a JSON object`);
  }

  const migrated = { ...value };
  if (!readSchemaVersion(migrated) && contract.legacyMissingVersion) {
    migrated.schemaVersion = contract.legacyMissingVersion;
  }
  if (!contract.supportedVersions?.includes(migrated.schemaVersion)) {
    throw new Error(
      `${contractName} schemaVersion ${String(migrated.schemaVersion || "<missing>")} is not supported; expected ${contract.supportedVersions?.join(", ") || "<none>"}`,
    );
  }
  for (const [field, type] of Object.entries(contract.required || {})) {
    assertField(contractName, migrated, field, type);
  }
  return migrated;
}

function assertField(contractName, value, field, type) {
  const actual = value[field];
  const valid = type === "non-empty-string"
    ? typeof actual === "string" && actual.trim().length > 0
    : type === "array"
      ? Array.isArray(actual)
      : type === "object"
        ? Boolean(actual) && typeof actual === "object" && !Array.isArray(actual)
        : typeof actual === type;
  if (!valid) throw new Error(`${contractName}.${field} must be ${type}`);
}

function readSchemaVersion(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? String(value.schemaVersion || "").trim()
    : "";
}

/** 固定迁移原文及摘要；物理观察走底座原检查器，不把清单当作已经建表。 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CoreDataContractSchema } from "@rental-os/core-contracts";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { mysqlStructureFromMigrations } from "@rental-os/platform-core-host/mysql-structure";
import { readMysqlPhysicalData } from "@rental-os/platform-core-host/mysql-physical";
import { FLEET_INTAKE_DATA_VERSION, FLEET_INTAKE_DATA_READABLE } from "./identity";

export const FLEET_INTAKE_DATA = CoreDataContractSchema.parse({ version: FLEET_INTAKE_DATA_VERSION,
  readable: FLEET_INTAKE_DATA_READABLE, migrations: [
    { id: "fleet-intake.w0001-quotes", file: "migrations/001-quotes.sql", sha256: "21bea3d6a0fe9f699cb82428b718f19a23e83875d8c5303b5617bcdf14fc4326" },
    { id: "fleet-intake.w0002-registry", file: "migrations/002-registry.sql", sha256: "a161b55614cb04be28049030c7157bc101ce339df30dc8b3a1c8dea1b5139a57" },
    { id: "fleet-intake.w0003-files", file: "migrations/003-files.sql", sha256: "63f0ffe4041891fb34035c87542f84cf9fe3f98256b5b5f6dada463aa3f76730" },
    { id: "fleet-intake.w0004-equipment", file: "migrations/004-equipment.sql", sha256: "37bb16179482f5026e139c050cb0ec58eac1dc6e50b1251b7e0498534ea52ac7" },
    { id: "fleet-intake.w0005-groups", file: "migrations/005-groups.sql", sha256: "f9970a378d0daaa7d5fc3d84b3cb6b81db0dcc85a6c728fa8a415b9ad3c0c44e" },
    { id: "fleet-intake.w0006-cids", file: "migrations/006-cids.sql", sha256: "d79d63e54db9b6aa6ac49a1dd7ce28e31d8a0d24edbd27ae7567c2d9e49817d8" },
    { id: "fleet-intake.w0007-sims", file: "migrations/007-sims.sql", sha256: "585502302ed0abaf8ee2fa79e5e829e554c4c9ccc143e36c7dee4356dcb9605f" },
    { id: "fleet-intake.w0008-sim-carriers", file: "migrations/008-sim-carriers.sql", sha256: "767fc3b27c250341f101e8600e85f369bd292bbd3bca5a14e197c5a463a39f4c" }
  ] });
export function readFleetIntakeMigrations() {
  return FLEET_INTAKE_DATA.migrations.map(migration => {
    const bytes = readFileSync(resolve(__dirname, "..", migration.file));
    if (createHash("sha256").update(bytes).digest("hex") !== migration.sha256)
      throw new Error("fleet_intake_migration_integrity_mismatch");
    return { ...migration, bytes };
  });
}
export function readFleetIntakeCurrentPhysicalData(reader: Pick<CoreHostSqlTransaction, "$queryRaw">) {
  const structure = mysqlStructureFromMigrations(readFleetIntakeMigrations().map(migration => migration.bytes.toString("utf8")));
  return readMysqlPhysicalData(reader, structure, FLEET_INTAKE_DATA_VERSION);
}

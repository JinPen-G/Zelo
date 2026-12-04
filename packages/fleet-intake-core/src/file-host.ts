/** 受信静态装配：文件与业务共用原Client/身份/审计；下载、保存文件引用不通过请求选择其他权威。 */
import type { FileStorageApplicationParticipants, FileStorageApplicationTransaction } from "@rental-os/platform-server/files";
import type { PlatformCoreTransaction } from "@rental-os/platform-core-host";
import { createFleetIntakeApplication } from "./platform-host";
import { createFleetFileRuntime, readFleetFrozenFile } from "./file-runtime";

export function createFleetIntakeApplicationWithFiles<Tx extends PlatformCoreTransaction & FileStorageApplicationTransaction>(input:
  Omit<Parameters<typeof createFleetIntakeApplication<Tx>>[0], "assertTemplateFile" | "readQuoteFile"> & {
    files: Omit<FileStorageApplicationParticipants<Tx>, "allowSimulation" | "excludedUploadScene">;
  }) {
  const application = createFleetIntakeApplication({ ...input,
    assertTemplateFile: async (tx, tenantId, fileId, _actorId, planCode) => {
      await readFleetFrozenFile(tx, tx.fileAsset, tenantId, { kind: "template", id: planCode }, fileId, 0);
    },
    readQuoteFile: async (tx, tenantId, number, purpose, fileId, actorId, version) => {
      const file = await readFleetFrozenFile(tx, tx.fileAsset, tenantId, { kind: purpose, id: number }, fileId, version);
      if (file.row.actorId !== actorId) throw new Error("fleet_original_file_actor_mismatch");
      return file.display;
    }
  });
  const files = createFleetFileRuntime({ files: input.files, audit: input.audit, authorize: application.authorizeFile });
  return { ...application, files };
}

/** 双方办理新委托前展示同一原保管来源；不从展示字段授予领用或取消旧责任。 */
import { Alert, ListSection, Table } from "@rental-os/platform-admin/core";
import { RecordFacts } from "@rental-os/platform-admin/ui";
import type { ReverseCommissionCustody } from "../../src/transport-plans/reverse-commission-custody-contracts";
const units = { tonne: "吨", kg: "千克", m3: "立方米", piece: "件", vehicle: "辆", container: "箱" } as const;
export function ReverseCommissionCustodyFacts({ value }: { value?: ReverseCommissionCustody }) {
  if (!value) return null;
  return <ListSection title="本次原保管货物承接">
    <Alert type="info" title="本方已保管货物，另行接受本次运输" description="新委托接受后按以下原位置领用。保管量、原交接及旧费用保留，保存或接受不会再次收货。" />
    <RecordFacts items={[{ key: "request", label: "双方后继方案", value: value.requestId },
      { key: "decision", label: "本方原保管答复", value: value.decision.operationId }]} />
    <Table rowKey="positionId" dataSource={value.positions} pagination={false} columns={[
      { title: "原保管位置", dataIndex: "positionId" },
      { title: "本次承接量", key: "quantity", render: (_, row) => row.quantity + " " + units[row.unit] },
      { title: "原接收委托", key: "commission", render: (_, row) => row.originalCommission.id },
      { title: "原接受版本", key: "version", render: (_, row) => row.originalCommission.version }
    ]} />
  </ListSection>;
}

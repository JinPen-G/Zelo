/** 预览与原回执共用的只读候选资料。显示固定声明和恢复条件，不提供部署／回退操作。 */
import type { CorePackagePreparationPlan } from "@rental-os/platform-core-host/core-package-preparation/protocol";
import { Alert, DataTableStatus, DataTableText, ListSection, RecordFacts, Table, Tabs } from "../../components/ui";
import { candidateVersionRange, reviewCorePackageCandidate } from "./candidate-review";

export function CorePackageCandidate({ plan, hash, en }: { plan: CorePackagePreparationPlan; hash: string; en: boolean }) {
  const text = (zh: string, english: string) => en ? english : zh;
  const review = reviewCorePackageCandidate(plan);
  const historyMatches = review.data.every(row => row.historyMatches);
  const manifest = plan.artifact.kind === "core" ? plan.artifact.pin.manifest : undefined;
  const name = (module: { id: string; name: string }) => module.id === "platform" ? text("底座", "Platform") : module.name;
  const changeNames = { added: text("新增", "Added"), removed: text("移除", "Removed"),
    renamed: text("名称调整", "Renamed"), retained: text("保留", "Retained") };
  const fieldName = (field: string) => ({ platform: text("底座版本", "Platform version"), contract: text("接入合同", "Contract"),
    node: "Node.js", "data:platform": text("公共数据", "Platform data") }[field] ?? field);
  return <>
    <RecordFacts items={[
      { key: "state", label: text("部署状态", "Deployment"), value: <DataTableStatus tone="warning">{text("待部署", "Pending deployment")}</DataTableStatus> },
      { key: "operation", label: text("操作", "Operation"), value: plan.request.operation === "install" ? text("安装 Core", "Install Core") : text("更新模块", "Update module") },
      { key: "reference", label: text("包引用", "Package reference"), value: plan.request.package.reference, wide: true },
      { key: "hash", label: text("候选 SHA-256", "Candidate SHA-256"), value: hash, wide: true },
      ...(manifest ? [
        { key: "author", label: text("声明作者", "Declared author"), value: manifest.author },
        { key: "license", label: text("声明许可", "Declared license"), value: manifest.license },
        { key: "source", label: text("包来源", "Package source"), value: manifest.source.repository, wide: true },
        { key: "sourceCommit", label: text("源码提交", "Source commit"), value: manifest.source.commit, wide: true }
      ] : [])
    ]} />
    {manifest && <p>{text("以上为包内声明。安装前须核实许可及部署批准。", "Package declarations are shown for review. Confirm the license and deployment approval before installation.")}</p>}
    <p>{text("新增权限", "Added permissions")} {review.permissions.filter(row => row.change === "added").length} · {text("移除权限", "Removed permissions")} {review.permissions.filter(row => row.change === "removed").length} · {text("新增迁移", "Added migrations")} {historyMatches ? review.migrations.length : text("待核对", "Unverified")} · {text("恢复尚待验证", "Recovery remains unverified")}</p>
    {!historyMatches && <Alert type="error" title={text("原迁移链存在差异，请核对原候选资料", "The original migration chain differs; verify the candidate record")} />}
    {review.data.some(row => row.previousReadsCandidate === false) && <Alert type="warning"
      title={text("部分旧程序声明不能读取候选数据，不能直接换回旧程序", "Some previous programs cannot read the candidate data according to their declarations")}
      description={text("在“数据与恢复”查看所属模块和原可读范围。", "Check the affected modules and previous readable ranges under Data and recovery.")} />}
    <Tabs key={hash} aria-label={text("候选变更资料", "Candidate review")} items={[
      { key: "combination", label: text("组合与前置", "Combination"), children: <>
        <p>{text("以下为本次候选绑定的准备时快照，实际运行版本请查看当前目录。", "These snapshots belong to this candidate. Use the current catalogue to check the running versions.")}</p>
        <ListSection title={text("候选组合", "Candidate combination")}>
          <Table rowKey="id" dataSource={review.modules} pagination={false} columns={[
            { key: "module", title: text("模块", "Module"), render: (_, row) => <DataTableText primary={name(row)} secondary={row.id} /> },
            { key: "current", title: text("准备时版本", "Version at preparation"), render: (_, row) => row.previousVersion ?? text("新安装", "New installation") },
            { dataIndex: "version", title: text("候选版本", "Candidate version") },
            { key: "data", title: text("候选数据版本", "Candidate data version"), render: (_, row) => row.data.version }
          ]} />
        </ListSection>
        <ListSection title={text("声明的兼容前置", "Declared requirements")}>
          <Table rowKey="id" dataSource={review.requirements} locale={{ emptyText: text("该组合未声明 Core 或选装数据能力前置", "No Core or optional data capability requirements are declared") }} columns={[
            { dataIndex: "owner", title: text("声明模块", "Declaring module") },
            { key: "field", title: text("条件", "Requirement"), render: (_, row) => fieldName(row.field) },
            { dataIndex: "expected", title: text("要求范围或摘要", "Required range or digest") },
            { key: "actual", title: text("候选声明", "Candidate declaration"), render: (_, row) => row.actual ?? text("未提供", "Unavailable") }
          ]} />
        </ListSection>
      </> },
      { key: "permissions", label: text("权限声明", "Permissions"), children: <>
        <p>{text("声明变化不会自动授予成员权限，也不会删除原授权。部署后仍须按原角色和业务范围核对。", "Declaration changes neither grant member permissions nor delete existing access. Verify roles and business scope after deployment.")}</p>
        <RecordFacts items={plan.candidate.cores.map(({ manifest: core }) => ({ key: core.id, label: core.name,
          value: core.scope.kind === "tenant" ? text("租户范围", "Tenant scope") : core.scope.containerType
            + (core.scope.tenantScope ? text(" · 同时提供租户绑定", " · Also supports tenant bindings") : text(" · 须绑定业务容器", " · Business container binding required")) }))} />
        <Table rowKey="code" dataSource={review.permissions} locale={{ emptyText: text("候选 Core 未声明业务权限", "Candidate Cores declare no business permissions") }} columns={[
          { key: "permission", title: text("权限", "Permission"), render: (_, row) => <DataTableText primary={row.code} secondary={row.coreName} /> },
          { key: "change", title: text("变化", "Change"), render: (_, row) => changeNames[row.change] },
          { key: "before", title: text("准备时名称", "Previous name"), render: (_, row) => row.before ?? text("未声明", "Not declared") },
          { key: "after", title: text("候选名称", "Candidate name"), render: (_, row) => row.after ?? text("未声明", "Not declared") }
        ]} />
      </> },
      { key: "data", label: text("数据与恢复", "Data and recovery"), children: <>
        <ListSection title={text("数据版本与可读范围", "Data versions and readable ranges")}>
          <Table rowKey="id" dataSource={review.data} pagination={false} columns={[
            { key: "module", title: text("模块", "Module"), render: (_, row) => <DataTableText primary={name(row)} secondary={row.id} /> },
            { key: "before", title: text("准备时数据", "Previous data"), render: (_, row) => row.previousData?.version ?? text("新安装", "New installation") },
            { key: "after", title: text("候选数据", "Candidate data"), render: (_, row) => <DataTableText primary={row.data.version} secondary={candidateVersionRange(row.data.readable)} /> },
            { key: "recovery", title: text("原程序读取候选数据", "Previous program reading candidate data"), render: (_, row) => <DataTableText
              primary={row.previousReadsCandidate === undefined ? text("无原版本", "No previous version")
                : row.previousReadsCandidate ? text("声明范围匹配，恢复未验", "Range matches; recovery unverified") : text("声明范围不支持", "Outside declared range")}
              secondary={row.previousData && candidateVersionRange(row.previousData.readable)} /> }
          ]} />
        </ListSection>
        <p>{text("范围匹配仍须核对实际结构、原迁移账、历史及在途操作、原完整运行包和整个组合。新安装的 Core 没有可直接回退的原版本；撤除程序不等于可以删除数据。", "A matching range still requires verification of the physical structure, migration ledger, historical and in-flight operations, previous complete runtime package and full combination. A newly installed Core has no previous version; removing its program does not authorize data deletion.")}</p>
        <ListSection title={text("候选新增迁移", "Migrations added by this candidate")}>
          <p>{text("以下为相对准备时快照新增的材料，顺序按各所属模块的原迁移链排列。实际待执行项、数据影响和恢复方案须在部署前核定。", "These materials are additions to the preparation snapshot, in each owner's declared migration order. Verify outstanding executions, data impact and recovery before deployment.")}</p>
          <Table rowKey="key" dataSource={review.migrations} locale={{ emptyText: historyMatches
            ? text("候选未增加迁移材料；实际数据状态仍须核对", "No migration materials were added; verify the actual data state before deployment")
            : text("原迁移链差异尚未核定", "The migration chain differences remain unverified") }} columns={[
            { key: "owner", title: text("所属模块", "Owner"), render: (_, row) => <DataTableText primary={name({ id: row.owner, name: row.name })} secondary={row.owner} /> },
            { dataIndex: "order", title: text("链内顺序", "Chain position") },
            { key: "migration", title: text("迁移", "Migration"), render: (_, row) => <DataTableText primary={row.id} secondary={row.file} /> },
            { dataIndex: "sha256", title: "SHA-256" }
          ]} />
        </ListSection>
      </> },
      { key: "files", label: text("文件", "Files"), children: <ListSection title={text("候选文件", "Candidate files")}>
        <Table rowKey="file" dataSource={plan.files} columns={[
          { dataIndex: "file", title: text("文件", "File") }, { dataIndex: "sizeBytes", title: text("字节数", "Bytes") },
          { dataIndex: "sha256", title: "SHA-256" }
        ]} />
      </ListSection> }
    ]} />
  </>;
}

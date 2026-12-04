/** 新货主官网的正式客户端装配。身份/准入由真实client权威注入；不提供operator或恒真后备。 */
import { createClientRuntime, createClientView, type ClientAccessPort, type ClientContribution,
  type ClientOperationStore, type ClientSessionPort } from "@rental-os/platform-client-contracts";
import { CustomerWebsite } from "@rental-os/platform-client-web/customer";
import "@rental-os/platform-client-web/styles.css";
export function createMultimodalWebsite(input: {
  session: ClientSessionPort; access: ClientAccessPort; operations: ClientOperationStore;
  contribution: ClientContribution;
}) {
  if (input.contribution.coreId !== "multimodal" || input.contribution.audience !== "client")
    throw new Error("多式联运官网只接受本Core的正式货主贡献");
  const runtime = createClientRuntime({ surface: "customer-web", session: input.session, access: input.access,
    contributions: [input.contribution] });
  const view = createClientView(runtime, input.operations);
  const Website = () => <CustomerWebsite view={view} brand={{ name: "多式联运 · 货主中心" }} initialLocale="zh-CN" />;
  return { Website, view, dispose: () => { view.dispose(); runtime.dispose(); } };
}
